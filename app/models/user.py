import re
import secrets
from datetime import datetime
from enum import Enum
from typing import Dict, List, Optional, Union

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app import xray
from app.models.admin import Admin
from app.models.proxy import ProxySettings, ProxyTypes
from app.subscription.share import generate_v2ray_links
from app.utils.jwt import create_subscription_token
from config import XRAY_SUBSCRIPTION_PATH, XRAY_SUBSCRIPTION_URL_PREFIX

USERNAME_REGEXP = re.compile(r"^(?=\w{3,32}\b)[a-zA-Z0-9-_@.]+(?:_[a-zA-Z0-9-_@.]+)*$")


class ReminderType(str, Enum):
    expiration_date = "expiration_date"
    data_usage = "data_usage"


class UserStatus(str, Enum):
    active = "active"
    disabled = "disabled"
    limited = "limited"
    expired = "expired"
    on_hold = "on_hold"


class UserStatusModify(str, Enum):
    active = "active"
    disabled = "disabled"
    on_hold = "on_hold"


class UserStatusCreate(str, Enum):
    active = "active"
    on_hold = "on_hold"


class UserDataLimitResetStrategy(str, Enum):
    no_reset = "no_reset"
    day = "day"
    week = "week"
    month = "month"
    year = "year"


class NextPlanModel(BaseModel):
    data_limit: Optional[int] = None
    expire: Optional[int] = None
    add_remaining_traffic: bool = False
    fire_on_either: bool = True
    model_config = ConfigDict(from_attributes=True)


class User(BaseModel):
    proxies: Dict[ProxyTypes, ProxySettings] = {}
    expire: Optional[int] = Field(None, nullable=True)
    data_limit: Optional[int] = Field(
        ge=0, default=None, description="data_limit can be 0 or greater"
    )
    data_limit_reset_strategy: UserDataLimitResetStrategy = (
        UserDataLimitResetStrategy.no_reset
    )
    inbounds: Dict[ProxyTypes, List[str]] = {}
    note: Optional[str] = Field(None, nullable=True)
    sub_updated_at: Optional[datetime] = Field(None, nullable=True)
    sub_last_user_agent: Optional[str] = Field(None, nullable=True)
    online_at: Optional[datetime] = Field(None, nullable=True)
    on_hold_expire_duration: Optional[int] = Field(None, nullable=True)
    on_hold_timeout: Optional[Union[datetime, None]] = Field(None, nullable=True)

    auto_delete_in_days: Optional[int] = Field(None, nullable=True)

    next_plan: Optional[NextPlanModel] = Field(None, nullable=True)

    @field_validator('data_limit', mode='before')
    def cast_to_int(cls, v):
        if v is None:  # Allow None values
            return v
        if isinstance(v, float):  # Allow float to int conversion
            return int(v)
        if isinstance(v, int):  # Allow integers directly
            return v
        raise ValueError("data_limit must be an integer or a float, not a string")  # Reject strings

    @field_validator("proxies", mode="before")
    def validate_proxies(cls, v, values, **kwargs):
        if not v:
            raise ValueError("Each user needs at least one proxy")
        return {
            proxy_type: ProxySettings.from_dict(
                proxy_type, v.get(proxy_type, {}))
            for proxy_type in v
        }

    @field_validator("username", check_fields=False)
    @classmethod
    def validate_username(cls, v):
        if not USERNAME_REGEXP.match(v):
            raise ValueError(
                "Username only can be 3 to 32 characters and contain a-z, 0-9, and underscores in between."
            )
        return v

    @field_validator("note", check_fields=False)
    @classmethod
    def validate_note(cls, v):
        if v and len(v) > 500:
            raise ValueError("User's note can be a maximum of 500 character")
        return v

    @field_validator("on_hold_expire_duration", "on_hold_timeout", mode="before")
    def validate_timeout(cls, v, values):
        # Check if expire is 0 or None and timeout is not 0 or None
        if (v in (0, None)):
            return None
        return v


