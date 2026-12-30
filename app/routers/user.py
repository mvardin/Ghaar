from datetime import date, datetime, timedelta, timezone
from typing import List, Optional, Union

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from sqlalchemy import not_, or_
from sqlalchemy.exc import IntegrityError

from app import logger, xray
from app.db import Session, crud, get_db
from app.db.models import UserSession
from app.dependencies import get_expired_users_list, get_validated_user, validate_dates
from app.models.admin import Admin
from app.models.user import (
    DeleteSessionsResponse,
    UserCreate,
    UserDailyActivityResponse,
    UserInsightsResponse,
    UserModify,
    UserResponse,
    UserSessionsResponse,
    UsersResponse,
    UserStatus,
    UsersUsagesResponse,
    UserUsagesResponse,
)
from app.utils import report, responses
from app.utils.insights import build_user_insights
from app.utils.session_utils import (
    identify_service,
    is_loopback_ip,
    is_noise_session_clause,
    normalize_host,
    parse_destinations_json,
)

router = APIRouter(tags=["User"], prefix="/api", responses={401: responses._401})


@router.post("/user", response_model=UserResponse, responses={400: responses._400, 409: responses._409})
def add_user(
    new_user: UserCreate,
    bg: BackgroundTasks,
    db: Session = Depends(get_db),
    admin: Admin = Depends(Admin.get_current),
):
    """
    Add a new user

    - **username**: 3 to 32 characters, can include a-z, 0-9, and underscores.
    - **status**: User's status, defaults to `active`. Special rules if `on_hold`.
    - **expire**: UTC timestamp for account expiration. Use `0` for unlimited.
    - **data_limit**: Max data usage in bytes (e.g., `1073741824` for 1GB). `0` means unlimited.
    - **data_limit_reset_strategy**: Defines how/if data limit resets. `no_reset` means it never resets.
    - **proxies**: Dictionary of protocol settings (e.g., `vmess`, `vless`).
    - **inbounds**: Dictionary of protocol tags to specify inbound connections.
    - **note**: Optional text field for additional user information or notes.
    - **on_hold_timeout**: UTC timestamp when `on_hold` status should start or end.
    - **on_hold_expire_duration**: Duration (in seconds) for how long the user should stay in `on_hold` status.
    - **next_plan**: Next user plan (resets after use).
    """

    # TODO expire should be datetime instead of timestamp

    for proxy_type in new_user.proxies:
        if not xray.config.inbounds_by_protocol.get(proxy_type):
            raise HTTPException(
                status_code=400,
                detail=f"Protocol {proxy_type} is disabled on your server",
            )

    try:
        dbuser = crud.create_user(
            db, new_user, admin=crud.get_admin(db, admin.username)
        )
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="User already exists")

    bg.add_task(xray.operations.add_user, dbuser=dbuser)
    user = UserResponse.model_validate(dbuser)
    report.user_created(user=user, user_id=dbuser.id, by=admin, user_admin=dbuser.admin)
    logger.info(f'New user "{dbuser.username}" added')
    return user


@router.get("/user/{username}", response_model=UserResponse, responses={403: responses._403, 404: responses._404})
def get_user(dbuser: UserResponse = Depends(get_validated_user)):
    """Get user information"""
    return dbuser


