"""
Functions for managing proxy hosts, users, user templates, nodes, and administrative tasks.
"""

from datetime import datetime, timedelta, timezone
from enum import Enum
from typing import Dict, List, Optional, Tuple, Union

from sqlalchemy import and_, case, delete, func, not_, or_
from sqlalchemy.orm import Query, Session, joinedload
from sqlalchemy.sql.functions import coalesce

from app.db.models import (
    JWT,
    TLS,
    Admin,
    AdminUsageLogs,
    NextPlan,
    Node,
    NodeUsage,
    NodeUserUsage,
    NotificationReminder,
    Proxy,
    ProxyHost,
    ProxyInbound,
    ProxyTypes,
    RenewalLog,
    RenewalPlan,
    System,
    User,
    UserSession,
    UserTemplate,
    UserUsageResetLogs,
)
from app.models.admin import AdminCreate, AdminModify, AdminPartialModify
from app.models.node import NodeCreate, NodeModify, NodeStatus, NodeUsageResponse
from app.models.proxy import ProxyHost as ProxyHostModify
from app.models.renewal import RenewalPlanCreate, RenewalPlanUpdate
from app.models.user import (
    ReminderType,
    UserCreate,
    UserDataLimitResetStrategy,
    UserModify,
    UserResponse,
    UserStatus,
    UserUsageResponse,
)
from app.models.user_template import UserTemplateCreate, UserTemplateModify
from app.utils.helpers import calculate_expiration_days, calculate_usage_percent
from config import NOTIFY_DAYS_LEFT, NOTIFY_REACHED_USAGE_PERCENT, USERS_AUTODELETE_DAYS


def add_default_host(db: Session, inbound: ProxyInbound):
    """
    Adds a default host to a proxy inbound.

    Args:
        db (Session): Database session.
        inbound (ProxyInbound): Proxy inbound to add the default host to.
    """
    host = ProxyHost(remark="🚀 Ghaar ({USERNAME}) [{PROTOCOL} - {TRANSPORT}]", address="{SERVER_IP}", inbound=inbound)
    db.add(host)
    db.commit()


def get_or_create_inbound(db: Session, inbound_tag: str) -> ProxyInbound:
    """
    Retrieves or creates a proxy inbound based on the given tag.

    Args:
        db (Session): Database session.
        inbound_tag (str): The tag of the inbound.

    Returns:
        ProxyInbound: The retrieved or newly created proxy inbound.
    """
    inbound = db.query(ProxyInbound).filter(ProxyInbound.tag == inbound_tag).first()
    if not inbound:
        inbound = ProxyInbound(tag=inbound_tag)
        db.add(inbound)
        db.commit()
        add_default_host(db, inbound)
        db.refresh(inbound)
    return inbound


def get_hosts(db: Session, inbound_tag: str) -> List[ProxyHost]:
    """
    Retrieves hosts for a given inbound tag.

    Args:
        db (Session): Database session.
        inbound_tag (str): The tag of the inbound.

    Returns:
        List[ProxyHost]: List of hosts for the inbound.
    """
    inbound = get_or_create_inbound(db, inbound_tag)
    return inbound.hosts


def add_host(db: Session, inbound_tag: str, host: ProxyHostModify) -> List[ProxyHost]:
    """
    Adds a new host to a proxy inbound.

    Args:
        db (Session): Database session.
        inbound_tag (str): The tag of the inbound.
        host (ProxyHostModify): Host details to be added.

    Returns:
        List[ProxyHost]: Updated list of hosts for the inbound.
    """
    inbound = get_or_create_inbound(db, inbound_tag)
    inbound.hosts.append(
        ProxyHost(
            remark=host.remark,
            address=host.address,
            port=host.port,
            path=host.path,
            sni=host.sni,
            host=host.host,
            inbound=inbound,
            security=host.security,
            alpn=host.alpn,
            fingerprint=host.fingerprint
        )
    )
    db.commit()
    db.refresh(inbound)
    return inbound.hosts


def update_hosts(db: Session, inbound_tag: str, modified_hosts: List[ProxyHostModify]) -> List[ProxyHost]:
    """
    Updates hosts for a given inbound tag.

    Args:
        db (Session): Database session.
        inbound_tag (str): The tag of the inbound.
        modified_hosts (List[ProxyHostModify]): List of modified hosts.

    Returns:
        List[ProxyHost]: Updated list of hosts for the inbound.
    """
    inbound = get_or_create_inbound(db, inbound_tag)
    inbound.hosts = [
        ProxyHost(
            remark=host.remark,
            address=host.address,
            port=host.port,
            path=host.path,
            sni=host.sni,
            host=host.host,
            inbound=inbound,
            security=host.security,
            alpn=host.alpn,
            fingerprint=host.fingerprint,
            allowinsecure=host.allowinsecure,
            is_disabled=host.is_disabled,
            mux_enable=host.mux_enable,
            fragment_setting=host.fragment_setting,
            noise_setting=host.noise_setting,
            random_user_agent=host.random_user_agent,
            use_sni_as_host=host.use_sni_as_host,
        ) for host in modified_hosts
    ]
    db.commit()
    db.refresh(inbound)
    return inbound.hosts


def get_user_queryset(db: Session) -> Query:
    """
    Retrieves the base user query with joined admin details.

    Args:
        db (Session): Database session.

    Returns:
        Query: Base user query.
    """
    return db.query(User).options(joinedload(User.admin)).options(joinedload(User.next_plan))


def get_user(db: Session, username: str) -> Optional[User]:
    """
    Retrieves a user by username.

    Args:
        db (Session): Database session.
        username (str): The username of the user.

    Returns:
        Optional[User]: The user object if found, else None.
    """
    return get_user_queryset(db).filter(User.username == username).first()


def get_user_by_id(db: Session, user_id: int) -> Optional[User]:
    """
    Retrieves a user by user ID.

    Args:
        db (Session): Database session.
        user_id (int): The ID of the user.

    Returns:
        Optional[User]: The user object if found, else None.
    """
    return get_user_queryset(db).filter(User.id == user_id).first()


UsersSortingOptions = Enum('UsersSortingOptions', {
    'username': User.username.asc(),
    'used_traffic': User.used_traffic.asc(),
    'data_limit': User.data_limit.asc(),
    'expire': User.expire.asc(),
    'created_at': User.created_at.asc(),
    '-username': User.username.desc(),
    '-used_traffic': User.used_traffic.desc(),
    '-data_limit': User.data_limit.desc(),
    '-expire': User.expire.desc(),
    '-created_at': User.created_at.desc(),
})


def get_users(db: Session,
              offset: Optional[int] = None,
              limit: Optional[int] = None,
              usernames: Optional[List[str]] = None,
              search: Optional[str] = None,
              status: Optional[Union[UserStatus, list]] = None,
              sort: Optional[List[UsersSortingOptions]] = None,
              admin: Optional[Admin] = None,
              admins: Optional[List[str]] = None,
              reset_strategy: Optional[Union[UserDataLimitResetStrategy, list]] = None,
              return_with_count: bool = False) -> Union[List[User], Tuple[List[User], int]]:
    """
    Retrieves users based on various filters and options.

    Args:
        db (Session): Database session.
        offset (Optional[int]): Number of records to skip.
        limit (Optional[int]): Number of records to retrieve.
        usernames (Optional[List[str]]): List of usernames to filter by.
        search (Optional[str]): Search term to filter by username or note.
        status (Optional[Union[UserStatus, list]]): User status or list of statuses to filter by.
        sort (Optional[List[UsersSortingOptions]]): Sorting options.
        admin (Optional[Admin]): Admin to filter users by.
        admins (Optional[List[str]]): List of admin usernames to filter users by.
        reset_strategy (Optional[Union[UserDataLimitResetStrategy, list]]): Data limit reset strategy to filter by.
        return_with_count (bool): Whether to return the total count of users.

    Returns:
        Union[List[User], Tuple[List[User], int]]: List of users or tuple of users and total count.
    """
    query = get_user_queryset(db)

    if search:
        query = query.filter(or_(User.username.ilike(f"%{search}%"), User.note.ilike(f"%{search}%")))

    if usernames:
        query = query.filter(User.username.in_(usernames))

    if status:
        if isinstance(status, list):
            query = query.filter(User.status.in_(status))
        else:
            query = query.filter(User.status == status)

    if reset_strategy:
        if isinstance(reset_strategy, list):
            query = query.filter(User.data_limit_reset_strategy.in_(reset_strategy))
        else:
            query = query.filter(User.data_limit_reset_strategy == reset_strategy)

    if admin:
        query = query.filter(User.admin == admin)

    if admins:
        query = query.filter(User.admin.has(Admin.username.in_(admins)))

    if return_with_count:
        count = query.count()

    if sort:
        query = query.order_by(*(opt.value for opt in sort))

    if offset:
        query = query.offset(offset)
    if limit:
        query = query.limit(limit)

    if return_with_count:
        return query.all(), count

    return query.all()