class UserCreate(User):
    username: str
    status: UserStatusCreate = None
    model_config = ConfigDict(json_schema_extra={
        "example": {
            "username": "user1234",
            "proxies": {
                "vmess": {"id": "35e4e39c-7d5c-4f4b-8b71-558e4f37ff53"},
                "vless": {},
            },
            "inbounds": {
                "vmess": ["VMess TCP", "VMess Websocket"],
                "vless": ["VLESS TCP REALITY", "VLESS GRPC REALITY"],
            },
            "next_plan": {
                "data_limit": 0,
                "expire": 0,
                "add_remaining_traffic": False,
                "fire_on_either": True
            },
            "expire": 0,
            "data_limit": 0,
            "data_limit_reset_strategy": "no_reset",
            "status": "active",
            "note": "",
            "on_hold_timeout": "2023-11-03T20:30:00",
            "on_hold_expire_duration": 0,
        }
    })

    @property
    def excluded_inbounds(self):
        excluded = {}
        for proxy_type in self.proxies:
            excluded[proxy_type] = []
            for inbound in xray.config.inbounds_by_protocol.get(proxy_type, []):
                if not inbound["tag"] in self.inbounds.get(proxy_type, []):
                    excluded[proxy_type].append(inbound["tag"])

        return excluded

    @field_validator("inbounds", mode="before")
    def validate_inbounds(cls, inbounds, values, **kwargs):
        proxies = values.data.get("proxies", [])

        # delete inbounds that are for protocols not activated
        for proxy_type in inbounds.copy():
            if proxy_type not in proxies:
                del inbounds[proxy_type]

        # check by proxies to ensure that every protocol has inbounds set
        for proxy_type in proxies:
            tags = inbounds.get(proxy_type)

            if tags:
                for tag in tags:
                    if tag not in xray.config.inbounds_by_tag:
                        raise ValueError(f"Inbound {tag} doesn't exist")

            # elif isinstance(tags, list) and not tags:
            #     raise ValueError(f"{proxy_type} inbounds cannot be empty")

            else:
                inbounds[proxy_type] = [
                    i["tag"]
                    for i in xray.config.inbounds_by_protocol.get(proxy_type, [])
                ]

        return inbounds

    @field_validator("status", mode="before")
    def validate_status(cls, status, values):
        on_hold_expire = values.data.get("on_hold_expire_duration")
        expire = values.data.get("expire")
        if status == UserStatusCreate.on_hold:
            if (on_hold_expire == 0 or on_hold_expire is None):
                raise ValueError("User cannot be on hold without a valid on_hold_expire_duration.")
            if expire:
                raise ValueError("User cannot be on hold with specified expire.")
        return status


class UserModify(User):
    status: UserStatusModify = None
    data_limit_reset_strategy: UserDataLimitResetStrategy = None
    model_config = ConfigDict(json_schema_extra={
        "example": {
            "proxies": {
                "vmess": {"id": "35e4e39c-7d5c-4f4b-8b71-558e4f37ff53"},
                "vless": {},
            },
            "inbounds": {
                "vmess": ["VMess TCP", "VMess Websocket"],
                "vless": ["VLESS TCP REALITY", "VLESS GRPC REALITY"],
            },
            "next_plan": {
                "data_limit": 0,
                "expire": 0,
                "add_remaining_traffic": False,
                "fire_on_either": True
            },
            "expire": 0,
            "data_limit": 0,
            "data_limit_reset_strategy": "no_reset",
            "status": "active",
            "note": "",
            "on_hold_timeout": "2023-11-03T20:30:00",
            "on_hold_expire_duration": 0,
        }
    })

    @property
    def excluded_inbounds(self):
        excluded = {}
        for proxy_type in self.inbounds:
            excluded[proxy_type] = []
            for inbound in xray.config.inbounds_by_protocol.get(proxy_type, []):
                if not inbound["tag"] in self.inbounds.get(proxy_type, []):
                    excluded[proxy_type].append(inbound["tag"])

        return excluded

    @field_validator("inbounds", mode="before")
    def validate_inbounds(cls, inbounds, values, **kwargs):
        # check with inbounds, "proxies" is optional on modifying
        # so inbounds particularly can be modified
        if inbounds:
            for proxy_type, tags in inbounds.items():

                # if not tags:
                #     raise ValueError(f"{proxy_type} inbounds cannot be empty")

                for tag in tags:
                    if tag not in xray.config.inbounds_by_tag:
                        raise ValueError(f"Inbound {tag} doesn't exist")

        return inbounds

    @field_validator("proxies", mode="before")
    def validate_proxies(cls, v):
        return {
            proxy_type: ProxySettings.from_dict(
                proxy_type, v.get(proxy_type, {}))
            for proxy_type in v
        }

    @field_validator("status", mode="before")
    def validate_status(cls, status, values):
        on_hold_expire = values.data.get("on_hold_expire_duration")
        expire = values.data.get("expire")
        if status == UserStatusCreate.on_hold:
            if (on_hold_expire == 0 or on_hold_expire is None):
                raise ValueError("User cannot be on hold without a valid on_hold_expire_duration.")
            if expire:
                raise ValueError("User cannot be on hold with specified expire.")
        return status


