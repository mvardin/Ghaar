from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, ConfigDict, Field

from app.models.user import UserResponse


class RenewalPlanBase(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    data_limit_gb: float = Field(ge=0, description="Monthly data limit in GiB (0 for unlimited)")
    monthly_price: int = Field(ge=0, description="Monthly price in Toman")


class RenewalPlanCreate(RenewalPlanBase):
    pass


class RenewalPlanUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=64)
    data_limit_gb: Optional[float] = Field(default=None, ge=0)
    monthly_price: Optional[int] = Field(default=None, ge=0)


class RenewalPlanResponse(RenewalPlanBase):
    id: int
    created_at: datetime
    updated_at: datetime
    model_config = ConfigDict(from_attributes=True)


class RenewUserRequest(BaseModel):
    months: int = Field(ge=1, le=120)
    plan_id: Optional[int] = Field(default=None)
    amount: Optional[int] = Field(default=None, ge=0)
    note: Optional[str] = Field(default=None, max_length=255)


class RenewalLogResponse(BaseModel):
    id: int
    user_id: Optional[int] = None
    username: str
    admin_id: Optional[int] = None
    admin_username: Optional[str] = None
    plan_id: Optional[int] = None
    plan_name: Optional[str] = None
    data_limit: Optional[int] = None
    months: int
    amount: int
    old_expire: Optional[int] = None
    new_expire: Optional[int] = None
    used_traffic_reset: int = 0
    note: Optional[str] = None
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)


class RenewalLogsResponse(BaseModel):
    logs: List[RenewalLogResponse]
    total: int
    total_amount: int


class RenewUserResponse(BaseModel):
    user: UserResponse
    log: RenewalLogResponse