def get_user_usages(db: Session, dbuser: User, start: datetime, end: datetime) -> List[UserUsageResponse]:
    """
    Retrieves user usages within a specified date range.

    Args:
        db (Session): Database session.
        dbuser (User): The user object.
        start (datetime): Start date for usage retrieval.
        end (datetime): End date for usage retrieval.

    Returns:
        List[UserUsageResponse]: List of user usage responses.
    """

    usages = {0: UserUsageResponse(  # Main Core
        node_id=None,
        node_name="Master",
        used_traffic=0
    )}

    for node in db.query(Node).all():
        usages[node.id] = UserUsageResponse(
            node_id=node.id,
            node_name=node.name,
            used_traffic=0
        )

    cond = and_(NodeUserUsage.user_id == dbuser.id,
                NodeUserUsage.created_at >= start,
                NodeUserUsage.created_at <= end)

    for v in db.query(NodeUserUsage).filter(cond):
        try:
            usages[v.node_id or 0].used_traffic += v.used_traffic
        except KeyError:
            pass

    return list(usages.values())


def get_users_count(db: Session, status: UserStatus = None, admin: Admin = None) -> int:
    """
    Retrieves the count of users based on status and admin filters.

    Args:
        db (Session): Database session.
        status (UserStatus, optional): Status to filter users by.
        admin (Admin, optional): Admin to filter users by.

    Returns:
        int: Count of users matching the criteria.
    """
    query = db.query(User.id)
    if admin:
        query = query.filter(User.admin == admin)
    if status:
        query = query.filter(User.status == status)
    return query.count()


def create_user(db: Session, user: UserCreate, admin: Admin = None) -> User:
    """
    Creates a new user with provided details.

    Args:
        db (Session): Database session.
        user (UserCreate): User creation details.
        admin (Admin, optional): Admin associated with the user.

    Returns:
        User: The created user object.
    """
    excluded_inbounds_tags = user.excluded_inbounds
    proxies = []
    for proxy_type, settings in user.proxies.items():
        excluded_inbounds = [
            get_or_create_inbound(db, tag) for tag in excluded_inbounds_tags[proxy_type]
        ]
        proxies.append(
            Proxy(type=proxy_type.value,
                  settings=settings.dict(no_obj=True),
                  excluded_inbounds=excluded_inbounds)
        )

    dbuser = User(
        username=user.username,
        proxies=proxies,
        status=user.status,
        data_limit=(user.data_limit or None),
        expire=(user.expire or None),
        admin=admin,
        data_limit_reset_strategy=user.data_limit_reset_strategy,
        note=user.note,
        on_hold_expire_duration=(user.on_hold_expire_duration or None),
        on_hold_timeout=(user.on_hold_timeout or None),
        auto_delete_in_days=user.auto_delete_in_days,
        next_plan=NextPlan(
            data_limit=user.next_plan.data_limit,
            expire=user.next_plan.expire,
            add_remaining_traffic=user.next_plan.add_remaining_traffic,
            fire_on_either=user.next_plan.fire_on_either,
        ) if user.next_plan else None
    )
    db.add(dbuser)
    db.commit()
    db.refresh(dbuser)
    return dbuser


def remove_user(db: Session, dbuser: User) -> User:
    """
    Removes a user from the database.

    Args:
        db (Session): Database session.
        dbuser (User): The user object to be removed.

    Returns:
        User: The removed user object.
    """
    db.delete(dbuser)
    db.commit()
    return dbuser


def remove_users(db: Session, dbusers: List[User]):
    """
    Removes multiple users from the database.

    Args:
        db (Session): Database session.
        dbusers (List[User]): List of user objects to be removed.
    """
    for dbuser in dbusers:
        db.delete(dbuser)
    db.commit()
    return


def update_user(db: Session, dbuser: User, modify: UserModify) -> User:
    """
    Updates a user with new details.

    Args:
        db (Session): Database session.
        dbuser (User): The user object to be updated.
        modify (UserModify): New details for the user.

    Returns:
        User: The updated user object.
    """
    added_proxies: Dict[ProxyTypes, Proxy] = {}
    if modify.proxies:
        for proxy_type, settings in modify.proxies.items():
            dbproxy = db.query(Proxy) \
                .where(Proxy.user == dbuser, Proxy.type == proxy_type) \
                .first()
            if dbproxy:
                dbproxy.settings = settings.dict(no_obj=True)
            else:
                new_proxy = Proxy(type=proxy_type, settings=settings.dict(no_obj=True))
                dbuser.proxies.append(new_proxy)
                added_proxies.update({proxy_type: new_proxy})
        for proxy in dbuser.proxies:
            if proxy.type not in modify.proxies:
                db.delete(proxy)
    if modify.inbounds:
        for proxy_type, tags in modify.excluded_inbounds.items():
            dbproxy = db.query(Proxy) \
                .where(Proxy.user == dbuser, Proxy.type == proxy_type) \
                .first() or added_proxies.get(proxy_type)
            if dbproxy:
                dbproxy.excluded_inbounds = [get_or_create_inbound(db, tag) for tag in tags]

    if modify.status is not None:
        dbuser.status = modify.status

    if modify.data_limit is not None:
        dbuser.data_limit = (modify.data_limit or None)
        if dbuser.status not in (UserStatus.expired, UserStatus.disabled):
            if not dbuser.data_limit or dbuser.used_traffic < dbuser.data_limit:
                if dbuser.status != UserStatus.on_hold:
                    dbuser.status = UserStatus.active

                for percent in sorted(NOTIFY_REACHED_USAGE_PERCENT, reverse=True):
                    if not dbuser.data_limit or (calculate_usage_percent(
                            dbuser.used_traffic, dbuser.data_limit) < percent):
                        reminder = get_notification_reminder(db, dbuser.id, ReminderType.data_usage, threshold=percent)
                        if reminder:
                            delete_notification_reminder(db, reminder)

            else:
                dbuser.status = UserStatus.limited

    if modify.expire is not None:
        dbuser.expire = (modify.expire or None)
        if dbuser.status in (UserStatus.active, UserStatus.expired):
            if not dbuser.expire or dbuser.expire > datetime.utcnow().timestamp():
                dbuser.status = UserStatus.active
                for days_left in sorted(NOTIFY_DAYS_LEFT):
                    if not dbuser.expire or (calculate_expiration_days(
                            dbuser.expire) > days_left):
                        reminder = get_notification_reminder(
                            db, dbuser.id, ReminderType.expiration_date, threshold=days_left)
                        if reminder:
                            delete_notification_reminder(db, reminder)
            else:
                dbuser.status = UserStatus.expired

    if modify.note is not None:
        dbuser.note = modify.note or None

    if modify.data_limit_reset_strategy is not None:
        dbuser.data_limit_reset_strategy = modify.data_limit_reset_strategy.value

    if modify.on_hold_timeout is not None:
        dbuser.on_hold_timeout = modify.on_hold_timeout

    if modify.on_hold_expire_duration is not None:
        dbuser.on_hold_expire_duration = modify.on_hold_expire_duration

    if modify.next_plan is not None:
        dbuser.next_plan = NextPlan(
            data_limit=modify.next_plan.data_limit,
            expire=modify.next_plan.expire,
            add_remaining_traffic=modify.next_plan.add_remaining_traffic,
            fire_on_either=modify.next_plan.fire_on_either,
        )
    elif dbuser.next_plan is not None:
        db.delete(dbuser.next_plan)

    dbuser.edit_at = datetime.utcnow()

    db.commit()
    db.refresh(dbuser)
    return dbuser


def reset_user_data_usage(db: Session, dbuser: User) -> User:
    """
    Resets the data usage of a user and logs the reset.

    Args:
        db (Session): Database session.
        dbuser (User): The user object whose data usage is to be reset.

    Returns:
        User: The updated user object.
    """
    usage_log = UserUsageResetLogs(
        user=dbuser,
        used_traffic_at_reset=dbuser.used_traffic,
    )
    db.add(usage_log)

    dbuser.used_traffic = 0
    dbuser.node_usages.clear()
    if dbuser.status not in (UserStatus.expired or UserStatus.disabled):
        dbuser.status = UserStatus.active.value

    if dbuser.next_plan:
        db.delete(dbuser.next_plan)
        dbuser.next_plan = None
    db.add(dbuser)

    db.commit()
    db.refresh(dbuser)
    return dbuser