class UserResponse(User):
    username: str
    status: UserStatus
    used_traffic: int
    lifetime_used_traffic: int = 0
    created_at: datetime
    links: List[str] = []
    subscription_url: str = ""
    proxies: dict
    excluded_inbounds: Dict[ProxyTypes, List[str]] = {}

    admin: Optional[Admin] = None
    model_config = ConfigDict(from_attributes=True)

    @model_validator(mode="after")
    def validate_links(self):
        if not self.links:
            self.links = generate_v2ray_links(
                self.proxies, self.inbounds, extra_data=self.model_dump(), reverse=False,
            )
        return self

    @model_validator(mode="after")
    def validate_subscription_url(self):
        if not self.subscription_url:
            salt = secrets.token_hex(8)
            url_prefix = (XRAY_SUBSCRIPTION_URL_PREFIX).replace('*', salt)
            token = create_subscription_token(self.username)
            self.subscription_url = f"{url_prefix}/{XRAY_SUBSCRIPTION_PATH}/{token}"
        return self

    @field_validator("proxies", mode="before")
    def validate_proxies(cls, v, values, **kwargs):
        if isinstance(v, list):
            v = {p.type: p.settings for p in v}
        return super().validate_proxies(v, values, **kwargs)

    @field_validator("used_traffic", "lifetime_used_traffic", mode='before')
    def cast_to_int(cls, v):
        if v is None:  # Allow None values
            return v
        if isinstance(v, float):  # Allow float to int conversion
            return int(v)
        if isinstance(v, int):  # Allow integers directly
            return v
        raise ValueError("must be an integer or a float, not a string")  # Reject strings


class SubscriptionUserResponse(UserResponse):
    admin: Admin | None = Field(default=None, exclude=True)
    excluded_inbounds: Dict[ProxyTypes, List[str]] | None = Field(None, exclude=True)
    note: str | None = Field(None, exclude=True)
    inbounds: Dict[ProxyTypes, List[str]] | None = Field(None, exclude=True)
    auto_delete_in_days: int | None = Field(None, exclude=True)
    model_config = ConfigDict(from_attributes=True)


class UsersResponse(BaseModel):
    users: List[UserResponse]
    total: int


class UserUsageResponse(BaseModel):
    node_id: Union[int, None] = None
    node_name: str
    used_traffic: int

    @field_validator("used_traffic",  mode='before')
    def cast_to_int(cls, v):
        if v is None:  # Allow None values
            return v
        if isinstance(v, float):  # Allow float to int conversion
            return int(v)
        if isinstance(v, int):  # Allow integers directly
            return v
        raise ValueError("must be an integer or a float, not a string")  # Reject strings


class UserUsagesResponse(BaseModel):
    username: str
    usages: List[UserUsageResponse]


class UsersUsagesResponse(BaseModel):
    usages: List[UserUsageResponse]


class SessionDestinationItem(BaseModel):
    host: str
    service: Optional[str] = None
    count: int = 1


class UserSessionResponse(BaseModel):
    id: int
    user_id: int
    username: str
    node_id: Optional[int] = None
    node_name: Optional[str] = None
    ip_address: Optional[str] = None
    is_local_ip: bool = False
    inbound_tag: Optional[str] = None
    outbound_tag: Optional[str] = None
    protocol: Optional[str] = None
    network: Optional[str] = None
    destination: Optional[str] = None
    service: Optional[str] = None
    destinations: List[SessionDestinationItem] = []
    connection_count: int = 0
    client_user_agent: Optional[str] = None
    used_traffic: int = 0
    is_online: bool
    connected_at: datetime
    last_seen_at: datetime
    disconnected_at: Optional[datetime] = None
    duration_seconds: Optional[int] = None

    model_config = ConfigDict(from_attributes=True)


class UserSessionsSummary(BaseModel):
    online_count: int = 0
    total_sessions: int = 0
    total_traffic: int = 0
    total_duration_seconds: int = 0
    has_real_ip: bool = False


class UserSessionsResponse(BaseModel):
    username: Optional[str] = None
    sessions: List[UserSessionResponse]
    total: int
    summary: Optional[UserSessionsSummary] = None


class DeleteSessionsResponse(BaseModel):
    deleted: int


class UserSleepInterval(BaseModel):
    sleep_started_at: datetime
    sleep_ended_at: datetime
    duration_seconds: int
    is_ongoing: bool = False


class UserActiveInterval(BaseModel):
    started_at: datetime
    ended_at: datetime
    duration_seconds: int
    is_ongoing: bool = False


class UserDailyIpStat(BaseModel):
    ip_address: str
    sessions: int
    traffic: int = 0


class UserDailyDestinationStat(BaseModel):
    host: str
    sessions: int
    traffic: int = 0


class UserCurrentActivityStatus(BaseModel):
    status: str
    since: Optional[datetime] = None
    duration_seconds: int = 0