@router.put("/user/{username}", response_model=UserResponse, responses={400: responses._400, 403: responses._403, 404: responses._404})
def modify_user(
    modified_user: UserModify,
    bg: BackgroundTasks,
    db: Session = Depends(get_db),
    dbuser: UsersResponse = Depends(get_validated_user),
    admin: Admin = Depends(Admin.get_current),
):
    """
    Modify an existing user

    - **username**: Cannot be changed. Used to identify the user.
    - **status**: User's new status. Can be 'active', 'disabled', 'on_hold', 'limited', or 'expired'.
    - **expire**: UTC timestamp for new account expiration. Set to `0` for unlimited, `null` for no change.
    - **data_limit**: New max data usage in bytes (e.g., `1073741824` for 1GB). Set to `0` for unlimited, `null` for no change.
    - **data_limit_reset_strategy**: New strategy for data limit reset. Options include 'daily', 'weekly', 'monthly', or 'no_reset'.
    - **proxies**: Dictionary of new protocol settings (e.g., `vmess`, `vless`). Empty dictionary means no change.
    - **inbounds**: Dictionary of new protocol tags to specify inbound connections. Empty dictionary means no change.
    - **note**: New optional text for additional user information or notes. `null` means no change.
    - **on_hold_timeout**: New UTC timestamp for when `on_hold` status should start or end. Only applicable if status is changed to 'on_hold'.
    - **on_hold_expire_duration**: New duration (in seconds) for how long the user should stay in `on_hold` status. Only applicable if status is changed to 'on_hold'.
    - **next_plan**: Next user plan (resets after use).

    Note: Fields set to `null` or omitted will not be modified.
    """

    for proxy_type in modified_user.proxies:
        if not xray.config.inbounds_by_protocol.get(proxy_type):
            raise HTTPException(
                status_code=400,
                detail=f"Protocol {proxy_type} is disabled on your server",
            )

    old_status = dbuser.status
    dbuser = crud.update_user(db, dbuser, modified_user)
    user = UserResponse.model_validate(dbuser)

    if user.status in [UserStatus.active, UserStatus.on_hold]:
        bg.add_task(xray.operations.update_user, dbuser=dbuser)
    else:
        bg.add_task(xray.operations.remove_user, dbuser=dbuser)

    bg.add_task(report.user_updated, user=user, user_admin=dbuser.admin, by=admin)

    logger.info(f'User "{user.username}" modified')

    if user.status != old_status:
        bg.add_task(
            report.status_change,
            username=user.username,
            status=user.status,
            user=user,
            user_admin=dbuser.admin,
            by=admin,
        )
        logger.info(
            f'User "{dbuser.username}" status changed from {old_status} to {user.status}'
        )

    return user


@router.delete("/user/{username}", responses={403: responses._403, 404: responses._404})
def remove_user(
    bg: BackgroundTasks,
    db: Session = Depends(get_db),
    dbuser: UserResponse = Depends(get_validated_user),
    admin: Admin = Depends(Admin.get_current),
):
    """Remove a user"""
    crud.remove_user(db, dbuser)
    bg.add_task(xray.operations.remove_user, dbuser=dbuser)

    bg.add_task(
        report.user_deleted, username=dbuser.username, user_admin=Admin.model_validate(dbuser.admin), by=admin
    )

    logger.info(f'User "{dbuser.username}" deleted')
    return {"detail": "User successfully deleted"}


@router.post("/user/{username}/reset", response_model=UserResponse, responses={403: responses._403, 404: responses._404})
def reset_user_data_usage(
    bg: BackgroundTasks,
    db: Session = Depends(get_db),
    dbuser: UserResponse = Depends(get_validated_user),
    admin: Admin = Depends(Admin.get_current),
):
    """Reset user data usage"""
    dbuser = crud.reset_user_data_usage(db=db, dbuser=dbuser)
    if dbuser.status in [UserStatus.active, UserStatus.on_hold]:
        bg.add_task(xray.operations.add_user, dbuser=dbuser)

    user = UserResponse.model_validate(dbuser)
    bg.add_task(
        report.user_data_usage_reset, user=user, user_admin=dbuser.admin, by=admin
    )

    logger.info(f'User "{dbuser.username}"\'s usage was reset')
    return dbuser


@router.post("/user/{username}/revoke_sub", response_model=UserResponse, responses={403: responses._403, 404: responses._404})
def revoke_user_subscription(
    bg: BackgroundTasks,
    db: Session = Depends(get_db),
    dbuser: UserResponse = Depends(get_validated_user),
    admin: Admin = Depends(Admin.get_current),
):
    """Revoke users subscription (Subscription link and proxies)"""
    dbuser = crud.revoke_user_sub(db=db, dbuser=dbuser)

    if dbuser.status in [UserStatus.active, UserStatus.on_hold]:
        bg.add_task(xray.operations.update_user, dbuser=dbuser)
    user = UserResponse.model_validate(dbuser)
    bg.add_task(
        report.user_subscription_revoked, user=user, user_admin=dbuser.admin, by=admin
    )

    logger.info(f'User "{dbuser.username}" subscription revoked')

    return user