def reset_user_by_next(db: Session, dbuser: User) -> User:
    """
    Resets the data usage of a user based on next user.

    Args:
        db (Session): Database session.
        dbuser (User): The user object whose data usage is to be reset.

    Returns:
        User: The updated user object.
    """

    if (dbuser.next_plan is None):
        return

    usage_log = UserUsageResetLogs(
        user=dbuser,
        used_traffic_at_reset=dbuser.used_traffic,
    )
    db.add(usage_log)

    dbuser.node_usages.clear()
    dbuser.status = UserStatus.active.value

    dbuser.data_limit = dbuser.next_plan.data_limit + \
        (0 if dbuser.next_plan.add_remaining_traffic else dbuser.data_limit - dbuser.used_traffic)
    dbuser.expire = dbuser.next_plan.expire

    dbuser.used_traffic = 0
    db.delete(dbuser.next_plan)
    dbuser.next_plan = None
    db.add(dbuser)

    db.commit()
    db.refresh(dbuser)
    return dbuser


def revoke_user_sub(db: Session, dbuser: User) -> User:
    """
    Revokes the subscription of a user and updates proxies settings.

    Args:
        db (Session): Database session.
        dbuser (User): The user object whose subscription is to be revoked.

    Returns:
        User: The updated user object.
    """
    dbuser.sub_revoked_at = datetime.utcnow()

    user = UserResponse.model_validate(dbuser)
    for proxy_type, settings in user.proxies.copy().items():
        settings.revoke()
        user.proxies[proxy_type] = settings
    dbuser = update_user(db, dbuser, user)

    db.commit()
    db.refresh(dbuser)
    return dbuser


def update_user_sub(db: Session, dbuser: User, user_agent: str) -> User:
    """
    Updates the user's subscription details.

    Args:
        db (Session): Database session.
        dbuser (User): The user object whose subscription is to be updated.
        user_agent (str): The user agent string to update.

    Returns:
        User: The updated user object.
    """
    dbuser.sub_updated_at = datetime.utcnow()
    dbuser.sub_last_user_agent = user_agent

    db.commit()
    db.refresh(dbuser)
    return dbuser


def reset_all_users_data_usage(db: Session, admin: Optional[Admin] = None):
    """
    Resets the data usage for all users or users under a specific admin.

    Args:
        db (Session): Database session.
        admin (Optional[Admin]): Admin to filter users by, if any.
    """
    query = get_user_queryset(db)

    if admin:
        query = query.filter(User.admin == admin)

    for dbuser in query.all():
        dbuser.used_traffic = 0
        if dbuser.status not in [UserStatus.on_hold, UserStatus.expired, UserStatus.disabled]:
            dbuser.status = UserStatus.active
        dbuser.usage_logs.clear()
        dbuser.node_usages.clear()
        if dbuser.next_plan:
            db.delete(dbuser.next_plan)
            dbuser.next_plan = None
        db.add(dbuser)

    db.commit()


def disable_all_active_users(db: Session, admin: Optional[Admin] = None):
    """
    Disable all active users or users under a specific admin.

    Args:
        db (Session): Database session.
        admin (Optional[Admin]): Admin to filter users by, if any.
    """
    query = db.query(User).filter(User.status.in_((UserStatus.active, UserStatus.on_hold)))
    if admin:
        query = query.filter(User.admin == admin)

    query.update({User.status: UserStatus.disabled, User.last_status_change: datetime.utcnow()}, synchronize_session=False)

    db.commit()


def activate_all_disabled_users(db: Session, admin: Optional[Admin] = None):
    """
    Activate all disabled users or users under a specific admin.

    Args:
        db (Session): Database session.
        admin (Optional[Admin]): Admin to filter users by, if any.
    """
    query_for_active_users = db.query(User).filter(User.status == UserStatus.disabled)
    query_for_on_hold_users = db.query(User).filter(
        and_(
            User.status == UserStatus.disabled, User.expire.is_(
                None), User.on_hold_expire_duration.isnot(None), User.online_at.is_(None)
        ))
    if admin:
        query_for_active_users = query_for_active_users.filter(User.admin == admin)
        query_for_on_hold_users = query_for_on_hold_users.filter(User.admin == admin)

    query_for_on_hold_users.update(
        {User.status: UserStatus.on_hold, User.last_status_change: datetime.utcnow()}, synchronize_session=False)
    query_for_active_users.update(
        {User.status: UserStatus.active, User.last_status_change: datetime.utcnow()}, synchronize_session=False)

    db.commit()


def autodelete_expired_users(db: Session,
                             include_limited_users: bool = False) -> List[User]:
    """
    Deletes expired (optionally also limited) users whose auto-delete time has passed.

    Args:
        db (Session): Database session
        include_limited_users (bool, optional): Whether to delete limited users as well.
            Defaults to False.

    Returns:
        list[User]: List of deleted users.
    """
    target_status = (
        [UserStatus.expired] if not include_limited_users
        else [UserStatus.expired, UserStatus.limited]
    )

    auto_delete = coalesce(User.auto_delete_in_days, USERS_AUTODELETE_DAYS)

    query = db.query(
        User, auto_delete,  # Use global auto-delete days as fallback
    ).filter(
        auto_delete >= 0,  # Negative values prevent auto-deletion
        User.status.in_(target_status),
    ).options(joinedload(User.admin))

    # TODO: Handle time filter in query itself (NOTE: Be careful with sqlite's strange datetime handling)
    expired_users = [
        user
        for (user, auto_delete) in query
        if user.last_status_change + timedelta(days=auto_delete) <= datetime.utcnow()
    ]

    if expired_users:
        remove_users(db, expired_users)

    return expired_users


def get_all_users_usages(
        db: Session, admin: Admin, start: datetime, end: datetime
) -> List[UserUsageResponse]:
    """
    Retrieves usage data for all users associated with an admin within a specified time range.

    This function calculates the total traffic used by users across different nodes,
    including a "Master" node that represents the main core.

    Args:
        db (Session): Database session for querying.
        admin (Admin): The admin user for which to retrieve user usage data.
        start (datetime): The start date and time of the period to consider.
        end (datetime): The end date and time of the period to consider.

    Returns:
        List[UserUsageResponse]: A list of UserUsageResponse objects, each representing
        the usage data for a specific node or the main core.
    """
    usages = {0: UserUsageResponse(  # Main Core
        node_id=None,
        node_name="Master",
        used_traffic=0
    )}

    for node in db.query(Node).all():
        usages[node.id] = UserUsageResponse(
            node_id=node.id,
            node_name=node.name,
            used_traffic=0
        )

    admin_users = set(user.id for user in get_users(db=db, admins=admin))

    cond = and_(
        NodeUserUsage.created_at >= start,
        NodeUserUsage.created_at <= end,
        NodeUserUsage.user_id.in_(admin_users)
    )

    for v in db.query(NodeUserUsage).filter(cond):
        try:
            usages[v.node_id or 0].used_traffic += v.used_traffic
        except KeyError:
            pass

    return list(usages.values())


def update_user_status(db: Session, dbuser: User, status: UserStatus) -> User:
    """
    Updates a user's status and records the time of change.

    Args:
        db (Session): Database session.
        dbuser (User): The user to update.
        status (UserStatus): The new status.

    Returns:
        User: The updated user object.
    """
    dbuser.status = status
    dbuser.last_status_change = datetime.utcnow()
    db.commit()
    db.refresh(dbuser)
    return dbuser


def set_owner(db: Session, dbuser: User, admin: Admin) -> User:
    """
    Sets the owner (admin) of a user.

    Args:
        db (Session): Database session.
        dbuser (User): The user object whose owner is to be set.
        admin (Admin): The admin to set as owner.

    Returns:
        User: The updated user object.
    """
    dbuser.admin = admin
    db.commit()
    db.refresh(dbuser)
    return dbuser


def start_user_expire(db: Session, dbuser: User) -> User:
    """
    Starts the expiration timer for a user.

    Args:
        db (Session): Database session.
        dbuser (User): The user object whose expiration timer is to be started.

    Returns:
        User: The updated user object.
    """
    expire = int(datetime.utcnow().timestamp()) + dbuser.on_hold_expire_duration
    dbuser.expire = expire
    dbuser.on_hold_expire_duration = None
    dbuser.on_hold_timeout = None
    db.commit()
    db.refresh(dbuser)
    return dbuser