class UserDailyActivityItem(BaseModel):
    user_id: int
    username: str
    date: str
    first_online_at: Optional[datetime] = None
    last_offline_at: Optional[datetime] = None
    total_duration_seconds: int
    session_count: int
    active_interval_count: int = 0
    total_traffic: int = 0
    unique_ips: List[str] = []
    sleep_started_at: Optional[datetime] = None
    sleep_ended_at: Optional[datetime] = None
    wake_up_at: Optional[datetime] = None
    sleep_duration_seconds: int = 0
    sleep_intervals: List[UserSleepInterval] = []
    active_intervals: List[UserActiveInterval] = []
    ip_breakdown: List[UserDailyIpStat] = []
    top_destinations: List[UserDailyDestinationStat] = []
    is_online_now: bool = False
    is_sleeping_now: bool = False


class UserDailyActivityResponse(BaseModel):
    username: Optional[str] = None
    tz_offset_minutes: int = 210
    min_sleep_minutes: int = 180
    current_status: Optional[UserCurrentActivityStatus] = None
    activities: List[UserDailyActivityItem]
    total: int


class InsightsMeta(BaseModel):
    username: str
    start_date: str
    end_date: str
    tz_offset_minutes: int
    min_sleep_minutes: int
    days: int
    days_with_data: int
    total_sessions: int
    total_traffic: int
    data_quality: str
    generated_at: datetime


class InsightsDailyItem(BaseModel):
    date: str
    active_seconds: int
    sleep_seconds: int
    sleep_started_at: Optional[datetime] = None
    sleep_ended_at: Optional[datetime] = None
    wake_up_at: Optional[datetime] = None
    first_online_at: Optional[datetime] = None
    last_offline_at: Optional[datetime] = None
    session_count: int = 0
    traffic: int = 0
    unique_ips: List[str] = []
    sleep_intervals: List[UserSleepInterval] = []
    hourly_active_minutes: List[int] = []


class InsightsHourlyProfile(BaseModel):
    hourly: List[float]
    weekday_heatmap: List[List[float]]
    session_counts_by_hour: List[int]
    traffic_by_hour: List[int]


class InsightsSleepSummary(BaseModel):
    nights: int
    median_wake_minute: Optional[int] = None
    wake_p10_minute: Optional[int] = None
    wake_p90_minute: Optional[int] = None
    median_sleep_start_minute: Optional[int] = None
    median_sleep_seconds: Optional[int] = None
    regularity_score: Optional[float] = None
    weekend_wake_shift_minutes: Optional[float] = None


class InsightsServiceHostItem(BaseModel):
    host: str
    traffic: int
    hits: int
    sessions: int


class InsightsServiceItem(BaseModel):
    name: str
    group: str
    kind: str
    is_infrastructure: bool = False
    sessions: int
    hits: int
    traffic: int
    duration_seconds: int
    days: int
    traffic_share: float = 0.0
    peak_hour: Optional[int] = None
    top_hosts: List[InsightsServiceHostItem] = []


class InsightsDestinationItem(BaseModel):
    host: str
    category: str
    sessions: int
    traffic: int
    duration_seconds: int
    days: int


class InsightsIpItem(BaseModel):
    ip_address: str
    sessions: int
    traffic: int
    first_seen: datetime
    last_seen: datetime


class InsightsUserAgentItem(BaseModel):
    user_agent: str
    sessions: int
    days: int
    last_seen: datetime


class InsightsNodeItem(BaseModel):
    node_id: Optional[int] = None
    sessions: int
    traffic: int


class InsightsForecastSlot(BaseModel):
    start: datetime
    hour: int
    weekday: int
    probability: float
    low: float
    high: float


class InsightsTimePrediction(BaseModel):
    median: datetime
    p10: Optional[datetime] = None
    p90: Optional[datetime] = None
    confidence: str


class InsightsTrafficForecast(BaseModel):
    daily_avg: int
    next_7_days_total: int
    p25_daily: int
    p75_daily: int
    confidence: str


class InsightsAnomaly(BaseModel):
    date: str
    kind: str
    severity: str
    value: float
    baseline: float


class InsightsForecast(BaseModel):
    method: str = "historical_profile_v1"
    confidence: str = "insufficient"
    data_sufficient: bool = False
    online_probability: List[InsightsForecastSlot] = []
    next_wake: Optional[InsightsTimePrediction] = None
    next_sleep: Optional[InsightsTimePrediction] = None
    traffic: Optional[InsightsTrafficForecast] = None
    anomalies: List[InsightsAnomaly] = []
    risk_flags: List[str] = []


class UserInsightsResponse(BaseModel):
    meta: InsightsMeta
    daily: List[InsightsDailyItem]
    hourly_profile: InsightsHourlyProfile
    sleep_summary: InsightsSleepSummary
    top_services: List[InsightsServiceItem] = []
    top_destinations: List[InsightsDestinationItem]
    top_ips: List[InsightsIpItem]
    user_agents: List[InsightsUserAgentItem]
    nodes: List[InsightsNodeItem]
    forecast: InsightsForecast