@router.get("/users", response_model=UsersResponse, responses={400: responses._400, 403: responses._403, 404: responses._404})
def get_users(
    offset: int = None,
    limit: int = None,
    username: List[str] = Query(None),
    search: Union[str, None] = None,
    owner: Union[List[str], None] = Query(None, alias="admin"),
    status: UserStatus = None,
    sort: str = None,
    db: Session = Depends(get_db),
    admin: Admin = Depends(Admin.get_current),
):
    """Get all users"""
    if sort is not None:
        opts = sort.strip(",").split(",")
        sort = []
        for opt in opts:
            try:
                sort.append(crud.UsersSortingOptions[opt])
            except KeyError:
                raise HTTPException(
                    status_code=400, detail=f'"{opt}" is not a valid sort option'
                )

    users, count = crud.get_users(
        db=db,
        offset=offset,
        limit=limit,
        search=search,
        usernames=username,
        status=status,
        sort=sort,
        admins=owner if admin.is_sudo else [admin.username],
        return_with_count=True,
    )

    return {"users": users, "total": count}


@router.post("/users/reset", responses={403: responses._403, 404: responses._404})
def reset_users_data_usage(
    db: Session = Depends(get_db), admin: Admin = Depends(Admin.check_sudo_admin)
):
    """Reset all users data usage"""
    dbadmin = crud.get_admin(db, admin.username)
    crud.reset_all_users_data_usage(db=db, admin=dbadmin)
    startup_config = xray.config.include_db_users()
    xray.core.restart(startup_config)
    for node_id, node in list(xray.nodes.items()):
        if node.connected:
            xray.operations.restart_node(node_id, startup_config)
    return {"detail": "Users successfully reset."}


@router.get("/user/{username}/usage", response_model=UserUsagesResponse, responses={403: responses._403, 404: responses._404})
def get_user_usage(
    dbuser: UserResponse = Depends(get_validated_user),
    start: str = "",
    end: str = "",
    db: Session = Depends(get_db),
):
    """Get users usage"""
    start, end = validate_dates(start, end)

    usages = crud.get_user_usages(db, dbuser, start, end)

    return {"usages": usages, "username": dbuser.username}


@router.post("/user/{username}/active-next", response_model=UserResponse, responses={403: responses._403, 404: responses._404})
def active_next_plan(
    bg: BackgroundTasks,
    db: Session = Depends(get_db),
    dbuser: UserResponse = Depends(get_validated_user),
):
    """Reset user by next plan"""
    dbuser = crud.reset_user_by_next(db=db, dbuser=dbuser)

    if (dbuser is None or dbuser.next_plan is None):
        raise HTTPException(
            status_code=404,
            detail=f"User doesn't have next plan",
        )

    if dbuser.status in [UserStatus.active, UserStatus.on_hold]:
        bg.add_task(xray.operations.add_user, dbuser=dbuser)

    user = UserResponse.model_validate(dbuser)
    bg.add_task(
        report.user_data_reset_by_next, user=user, user_admin=dbuser.admin,
    )

    logger.info(f'User "{dbuser.username}"\'s usage was reset by next plan')
    return dbuser


@router.get("/users/usage", response_model=UsersUsagesResponse)
def get_users_usage(
    start: str = "",
    end: str = "",
    db: Session = Depends(get_db),
    owner: Union[List[str], None] = Query(None, alias="admin"),
    admin: Admin = Depends(Admin.get_current),
):
    """Get all users usage"""
    start, end = validate_dates(start, end)

    usages = crud.get_all_users_usages(
        db=db, start=start, end=end, admin=owner if admin.is_sudo else [admin.username]
    )

    return {"usages": usages}


def _serialize_session(session: UserSession, node_names: dict) -> dict:
    parsed_dests = parse_destinations_json(session.destinations, session.destination)
    primary_dest = parsed_dests[0]["host"] if parsed_dests else (normalize_host(session.destination) or None)
    primary_service = (
        parsed_dests[0]["service"]
        if parsed_dests
        else identify_service(session.destination)
    )
    return {
        "id": session.id,
        "user_id": session.user_id,
        "username": session.username,
        "node_id": session.node_id,
        "node_name": node_names.get(session.node_id) if session.node_id is not None else None,
        "ip_address": session.ip_address,
        "is_local_ip": is_loopback_ip(session.ip_address),
        "inbound_tag": session.inbound_tag,
        "outbound_tag": session.outbound_tag,
        "protocol": session.protocol,
        "network": session.network,
        "destination": primary_dest,
        "service": primary_service,
        "destinations": parsed_dests,
        "connection_count": int(session.connection_count or 0),
        "client_user_agent": session.client_user_agent,
        "used_traffic": int(session.used_traffic or 0),
        "is_online": bool(session.is_online),
        "connected_at": session.connected_at,
        "last_seen_at": session.last_seen_at,
        "disconnected_at": session.disconnected_at,
        "duration_seconds": session.duration_seconds,
    }