def get_system_usage(db: Session) -> System:
    """
    Retrieves system usage information.

    Args:
        db (Session): Database session.

    Returns:
        System: System usage information.
    """
    return db.query(System).first()


def get_jwt_secret_key(db: Session) -> str:
    """
    Retrieves the JWT secret key.

    Args:
        db (Session): Database session.

    Returns:
        str: JWT secret key.
    """
    return db.query(JWT).first().secret_key


def get_tls_certificate(db: Session) -> TLS:
    """
    Retrieves the TLS certificate.

    Args:
        db (Session): Database session.

    Returns:
        TLS: TLS certificate information.
    """
    return db.query(TLS).first()


def get_admin(db: Session, username: str) -> Admin:
    """
    Retrieves an admin by username.

    Args:
        db (Session): Database session.
        username (str): The username of the admin.

    Returns:
        Admin: The admin object.
    """
    return db.query(Admin).filter(Admin.username == username).first()


def create_admin(db: Session, admin: AdminCreate) -> Admin:
    """
    Creates a new admin in the database.

    Args:
        db (Session): Database session.
        admin (AdminCreate): The admin creation data.

    Returns:
        Admin: The created admin object.
    """
    dbadmin = Admin(
        username=admin.username,
        hashed_password=admin.hashed_password,
        is_sudo=admin.is_sudo,
        telegram_id=admin.telegram_id if admin.telegram_id else None,
        discord_webhook=admin.discord_webhook if admin.discord_webhook else None
    )
    db.add(dbadmin)
    db.commit()
    db.refresh(dbadmin)
    return dbadmin


def update_admin(db: Session, dbadmin: Admin, modified_admin: AdminModify) -> Admin:
    """
    Updates an admin's details.

    Args:
        db (Session): Database session.
        dbadmin (Admin): The admin object to be updated.
        modified_admin (AdminModify): The modified admin data.

    Returns:
        Admin: The updated admin object.
    """
    if modified_admin.is_sudo:
        dbadmin.is_sudo = modified_admin.is_sudo
    if modified_admin.password is not None and dbadmin.hashed_password != modified_admin.hashed_password:
        dbadmin.hashed_password = modified_admin.hashed_password
        dbadmin.password_reset_at = datetime.utcnow()
    if modified_admin.telegram_id:
        dbadmin.telegram_id = modified_admin.telegram_id
    if modified_admin.discord_webhook:
        dbadmin.discord_webhook = modified_admin.discord_webhook

    db.commit()
    db.refresh(dbadmin)
    return dbadmin


def partial_update_admin(db: Session, dbadmin: Admin, modified_admin: AdminPartialModify) -> Admin:
    """
    Partially updates an admin's details.

    Args:
        db (Session): Database session.
        dbadmin (Admin): The admin object to be updated.
        modified_admin (AdminPartialModify): The modified admin data.

    Returns:
        Admin: The updated admin object.
    """
    if modified_admin.is_sudo is not None:
        dbadmin.is_sudo = modified_admin.is_sudo
    if modified_admin.password is not None and dbadmin.hashed_password != modified_admin.hashed_password:
        dbadmin.hashed_password = modified_admin.hashed_password
        dbadmin.password_reset_at = datetime.utcnow()
    if modified_admin.telegram_id is not None:
        dbadmin.telegram_id = modified_admin.telegram_id
    if modified_admin.discord_webhook is not None:
        dbadmin.discord_webhook = modified_admin.discord_webhook

    db.commit()
    db.refresh(dbadmin)
    return dbadmin


def remove_admin(db: Session, dbadmin: Admin) -> Admin:
    """
    Removes an admin from the database.

    Args:
        db (Session): Database session.
        dbadmin (Admin): The admin object to be removed.

    Returns:
        Admin: The removed admin object.
    """
    db.delete(dbadmin)
    db.commit()
    return dbadmin


def get_admin_by_id(db: Session, id: int) -> Admin:
    """
    Retrieves an admin by their ID.

    Args:
        db (Session): Database session.
        id (int): The ID of the admin.

    Returns:
        Admin: The admin object.
    """
    return db.query(Admin).filter(Admin.id == id).first()


def get_admin_by_telegram_id(db: Session, telegram_id: int) -> Admin:
    """
    Retrieves an admin by their Telegram ID.

    Args:
        db (Session): Database session.
        telegram_id (int): The Telegram ID of the admin.

    Returns:
        Admin: The admin object.
    """
    return db.query(Admin).filter(Admin.telegram_id == telegram_id).first()


def get_admins(db: Session,
               offset: Optional[int] = None,
               limit: Optional[int] = None,
               username: Optional[str] = None) -> List[Admin]:
    """
    Retrieves a list of admins with optional filters and pagination.

    Args:
        db (Session): Database session.
        offset (Optional[int]): The number of records to skip (for pagination).
        limit (Optional[int]): The maximum number of records to return.
        username (Optional[str]): The username to filter by.

    Returns:
        List[Admin]: A list of admin objects.
    """
    query = db.query(Admin)
    if username:
        query = query.filter(Admin.username.ilike(f'%{username}%'))
    if offset:
        query = query.offset(offset)
    if limit:
        query = query.limit(limit)
    return query.all()


def reset_admin_usage(db: Session, dbadmin: Admin) -> int:
    """
    Retrieves an admin's usage by their username.
    Args:
        db (Session): Database session.
        dbadmin (Admin): The admin object to be updated.
    Returns:
        Admin: The updated admin.
    """
    if (dbadmin.users_usage == 0):
        return dbadmin

    usage_log = AdminUsageLogs(
        admin=dbadmin,
        used_traffic_at_reset=dbadmin.users_usage
    )
    db.add(usage_log)
    dbadmin.users_usage = 0

    db.commit()
    db.refresh(dbadmin)
    return dbadmin


def create_user_template(db: Session, user_template: UserTemplateCreate) -> UserTemplate:
    """
    Creates a new user template in the database.

    Args:
        db (Session): Database session.
        user_template (UserTemplateCreate): The user template creation data.

    Returns:
        UserTemplate: The created user template object.
    """
    inbound_tags: List[str] = []
    for _, i in user_template.inbounds.items():
        inbound_tags.extend(i)
    dbuser_template = UserTemplate(
        name=user_template.name,
        data_limit=user_template.data_limit,
        expire_duration=user_template.expire_duration,
        username_prefix=user_template.username_prefix,
        username_suffix=user_template.username_suffix,
        inbounds=db.query(ProxyInbound).filter(ProxyInbound.tag.in_(inbound_tags)).all()
    )
    db.add(dbuser_template)
    db.commit()
    db.refresh(dbuser_template)
    return dbuser_template


def update_user_template(
        db: Session, dbuser_template: UserTemplate, modified_user_template: UserTemplateModify) -> UserTemplate:
    """
    Updates a user template's details.

    Args:
        db (Session): Database session.
        dbuser_template (UserTemplate): The user template object to be updated.
        modified_user_template (UserTemplateModify): The modified user template data.

    Returns:
        UserTemplate: The updated user template object.
    """
    if modified_user_template.name is not None:
        dbuser_template.name = modified_user_template.name
    if modified_user_template.data_limit is not None:
        dbuser_template.data_limit = modified_user_template.data_limit
    if modified_user_template.expire_duration is not None:
        dbuser_template.expire_duration = modified_user_template.expire_duration
    if modified_user_template.username_prefix is not None:
        dbuser_template.username_prefix = modified_user_template.username_prefix
    if modified_user_template.username_suffix is not None:
        dbuser_template.username_suffix = modified_user_template.username_suffix

    if modified_user_template.inbounds:
        inbound_tags: List[str] = []
        for _, i in modified_user_template.inbounds.items():
            inbound_tags.extend(i)
        dbuser_template.inbounds = db.query(ProxyInbound).filter(ProxyInbound.tag.in_(inbound_tags)).all()

    db.commit()
    db.refresh(dbuser_template)
    return dbuser_template


def remove_user_template(db: Session, dbuser_template: UserTemplate):
    """
    Removes a user template from the database.

    Args:
        db (Session): Database session.
        dbuser_template (UserTemplate): The user template object to be removed.
    """
    db.delete(dbuser_template)
    db.commit()


def get_user_template(db: Session, user_template_id: int) -> UserTemplate:
    """
    Retrieves a user template by its ID.

    Args:
        db (Session): Database session.
        user_template_id (int): The ID of the user template.

    Returns:
        UserTemplate: The user template object.
    """
    return db.query(UserTemplate).filter(UserTemplate.id == user_template_id).first()


