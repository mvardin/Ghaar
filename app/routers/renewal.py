from typing import List, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from sqlalchemy.exc import IntegrityError

from app import logger, xray
from app.db import Session, crud, get_db
from app.dependencies import get_validated_user
from app.models.admin import Admin
from app.models.renewal import (
    RenewalLogsResponse,
    RenewalPlanCreate,
    RenewalPlanResponse,
    RenewalPlanUpdate,
    RenewUserRequest,
    RenewUserResponse,
)
from app.utils import responses

router = APIRouter(tags=["Renewal"], prefix="/api", responses={401: responses._401})


@router.get("/renewal/plans", response_model=List[RenewalPlanResponse])
def list_renewal_plans(
    db: Session = Depends(get_db),
    admin: Admin = Depends(Admin.get_current),
):
    """List configured renewal plans ordered by data limit."""
    return crud.get_renewal_plans(db)


@router.post(
    "/renewal/plans",
    response_model=RenewalPlanResponse,
    responses={403: responses._403, 409: responses._409},
)
def add_renewal_plan(
    payload: RenewalPlanCreate,
    db: Session = Depends(get_db),
    admin: Admin = Depends(Admin.check_sudo_admin),
):
    """Create a renewal plan (sudo admin only)."""
    try:
        return crud.create_renewal_plan(db, payload)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="A plan with this data limit already exists",
        )


@router.put(
    "/renewal/plans/{plan_id}",
    response_model=RenewalPlanResponse,
    responses={403: responses._403, 404: responses._404, 409: responses._409},
)
def modify_renewal_plan(
    plan_id: int,
    payload: RenewalPlanUpdate,
    db: Session = Depends(get_db),
    admin: Admin = Depends(Admin.check_sudo_admin),
):
    """Update a renewal plan (sudo admin only)."""
    db_plan = crud.get_renewal_plan(db, plan_id)
    if not db_plan:
        raise HTTPException(status_code=404, detail="Renewal plan not found")
    try:
        return crud.update_renewal_plan(db, db_plan, payload)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="A plan with this data limit already exists",
        )


@router.delete(
    "/renewal/plans/{plan_id}",
    responses={403: responses._403, 404: responses._404},
)
def remove_renewal_plan(
    plan_id: int,
    db: Session = Depends(get_db),
    admin: Admin = Depends(Admin.check_sudo_admin),
):
    """Delete a renewal plan (sudo admin only)."""
    db_plan = crud.get_renewal_plan(db, plan_id)
    if not db_plan:
        raise HTTPException(status_code=404, detail="Renewal plan not found")
    crud.delete_renewal_plan(db, db_plan)
    return {"detail": "Renewal plan successfully deleted"}


@router.post(
    "/user/{username}/renew",
    response_model=RenewUserResponse,
    responses={400: responses._400, 403: responses._403, 404: responses._404},
)
def renew_user_subscription(
    payload: RenewUserRequest,
    bg: BackgroundTasks,
    db: Session = Depends(get_db),
    dbuser=Depends(get_validated_user),
    admin: Admin = Depends(Admin.get_current),
):
    """Renew a user subscription, reset data usage, activate user, and log the renewal."""
    db_admin = crud.get_admin(db, admin.username)
    try:
        dbuser, log_entry = crud.renew_user(
            db=db,
            dbuser=dbuser,
            admin=db_admin,
            months=payload.months,
            plan_id=payload.plan_id,
            amount=payload.amount,
            note=payload.note,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    bg.add_task(xray.operations.add_user, dbuser=dbuser)
    logger.info(
        f'User "{dbuser.username}" renewed for {payload.months} month(s), '
        f"amount={log_entry.amount}, by={admin.username}"
    )
    return RenewUserResponse(user=dbuser, log=log_entry)


@router.get("/renewal/logs", response_model=RenewalLogsResponse)
def list_renewal_logs(
    username: Optional[str] = Query(default=None),
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=500),
    db: Session = Depends(get_db),
    admin: Admin = Depends(Admin.get_current),
):
    """List renewal logs and total revenue."""
    db_admin = crud.get_admin(db, admin.username)
    logs, total, total_amount = crud.get_renewal_logs(
        db=db,
        admin=db_admin,
        username=username,
        offset=offset,
        limit=limit,
    )
    return RenewalLogsResponse(logs=logs, total=total, total_amount=total_amount)