@router.get("/user/{username}/sessions", response_model=UserSessionsResponse, responses={403: responses._403, 404: responses._404})
def get_user_sessions(
    dbuser: UserResponse = Depends(get_validated_user),
    is_online: Optional[bool] = None,
    start: str = "",
    end: str = "",
    search: Optional[str] = None,
    include_noise: bool = False,
    offset: Optional[int] = Query(0, ge=0),
    limit: Optional[int] = Query(50, ge=1, le=500),
    db: Session = Depends(get_db),
):
    """Get a user's online/offline connection sessions"""
    start_dt, end_dt = validate_dates(start, end)
    sessions, total, summary, node_names = crud.get_user_sessions(
        db=db,
        user_id=dbuser.id,
        is_online=is_online,
        start=start_dt,
        end=end_dt,
        search=search,
        include_noise=include_noise,
        offset=offset,
        limit=limit,
    )
    return {
        "username": dbuser.username,
        "sessions": [_serialize_session(s, node_names) for s in sessions],
        "total": total,
        "summary": summary,
    }


@router.delete("/user/{username}/sessions", response_model=DeleteSessionsResponse, responses={403: responses._403, 404: responses._404})
def delete_user_sessions(
    dbuser: UserResponse = Depends(get_validated_user),
    noise_only: bool = False,
    older_than_days: Optional[int] = Query(None, ge=1, le=3650),
    offline_only: bool = True,
    db: Session = Depends(get_db),
):
    """Delete a user's historical/noise session logs"""
    deleted = crud.delete_user_sessions(
        db=db,
        user_id=dbuser.id,
        noise_only=noise_only,
        older_than_days=older_than_days,
        offline_only=offline_only,
    )
    return {"deleted": deleted}


@router.get("/users/sessions", response_model=UserSessionsResponse)
def get_all_users_sessions(
    is_online: Optional[bool] = None,
    start: str = "",
    end: str = "",
    search: Optional[str] = None,
    include_noise: bool = False,
    offset: Optional[int] = Query(0, ge=0),
    limit: Optional[int] = Query(50, ge=1, le=500),
    db: Session = Depends(get_db),
    admin: Admin = Depends(Admin.get_current),
):
    """Get online/offline connection sessions for all users"""
    start_dt, end_dt = validate_dates(start, end)
    sessions, total, summary, node_names = crud.get_user_sessions(
        db=db,
        admin_id=None if admin.is_sudo else admin.id,
        is_online=is_online,
        start=start_dt,
        end=end_dt,
        search=search,
        include_noise=include_noise,
        offset=offset,
        limit=limit,
    )
    return {
        "sessions": [_serialize_session(s, node_names) for s in sessions],
        "total": total,
        "summary": summary,
    }


@router.delete("/users/sessions", response_model=DeleteSessionsResponse)
def delete_all_users_sessions(
    noise_only: bool = False,
    older_than_days: Optional[int] = Query(None, ge=1, le=3650),
    offline_only: bool = True,
    db: Session = Depends(get_db),
    admin: Admin = Depends(Admin.get_current),
):
    """Delete historical/noise session logs for users managed by the current admin"""
    deleted = crud.delete_user_sessions(
        db=db,
        admin_id=None if admin.is_sudo else admin.id,
        noise_only=noise_only,
        older_than_days=older_than_days,
        offline_only=offline_only,
    )
    return {"deleted": deleted}