def get_user_templates(
        db: Session, offset: Union[int, None] = None, limit: Union[int, None] = None) -> List[UserTemplate]:
    """
    Retrieves a list of user templates with optional pagination.

    Args:
        db (Session): Database session.
        offset (Union[int, None]): The number of records to skip (for pagination).
        limit (Union[int, None]): The maximum number of records to return.

    Returns:
        List[UserTemplate]: A list of user template objects.
    """
    dbuser_templates = db.query(UserTemplate)
    if offset:
        dbuser_templates = dbuser_templates.offset(offset)
    if limit:
        dbuser_templates = dbuser_templates.limit(limit)

    return dbuser_templates.all()


def get_node(db: Session, name: str) -> Optional[Node]:
    """
    Retrieves a node by its name.

    Args:
        db (Session): The database session.
        name (str): The name of the node to retrieve.

    Returns:
        Optional[Node]: The Node object if found, None otherwise.
    """
    return db.query(Node).filter(Node.name == name).first()


def get_node_by_id(db: Session, node_id: int) -> Optional[Node]:
    """
    Retrieves a node by its ID.

    Args:
        db (Session): The database session.
        node_id (int): The ID of the node to retrieve.

    Returns:
        Optional[Node]: The Node object if found, None otherwise.
    """
    return db.query(Node).filter(Node.id == node_id).first()


def get_nodes(db: Session,
              status: Optional[Union[NodeStatus, list]] = None,
              enabled: bool = None) -> List[Node]:
    """
    Retrieves nodes based on optional status and enabled filters.

    Args:
        db (Session): The database session.
        status (Optional[Union[NodeStatus, list]]): The status or list of statuses to filter by.
        enabled (bool): If True, excludes disabled nodes.

    Returns:
        List[Node]: A list of Node objects matching the criteria.
    """
    query = db.query(Node)

    if status:
        if isinstance(status, list):
            query = query.filter(Node.status.in_(status))
        else:
            query = query.filter(Node.status == status)

    if enabled:
        query = query.filter(Node.status != NodeStatus.disabled)

    return query.all()


def get_nodes_usage(db: Session, start: datetime, end: datetime) -> List[NodeUsageResponse]:
    """
    Retrieves usage data for all nodes within a specified time range.

    Args:
        db (Session): The database session.
        start (datetime): The start time of the usage period.
        end (datetime): The end time of the usage period.

    Returns:
        List[NodeUsageResponse]: A list of NodeUsageResponse objects containing usage data.
    """
    usages = {0: NodeUsageResponse(  # Main Core
        node_id=None,
        node_name="Master",
        uplink=0,
        downlink=0
    )}

    for node in db.query(Node).all():
        usages[node.id] = NodeUsageResponse(
            node_id=node.id,
            node_name=node.name,
            uplink=0,
            downlink=0
        )

    cond = and_(NodeUsage.created_at >= start, NodeUsage.created_at <= end)

    for v in db.query(NodeUsage).filter(cond):
        try:
            usages[v.node_id or 0].uplink += v.uplink
            usages[v.node_id or 0].downlink += v.downlink
        except KeyError:
            pass

    return list(usages.values())


def create_node(db: Session, node: NodeCreate) -> Node:
    """
    Creates a new node in the database.

    Args:
        db (Session): The database session.
        node (NodeCreate): The node creation model containing node details.

    Returns:
        Node: The newly created Node object.
    """
    dbnode = Node(name=node.name,
                  address=node.address,
                  port=node.port,
                  api_port=node.api_port)

    db.add(dbnode)
    db.commit()
    db.refresh(dbnode)
    return dbnode


def remove_node(db: Session, dbnode: Node) -> Node:
    """
    Removes a node from the database.

    Args:
        db (Session): The database session.
        dbnode (Node): The Node object to be removed.

    Returns:
        Node: The removed Node object.
    """
    db.delete(dbnode)
    db.commit()
    return dbnode


def update_node(db: Session, dbnode: Node, modify: NodeModify) -> Node:
    """
    Updates an existing node with new information.

    Args:
        db (Session): The database session.
        dbnode (Node): The Node object to be updated.
        modify (NodeModify): The modification model containing updated node details.

    Returns:
        Node: The updated Node object.
    """
    if modify.name is not None:
        dbnode.name = modify.name

    if modify.address is not None:
        dbnode.address = modify.address

    if modify.port is not None:
        dbnode.port = modify.port

    if modify.api_port is not None:
        dbnode.api_port = modify.api_port

    if modify.status is NodeStatus.disabled:
        dbnode.status = modify.status
        dbnode.xray_version = None
        dbnode.message = None
    else:
        dbnode.status = NodeStatus.connecting

    if modify.usage_coefficient:
        dbnode.usage_coefficient = modify.usage_coefficient

    db.commit()
    db.refresh(dbnode)
    return dbnode


def update_node_status(db: Session, dbnode: Node, status: NodeStatus, message: str = None, version: str = None) -> Node:
    """
    Updates the status of a node.

    Args:
        db (Session): The database session.
        dbnode (Node): The Node object to be updated.
        status (NodeStatus): The new status of the node.
        message (str, optional): A message associated with the status update.
        version (str, optional): The version of the node software.

    Returns:
        Node: The updated Node object.
    """
    dbnode.status = status
    dbnode.message = message
    dbnode.xray_version = version
    dbnode.last_status_change = datetime.utcnow()
    db.commit()
    db.refresh(dbnode)
    return dbnode


def create_notification_reminder(
        db: Session, reminder_type: ReminderType, expires_at: datetime, user_id: int, threshold: Optional[int] = None) -> NotificationReminder:
    """
    Creates a new notification reminder.

    Args:
        db (Session): The database session.
        reminder_type (ReminderType): The type of reminder.
        expires_at (datetime): The expiration time of the reminder.
        user_id (int): The ID of the user associated with the reminder.
        threshold (Optional[int]): The threshold value to check for (e.g., days left or usage percent).

    Returns:
        NotificationReminder: The newly created NotificationReminder object.
    """
    reminder = NotificationReminder(type=reminder_type, expires_at=expires_at, user_id=user_id)
    if threshold is not None:
        reminder.threshold = threshold
    db.add(reminder)
    db.commit()
    db.refresh(reminder)
    return reminder


def get_notification_reminder(
        db: Session, user_id: int, reminder_type: ReminderType, threshold: Optional[int] = None
) -> Union[NotificationReminder, None]:
    """
    Retrieves a notification reminder for a user.

    Args:
        db (Session): The database session.
        user_id (int): The ID of the user.
        reminder_type (ReminderType): The type of reminder to retrieve.
        threshold (Optional[int]): The threshold value to check for (e.g., days left or usage percent).

    Returns:
        Union[NotificationReminder, None]: The NotificationReminder object if found and not expired, None otherwise.
    """
    query = db.query(NotificationReminder).filter(
        NotificationReminder.user_id == user_id,
        NotificationReminder.type == reminder_type
    )

    # If a threshold is provided, filter for reminders with this threshold
    if threshold is not None:
        query = query.filter(NotificationReminder.threshold == threshold)

    reminder = query.first()

    if reminder is None:
        return None

    # Check if the reminder has expired
    if reminder.expires_at and reminder.expires_at < datetime.utcnow():
        db.delete(reminder)
        db.commit()
        return None

    return reminder


def delete_notification_reminder_by_type(
        db: Session, user_id: int, reminder_type: ReminderType, threshold: Optional[int] = None
) -> None:
    """
    Deletes a notification reminder for a user based on the reminder type and optional threshold.

    Args:
        db (Session): The database session.
        user_id (int): The ID of the user.
        reminder_type (ReminderType): The type of reminder to delete.
        threshold (Optional[int]): The threshold to delete (e.g., days left or usage percent). If not provided, deletes all reminders of that type.
    """
    stmt = delete(NotificationReminder).where(
        NotificationReminder.user_id == user_id,
        NotificationReminder.type == reminder_type
    )

    # If a threshold is provided, include it in the filter
    if threshold is not None:
        stmt = stmt.where(NotificationReminder.threshold == threshold)

    db.execute(stmt)
    db.commit()


def delete_notification_reminder(db: Session, dbreminder: NotificationReminder) -> None:
    """
    Deletes a specific notification reminder.

    Args:
        db (Session): The database session.
        dbreminder (NotificationReminder): The NotificationReminder object to delete.
    """
    db.delete(dbreminder)
    db.commit()
    return