def _parse_daily_activity_bounds(
    start: str,
    end: str,
    tz_offset_minutes: int,
):
    offset = timedelta(minutes=tz_offset_minutes)
    start_dt: Optional[datetime] = None
    end_dt: Optional[datetime] = None
    try:
        if start:
            raw_start = start.strip()
            if len(raw_start) == 10:
                start_dt = datetime.combine(date.fromisoformat(raw_start), datetime.min.time()) - offset
            else:
                parsed = datetime.fromisoformat(raw_start.replace("Z", "+00:00"))
                start_dt = (
                    parsed.astimezone(timezone.utc).replace(tzinfo=None)
                    if parsed.tzinfo is not None
                    else parsed
                )
        if end:
            raw_end = end.strip()
            if len(raw_end) == 10:
                end_dt = (
                    datetime.combine(date.fromisoformat(raw_end), datetime.max.time().replace(microsecond=0))
                    - offset
                )
            else:
                parsed = datetime.fromisoformat(raw_end.replace("Z", "+00:00"))
                end_dt = (
                    parsed.astimezone(timezone.utc).replace(tzinfo=None)
                    if parsed.tzinfo is not None
                    else parsed
                )
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date format, use YYYY-MM-DD or ISO datetime")

    if start_dt is not None and end_dt is not None and start_dt > end_dt:
        raise HTTPException(status_code=400, detail="Start date must be before end date")
    return start_dt, end_dt


@router.get("/user/{username}/daily-activity", response_model=UserDailyActivityResponse, responses={403: responses._403, 404: responses._404})
def get_user_daily_activity(
    dbuser: UserResponse = Depends(get_validated_user),
    start: str = "",
    end: str = "",
    tz_offset_minutes: int = Query(210, ge=-720, le=840),
    min_sleep_minutes: int = Query(180, ge=30, le=1440),
    db: Session = Depends(get_db),
):
    """Get a user's daily activity summary with sleep intervals detected from offline gaps."""
    start_dt, end_dt = _parse_daily_activity_bounds(start, end, tz_offset_minutes)
    activities = crud.get_user_daily_activity(
        db=db,
        user_id=dbuser.id,
        start=start_dt,
        end=end_dt,
        tz_offset_minutes=tz_offset_minutes,
        min_sleep_minutes=min_sleep_minutes,
    )
    current_status = crud.get_user_current_activity_status(
        db=db,
        user_id=dbuser.id,
        tz_offset_minutes=tz_offset_minutes,
        min_sleep_minutes=min_sleep_minutes,
    )
    return {
        "username": dbuser.username,
        "tz_offset_minutes": tz_offset_minutes,
        "min_sleep_minutes": min_sleep_minutes,
        "current_status": current_status,
        "activities": activities,
        "total": len(activities),
    }


@router.get("/users/daily-activity", response_model=UserDailyActivityResponse)
def get_all_users_daily_activity(
    start: str = "",
    end: str = "",
    tz_offset_minutes: int = Query(210, ge=-720, le=840),
    min_sleep_minutes: int = Query(180, ge=30, le=1440),
    db: Session = Depends(get_db),
    admin: Admin = Depends(Admin.get_current),
):
    """Get daily activity summary for all users with sleep intervals detected from offline gaps."""
    start_dt, end_dt = _parse_daily_activity_bounds(start, end, tz_offset_minutes)
    activities = crud.get_user_daily_activity(
        db=db,
        admin_id=None if admin.is_sudo else admin.id,
        start=start_dt,
        end=end_dt,
        tz_offset_minutes=tz_offset_minutes,
        min_sleep_minutes=min_sleep_minutes,
    )
    return {
        "tz_offset_minutes": tz_offset_minutes,
        "min_sleep_minutes": min_sleep_minutes,
        "activities": activities,
        "total": len(activities),
    }


@router.get(
    "/user/{username}/insights",
    response_model=UserInsightsResponse,
    responses={403: responses._403, 404: responses._404, 400: responses._400},
)
def get_user_insights(
    dbuser: UserResponse = Depends(get_validated_user),
    start: str = "",
    end: str = "",
    tz_offset_minutes: int = Query(210, ge=-720, le=840),
    min_sleep_minutes: int = Query(180, ge=30, le=1440),
    db: Session = Depends(get_db),
):
    """Get per-user behavior insights, daily/weekly/monthly trends and lightweight forecast."""
    now_utc = datetime.utcnow()
    offset = timedelta(minutes=tz_offset_minutes)
    today_local = (now_utc + offset).date()
    try:
        end_date = date.fromisoformat(end[:10]) if end else today_local
        start_date = date.fromisoformat(start[:10]) if start else end_date - timedelta(days=29)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date format, use YYYY-MM-DD")
    if start_date > end_date:
        raise HTTPException(status_code=400, detail="Start date must be before end date")
    if (end_date - start_date).days > 729:
        raise HTTPException(status_code=400, detail="Date range must be 730 days or less")

    # Fetch enough history for forecasting even when a short range is selected.
    history_start_date = today_local - timedelta(days=29)
    all_start_date = min(start_date, history_start_date)
    all_end_date = max(end_date, today_local)
    query_start_utc = datetime.combine(all_start_date, datetime.min.time()) - offset
    query_end_utc = datetime.combine(all_end_date + timedelta(days=1), datetime.min.time()) - offset
    guard_start = query_start_utc - timedelta(days=2)
    sessions = (
        db.query(UserSession)
        .filter(
            UserSession.user_id == dbuser.id,
            not_(is_noise_session_clause(UserSession)),
            UserSession.connected_at <= query_end_utc + timedelta(days=1),
            or_(
                UserSession.connected_at >= guard_start,
                UserSession.disconnected_at.is_(None),
                UserSession.disconnected_at >= guard_start,
            ),
        )
        .order_by(UserSession.connected_at.asc())
        .all()
    )

    return build_user_insights(
        sessions=sessions,
        username=dbuser.username,
        start_date=start_date,
        end_date=end_date,
        tz_offset_minutes=tz_offset_minutes,
        min_sleep_minutes=min_sleep_minutes,
        now_utc=now_utc,
    )


@router.put("/user/{username}/set-owner", response_model=UserResponse)
def set_owner(
    admin_username: str,
    dbuser: UserResponse = Depends(get_validated_user),
    db: Session = Depends(get_db),
    admin: Admin = Depends(Admin.check_sudo_admin),
):
    """Set a new owner (admin) for a user."""
    new_admin = crud.get_admin(db, username=admin_username)
    if not new_admin:
        raise HTTPException(status_code=404, detail="Admin not found")

    dbuser = crud.set_owner(db, dbuser, new_admin)
    user = UserResponse.model_validate(dbuser)

    logger.info(f'{user.username}"owner successfully set to{admin.username}')

    return user


@router.get("/users/expired", response_model=List[str])
def get_expired_users(
    expired_after: Optional[datetime] = Query(None, example="2024-01-01T00:00:00"),
    expired_before: Optional[datetime] = Query(None, example="2024-01-31T23:59:59"),
    db: Session = Depends(get_db),
    admin: Admin = Depends(Admin.get_current),
):
    """
    Get users who have expired within the specified date range.

    - **expired_after** UTC datetime (optional)
    - **expired_before** UTC datetime (optional)
    - At least one of expired_after or expired_before must be provided for filtering
    - If both are omitted, returns all expired users
    """

    expired_after, expired_before = validate_dates(expired_after, expired_before)

    expired_users = get_expired_users_list(db, admin, expired_after, expired_before)
    return [u.username for u in expired_users]


@router.delete("/users/expired", response_model=List[str])
def delete_expired_users(
    bg: BackgroundTasks,
    expired_after: Optional[datetime] = Query(None, example="2024-01-01T00:00:00"),
    expired_before: Optional[datetime] = Query(None, example="2024-01-31T23:59:59"),
    db: Session = Depends(get_db),
    admin: Admin = Depends(Admin.get_current),
):
    """
    Delete users who have expired within the specified date range.

    - **expired_after** UTC datetime (optional)
    - **expired_before** UTC datetime (optional)
    - At least one of expired_after or expired_before must be provided
    """
    expired_after, expired_before = validate_dates(expired_after, expired_before)

    expired_users = get_expired_users_list(db, admin, expired_after, expired_before)
    removed_users = [u.username for u in expired_users]

    if not removed_users:
        raise HTTPException(
            status_code=404, detail="No expired users found in the specified date range"
        )

    crud.remove_users(db, expired_users)

    for removed_user in removed_users:
        logger.info(f'User "{removed_user}" deleted')
        bg.add_task(
            report.user_deleted,
            username=removed_user,
            user_admin=next(
                (u.admin for u in expired_users if u.username == removed_user), None
            ),
            by=admin,
        )

    return removed_users