def count_online_users(db: Session, hours: int = 24):
    twenty_four_hours_ago = datetime.utcnow() - timedelta(hours=hours)
    query = db.query(func.count(User.id)).filter(User.online_at.isnot(
        None), User.online_at >= twenty_four_hours_ago)
    return query.scalar()


def get_user_sessions(
    db: Session,
    user_id: Optional[int] = None,
    admin_id: Optional[int] = None,
    is_online: Optional[bool] = None,
    start: Optional[datetime] = None,
    end: Optional[datetime] = None,
    search: Optional[str] = None,
    include_noise: bool = False,
    offset: Optional[int] = None,
    limit: Optional[int] = None,
) -> Tuple[List[UserSession], int, dict, Dict[int, str]]:
    """Retrieve user online/offline session logs with optional filters and aggregate summary."""
    from app.utils.session_utils import is_loopback_ip, is_noise_session_clause

    start = _to_naive_utc(start)
    end = _to_naive_utc(end)

    query = db.query(UserSession)
    if admin_id is not None:
        query = query.join(User, User.id == UserSession.user_id).filter(User.admin_id == admin_id)
    if user_id is not None:
        query = query.filter(UserSession.user_id == user_id)
    if is_online is not None:
        query = query.filter(UserSession.is_online.is_(is_online))
    if start is not None:
        query = query.filter(UserSession.connected_at >= start)
    if end is not None:
        query = query.filter(UserSession.connected_at <= end)
    if not include_noise:
        query = query.filter(not_(is_noise_session_clause(UserSession)))
    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(
            or_(
                UserSession.username.ilike(term),
                UserSession.destination.ilike(term),
                UserSession.destinations.ilike(term),
                UserSession.inbound_tag.ilike(term),
                UserSession.ip_address.ilike(term),
                UserSession.protocol.ilike(term),
            )
        )

    total = query.count()

    # Compute aggregate KPI summary across the full filtered set.
    agg = (
        query.with_entities(
            func.sum(case((UserSession.is_online.is_(True), 1), else_=0)).label("online_count"),
            func.coalesce(func.sum(UserSession.used_traffic), 0).label("total_traffic"),
            func.coalesce(func.sum(UserSession.duration_seconds), 0).label("total_duration"),
        )
        .one()
    )
    distinct_ips = (
        query.with_entities(UserSession.ip_address)
        .filter(UserSession.ip_address.isnot(None))
        .distinct()
        .all()
    )
    has_real_ip = any(ip and not is_loopback_ip(ip) for (ip,) in distinct_ips)

    summary = {
        "online_count": int(agg.online_count or 0),
        "total_sessions": int(total),
        "total_traffic": int(agg.total_traffic or 0),
        "total_duration_seconds": int(agg.total_duration or 0),
        "has_real_ip": has_real_ip,
    }

    page_query = query.order_by(UserSession.is_online.desc(), UserSession.connected_at.desc())
    if offset is not None:
        page_query = page_query.offset(offset)
    if limit is not None:
        page_query = page_query.limit(limit)

    sessions = page_query.all()

    node_ids = {s.node_id for s in sessions if s.node_id is not None}
    node_names: Dict[int, str] = {}
    if node_ids:
        node_names = dict(
            db.query(Node.id, Node.name).filter(Node.id.in_(node_ids)).all()
        )

    return sessions, total, summary, node_names


def delete_user_sessions(
    db: Session,
    user_id: Optional[int] = None,
    admin_id: Optional[int] = None,
    noise_only: bool = False,
    older_than_days: Optional[int] = None,
    offline_only: bool = True,
) -> int:
    """Delete user session records matching the given cleanup criteria."""
    from app.utils.session_utils import is_noise_session_clause

    query = db.query(UserSession.id)
    if admin_id is not None:
        query = query.join(User, User.id == UserSession.user_id).filter(User.admin_id == admin_id)
    if user_id is not None:
        query = query.filter(UserSession.user_id == user_id)
    if offline_only:
        query = query.filter(UserSession.is_online.is_(False))
    if noise_only:
        query = query.filter(is_noise_session_clause(UserSession))
    if older_than_days is not None:
        cutoff = datetime.utcnow() - timedelta(days=older_than_days)
        query = query.filter(UserSession.connected_at < cutoff)

    ids = [row[0] for row in query.all()]
    if not ids:
        return 0

    deleted = (
        db.query(UserSession)
        .filter(UserSession.id.in_(ids))
        .delete(synchronize_session=False)
    )
    db.commit()
    return int(deleted)


def _to_naive_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is not None:
        from datetime import timezone
        return dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


def _extract_destination_host(destination: Optional[str]) -> Optional[str]:
    if not destination:
        return None
    value = destination.strip()
    if not value or value == "-":
        return None
    if value.startswith("["):
        closing = value.find("]")
        if closing != -1:
            return value[1:closing]
    if value.count(":") == 1:
        return value.split(":", 1)[0]
    return value


def get_user_current_activity_status(
    db: Session,
    user_id: int,
    tz_offset_minutes: int = 210,
    min_sleep_minutes: int = 180,
) -> Optional[dict]:
    """Compute a user's live status: online, sleeping (>= min_sleep_minutes offline), or offline."""
    offset = timedelta(minutes=tz_offset_minutes)
    min_sleep_seconds = max(0, int(min_sleep_minutes * 60))
    now_utc = datetime.utcnow()

    from app.utils.session_utils import is_noise_session_clause

    latest_session = (
        db.query(UserSession)
        .filter(
            UserSession.user_id == user_id,
            not_(is_noise_session_clause(UserSession)),
        )
        .order_by(UserSession.last_seen_at.desc(), UserSession.connected_at.desc())
        .first()
    )
    if latest_session is None:
        return None

    # Fetch recent sessions to accurately find the start of the current online block
    # or the exact end of the latest online block.
    recent_cutoff = (latest_session.last_seen_at or latest_session.connected_at) - timedelta(days=2)
    recent_sessions = (
        db.query(UserSession)
        .filter(
            UserSession.user_id == user_id,
            not_(is_noise_session_clause(UserSession)),
            or_(
                UserSession.is_online.is_(True),
                UserSession.connected_at >= recent_cutoff,
                UserSession.disconnected_at >= recent_cutoff,
            ),
        )
        .order_by(UserSession.connected_at.asc())
        .all()
    )
    if not recent_sessions:
        return None

    is_online_now = any(s.is_online for s in recent_sessions)
    merged: List[List[datetime]] = []
    for s in recent_sessions:
        if s.disconnected_at is not None:
            s_end = s.disconnected_at
        elif s.is_online:
            s_end = max(now_utc, s.last_seen_at or s.connected_at)
        else:
            s_end = s.last_seen_at or s.connected_at
        s_end = max(s.connected_at, s_end)
        if not merged or s.connected_at > merged[-1][1] + timedelta(seconds=60):
            merged.append([s.connected_at, s_end])
        elif s_end > merged[-1][1]:
            merged[-1][1] = s_end

    last_start, last_end = merged[-1]
    if is_online_now:
        return {
            "status": "online",
            "since": last_start + offset,
            "duration_seconds": max(0, int((now_utc - last_start).total_seconds())),
        }

    offline_seconds = max(0, int((now_utc - last_end).total_seconds()))
    if offline_seconds >= min_sleep_seconds:
        return {
            "status": "sleeping",
            "since": last_end + offset,
            "duration_seconds": offline_seconds,
        }

    return {
        "status": "offline",
        "since": last_end + offset,
        "duration_seconds": offline_seconds,
    }


def get_user_daily_activity(
    db: Session,
    user_id: Optional[int] = None,
    admin_id: Optional[int] = None,
    start: Optional[datetime] = None,
    end: Optional[datetime] = None,
    tz_offset_minutes: int = 210,
    min_sleep_minutes: int = 180,
) -> List[dict]:
    """Aggregate daily activity and detect sleep intervals from real offline gaps.

    A sleep interval is an offline gap between two online intervals that is at
    least ``min_sleep_minutes`` long. Completed sleep intervals are attributed
    to the local date on which the user wakes up (the end of the gap), so an
    overnight sleep such as 22:00 -> 08:00 is never split at midnight. If the
    user is currently offline for at least ``min_sleep_minutes``, an ongoing
    sleep interval is attributed to today's local date without setting a
    wake-up time.
    """
    from app.utils.session_utils import (
        is_noise_session_obj,
        normalize_client_ip,
        parse_destinations_json,
    )
    from app.utils.session_utils import is_noise_session_clause

    start = _to_naive_utc(start)
    end = _to_naive_utc(end)
    offset = timedelta(minutes=tz_offset_minutes)
    min_sleep_seconds = max(0, int(min_sleep_minutes * 60))
    now_utc = datetime.utcnow()
    now_local = now_utc + offset
    today_key = now_local.date().isoformat()

    query = db.query(UserSession).filter(not_(is_noise_session_clause(UserSession)))
    if admin_id is not None:
        query = query.join(User, User.id == UserSession.user_id).filter(User.admin_id == admin_id)
    if user_id is not None:
        query = query.filter(UserSession.user_id == user_id)
    if start is not None:
        guard_start = start - timedelta(days=2)
        query = query.filter(
            or_(
                UserSession.connected_at >= guard_start,
                UserSession.disconnected_at.is_(None),
                UserSession.disconnected_at >= guard_start,
            )
        )
    if end is not None:
        query = query.filter(UserSession.connected_at <= end + timedelta(days=1))

    sessions = [
        s for s in query.order_by(UserSession.connected_at.asc()).all()
        if not is_noise_session_obj(s)
    ]
    sessions_by_user: Dict[int, List[UserSession]] = {}
    for session in sessions:
        sessions_by_user.setdefault(session.user_id, []).append(session)

    range_start_local = start + offset if start is not None else None
    range_end_local = end + offset if end is not None else None
    min_date = range_start_local.date().isoformat() if range_start_local is not None else None
    max_date = range_end_local.date().isoformat() if range_end_local is not None else None

    def get_session_end(session: UserSession) -> datetime:
        if session.disconnected_at is not None:
            session_end = session.disconnected_at
        elif session.is_online:
            session_end = max(now_utc, session.last_seen_at or session.connected_at)
        else:
            session_end = session.last_seen_at or session.connected_at
        return max(session.connected_at, session_end)

    results: List[dict] = []
    for current_user_id, user_sessions in sessions_by_user.items():
        username = user_sessions[-1].username
        user_is_online_now = any(s.is_online for s in user_sessions)

        # A user can have several concurrent sessions. Merge overlapping ones
        # so only real offline gaps are treated as sleep periods.
        merged_intervals: List[List[datetime]] = []
        merged_ongoing_flags: List[bool] = []
        for session in user_sessions:
            interval_start = session.connected_at
            interval_end = get_session_end(session)
            if not merged_intervals or interval_start > merged_intervals[-1][1] + timedelta(seconds=60):
                merged_intervals.append([interval_start, interval_end])
                merged_ongoing_flags.append(bool(session.is_online))
            else:
                if interval_end > merged_intervals[-1][1]:
                    merged_intervals[-1][1] = interval_end
                if session.is_online:
                    merged_ongoing_flags[-1] = True

        buckets: Dict[str, dict] = {}

        def get_bucket(day_key: str) -> dict:
            bucket = buckets.get(day_key)
            if bucket is None:
                bucket = {
                    "user_id": current_user_id,
                    "username": username,
                    "date": day_key,
                    "first_online_at": None,
                    "last_offline_at": None,
                    "total_duration_seconds": 0,
                    "session_count": 0,
                    "active_interval_count": 0,
                    "total_traffic": 0,
                    "unique_ips": set(),
                    "ip_stats": {},
                    "dest_stats": {},
                    "sleep_intervals": [],
                    "active_intervals": [],
                    "is_online_now": False,
                    "is_sleeping_now": False,
                }
                buckets[day_key] = bucket
            return bucket

        def in_date_range(day_key: str) -> bool:
            if min_date is not None and day_key < min_date:
                return False
            if max_date is not None and day_key > max_date:
                return False
            return True

        # Active duration & visual active intervals, split at local day boundaries
        # when an online block crosses midnight.
        for (interval_start, interval_end), is_interval_ongoing in zip(
            merged_intervals, merged_ongoing_flags
        ):
            current = interval_start + offset
            local_end = interval_end + offset
            if local_end <= current:
                day_key = current.date().isoformat()
                if in_date_range(day_key):
                    bucket = get_bucket(day_key)
                    if bucket["first_online_at"] is None or current < bucket["first_online_at"]:
                        bucket["first_online_at"] = current
                    if bucket["last_offline_at"] is None or current > bucket["last_offline_at"]:
                        bucket["last_offline_at"] = current
                    if is_interval_ongoing and day_key == today_key:
                        bucket["is_online_now"] = True
                continue

            while current < local_end:
                day_start = datetime(current.year, current.month, current.day)
                next_day = day_start + timedelta(days=1)
                segment_end = min(local_end, next_day)
                day_key = day_start.date().isoformat()
                seg_seconds = max(0, int((segment_end - current).total_seconds()))
                if in_date_range(day_key) and seg_seconds > 0:
                    bucket = get_bucket(day_key)
                    segment_is_ongoing = bool(
                        is_interval_ongoing and segment_end == local_end and day_key == today_key
                    )
                    bucket["total_duration_seconds"] += seg_seconds
                    bucket["active_intervals"].append(
                        {
                            "started_at": current,
                            "ended_at": segment_end,
                            "duration_seconds": seg_seconds,
                            "is_ongoing": segment_is_ongoing,
                        }
                    )
                    if bucket["first_online_at"] is None or current < bucket["first_online_at"]:
                        bucket["first_online_at"] = current
                    if bucket["last_offline_at"] is None or segment_end > bucket["last_offline_at"]:
                        bucket["last_offline_at"] = segment_end
                    if segment_is_ongoing:
                        bucket["is_online_now"] = True
                current = segment_end

        # Session count, traffic, non-loopback IPs and top destinations belong to
        # the local date on which the session started.
        for session in user_sessions:
            local_start = session.connected_at + offset
            day_key = local_start.date().isoformat()
            if not in_date_range(day_key):
                continue
            bucket = get_bucket(day_key)
            traffic = session.used_traffic or 0
            bucket["session_count"] += 1
            bucket["total_traffic"] += traffic

            clean_ip = normalize_client_ip(session.ip_address)
            if clean_ip:
                bucket["unique_ips"].add(clean_ip)
                ip_entry = bucket["ip_stats"].setdefault(
                    clean_ip,
                    {"ip_address": clean_ip, "sessions": 0, "traffic": 0},
                )
                ip_entry["sessions"] += 1
                ip_entry["traffic"] += traffic

            dest_entries = parse_destinations_json(
                getattr(session, "destinations", None), session.destination
            )
            if dest_entries:
                share = traffic // len(dest_entries) if traffic else 0
                for idx_dest, entry in enumerate(dest_entries):
                    host = entry.get("host")
                    if not host:
                        continue
                    dest_entry = bucket["dest_stats"].setdefault(
                        host,
                        {"host": host, "sessions": 0, "traffic": 0},
                    )
                    dest_entry["sessions"] += max(1, int(entry.get("count") or 1))
                    dest_entry["traffic"] += share if idx_dest > 0 else (traffic - share * (len(dest_entries) - 1))
            else:
                host = _extract_destination_host(session.destination)
                if host:
                    dest_entry = bucket["dest_stats"].setdefault(
                        host,
                        {"host": host, "sessions": 0, "traffic": 0},
                    )
                    dest_entry["sessions"] += 1
                    dest_entry["traffic"] += traffic

            day_start = datetime(local_start.year, local_start.month, local_start.day)
            next_day = day_start + timedelta(days=1)
            clamped_end = min(get_session_end(session) + offset, next_day)
            if bucket["first_online_at"] is None or local_start < bucket["first_online_at"]:
                bucket["first_online_at"] = local_start
            if bucket["last_offline_at"] is None or clamped_end > bucket["last_offline_at"]:
                bucket["last_offline_at"] = clamped_end

        # Completed offline gaps between merged online intervals become sleep
        # intervals when they are long enough. Attribute each sleep to the date
        # the user wakes up so overnight sleeps stay as one continuous interval.
        for index in range(len(merged_intervals) - 1):
            gap_start = merged_intervals[index][1]
            gap_end = merged_intervals[index + 1][0]
            if gap_end <= gap_start:
                continue
            gap_seconds = int((gap_end - gap_start).total_seconds())
            if gap_seconds < min_sleep_seconds:
                continue
            sleep_start_local = gap_start + offset
            sleep_end_local = gap_end + offset
            wake_day = sleep_end_local.date().isoformat()
            if not in_date_range(wake_day):
                continue
            bucket = get_bucket(wake_day)
            bucket["sleep_intervals"].append(
                {
                    "sleep_started_at": sleep_start_local,
                    "sleep_ended_at": sleep_end_local,
                    "duration_seconds": gap_seconds,
                    "is_ongoing": False,
                }
            )

        # Ongoing sleep: if the user is currently offline for at least
        # min_sleep_seconds, surface an ongoing sleep interval on today's row.
        if merged_intervals and not user_is_online_now:
            last_end_utc = merged_intervals[-1][1]
            ongoing_gap_seconds = int((now_utc - last_end_utc).total_seconds())
            if ongoing_gap_seconds >= min_sleep_seconds and in_date_range(today_key):
                bucket = get_bucket(today_key)
                bucket["sleep_intervals"].append(
                    {
                        "sleep_started_at": last_end_utc + offset,
                        "sleep_ended_at": now_local,
                        "duration_seconds": ongoing_gap_seconds,
                        "is_ongoing": True,
                    }
                )
                bucket["is_sleeping_now"] = True

        for bucket in buckets.values():
            sleep_intervals = sorted(
                bucket["sleep_intervals"], key=lambda item: item["sleep_started_at"]
            )
            bucket["sleep_intervals"] = sleep_intervals
            active_intervals = sorted(
                bucket["active_intervals"], key=lambda item: item["started_at"]
            )
            bucket["active_intervals"] = active_intervals
            bucket["active_interval_count"] = len(active_intervals)

            completed_sleeps = [item for item in sleep_intervals if not item["is_ongoing"]]
            if completed_sleeps:
                primary = max(completed_sleeps, key=lambda item: item["duration_seconds"])
                bucket["sleep_started_at"] = primary["sleep_started_at"]
                bucket["sleep_ended_at"] = primary["sleep_ended_at"]
                bucket["wake_up_at"] = primary["sleep_ended_at"]
            else:
                bucket["sleep_started_at"] = (
                    sleep_intervals[0]["sleep_started_at"] if sleep_intervals else None
                )
                bucket["sleep_ended_at"] = None
                bucket["wake_up_at"] = None

            bucket["sleep_duration_seconds"] = sum(
                item["duration_seconds"] for item in sleep_intervals
            )
            bucket["unique_ips"] = sorted(bucket["unique_ips"])
            bucket["ip_breakdown"] = sorted(
                bucket.pop("ip_stats").values(),
                key=lambda item: (-item["traffic"], -item["sessions"], item["ip_address"]),
            )
            bucket["top_destinations"] = sorted(
                bucket.pop("dest_stats").values(),
                key=lambda item: (-item["traffic"], -item["sessions"], item["host"]),
            )[:8]
            results.append(bucket)

    results.sort(key=lambda item: (item["date"], item["username"]), reverse=True)
    return results


BYTES_PER_GB = 1073741824
DAYS_PER_RENEWAL_MONTH = 30


def get_renewal_plans(db: Session) -> List[RenewalPlan]:
    return (
        db.query(RenewalPlan)
        .order_by(RenewalPlan.data_limit_gb.asc(), RenewalPlan.id.asc())
        .all()
    )


def get_renewal_plan(db: Session, plan_id: int) -> Optional[RenewalPlan]:
    return db.query(RenewalPlan).filter(RenewalPlan.id == plan_id).first()


def create_renewal_plan(db: Session, plan: RenewalPlanCreate) -> RenewalPlan:
    now = datetime.utcnow()
    db_plan = RenewalPlan(
        name=plan.name.strip(),
        data_limit_gb=float(plan.data_limit_gb),
        monthly_price=int(plan.monthly_price),
        created_at=now,
        updated_at=now,
    )
    db.add(db_plan)
    db.commit()
    db.refresh(db_plan)
    return db_plan


def update_renewal_plan(
    db: Session, db_plan: RenewalPlan, modify: RenewalPlanUpdate
) -> RenewalPlan:
    if modify.name is not None:
        db_plan.name = modify.name.strip()
    if modify.data_limit_gb is not None:
        db_plan.data_limit_gb = float(modify.data_limit_gb)
    if modify.monthly_price is not None:
        db_plan.monthly_price = int(modify.monthly_price)
    db_plan.updated_at = datetime.utcnow()
    db.add(db_plan)
    db.commit()
    db.refresh(db_plan)
    return db_plan


def delete_renewal_plan(db: Session, db_plan: RenewalPlan) -> None:
    db.delete(db_plan)
    db.commit()


def _match_renewal_plan_for_data_limit(
    db: Session, data_limit: Optional[int]
) -> Optional[RenewalPlan]:
    plans = get_renewal_plans(db)
    if not data_limit:
        for plan in plans:
            if abs(plan.data_limit_gb) < 0.001:
                return plan
        return None
    gb = data_limit / BYTES_PER_GB
    best_match = None
    best_diff = 0.05
    for plan in plans:
        if plan.data_limit_gb <= 0:
            continue
        diff = abs(plan.data_limit_gb - gb)
        if diff <= best_diff:
            best_diff = diff
            best_match = plan
    return best_match


def renew_user(
    db: Session,
    dbuser: User,
    admin: Admin,
    months: int,
    plan_id: Optional[int] = None,
    amount: Optional[int] = None,
    note: Optional[str] = None,
) -> Tuple[User, RenewalLog]:
    selected_plan: Optional[RenewalPlan] = None
    if plan_id is not None:
        selected_plan = get_renewal_plan(db, plan_id)
        if selected_plan is None:
            raise LookupError("Renewal plan not found")
        if selected_plan.data_limit_gb == 0:
            dbuser.data_limit = None
        else:
            dbuser.data_limit = int(round(selected_plan.data_limit_gb * BYTES_PER_GB))
    else:
        selected_plan = _match_renewal_plan_for_data_limit(db, dbuser.data_limit)

    if amount is None:
        if selected_plan is None:
            raise ValueError("Please select a plan or provide a renewal amount")
        final_amount = int(selected_plan.monthly_price) * int(months)
    else:
        final_amount = int(amount)

    now = datetime.now(timezone.utc)
    now_ts = int(now.timestamp())
    old_expire = dbuser.expire

    if (
        dbuser.status != UserStatus.on_hold
        and old_expire is not None
        and old_expire > now_ts
    ):
        base_ts = old_expire
    else:
        base_ts = now_ts

    new_expire = base_ts + int(months) * DAYS_PER_RENEWAL_MONTH * 86400

    used_traffic_reset = int(dbuser.used_traffic or 0)
    usage_log = UserUsageResetLogs(
        user=dbuser,
        used_traffic_at_reset=used_traffic_reset,
    )
    db.add(usage_log)

    dbuser.used_traffic = 0
    dbuser.node_usages.clear()
    if dbuser.next_plan:
        db.delete(dbuser.next_plan)
        dbuser.next_plan = None

    if dbuser.status == UserStatus.on_hold:
        dbuser.on_hold_expire_duration = None
        dbuser.on_hold_timeout = None

    now_naive = datetime.utcnow()
    if dbuser.status != UserStatus.active:
        dbuser.last_status_change = now_naive
    dbuser.status = UserStatus.active
    dbuser.expire = new_expire
    dbuser.edit_at = now_naive
    db.add(dbuser)

    log_entry = RenewalLog(
        user_id=dbuser.id,
        username=dbuser.username,
        admin_id=admin.id if admin else None,
        admin_username=admin.username if admin else None,
        plan_id=selected_plan.id if selected_plan else None,
        plan_name=selected_plan.name if selected_plan else None,
        data_limit=dbuser.data_limit,
        months=int(months),
        amount=final_amount,
        old_expire=old_expire,
        new_expire=new_expire,
        used_traffic_reset=used_traffic_reset,
        note=note.strip() if note else None,
        created_at=now_naive,
    )
    db.add(log_entry)

    db.commit()
    db.refresh(dbuser)
    db.refresh(log_entry)
    return dbuser, log_entry


def get_renewal_logs(
    db: Session,
    admin: Optional[Admin] = None,
    username: Optional[str] = None,
    offset: int = 0,
    limit: int = 50,
) -> Tuple[List[RenewalLog], int, int]:
    query = db.query(RenewalLog)
    if admin is not None and not admin.is_sudo:
        query = query.outerjoin(User, RenewalLog.user_id == User.id).filter(
            or_(RenewalLog.admin_id == admin.id, User.admin_id == admin.id)
        )
    if username:
        query = query.filter(RenewalLog.username.ilike(f"%{username.strip()}%"))

    total = query.count()
    total_amount = query.with_entities(coalesce(func.sum(RenewalLog.amount), 0)).scalar() or 0
    logs = (
        query.order_by(RenewalLog.created_at.desc(), RenewalLog.id.desc())
        .offset(max(0, offset))
        .limit(min(max(1, limit), 500))
        .all()
    )
    return logs, int(total), int(total_amount)
