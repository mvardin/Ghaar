"""Behavior analytics and lightweight forecasting for a single user.

All datetimes in the returned payload are local wall-clock datetimes
(UTC + tz_offset_minutes) to stay consistent with the daily activity API.
"""
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from math import sqrt
from typing import Dict, List, Optional, Tuple

from app.db.models import UserSession
from app.utils.session_utils import normalize_client_ip
from app.utils.session_utils import (
    classify_destination,
    identify_service,
    is_noise_destination,
    is_noise_session_obj,
    normalize_host,
    parse_destinations_json,
)

MIN_FORECAST_DAYS = 3


def _quantile(values: List[float], q: float) -> Optional[float]:
    if not values:
        return None
    ordered = sorted(values)
    if len(ordered) == 1:
        return float(ordered[0])
    pos = (len(ordered) - 1) * q
    lower = int(pos)
    upper = min(lower + 1, len(ordered) - 1)
    fraction = pos - lower
    return float(ordered[lower] + (ordered[upper] - ordered[lower]) * fraction)


def _median(values: List[float]) -> Optional[float]:
    return _quantile(values, 0.5)


def _std(values: List[float]) -> float:
    if len(values) < 2:
        return 0.0
    mean = sum(values) / len(values)
    return sqrt(sum((v - mean) ** 2 for v in values) / len(values))


def _session_end(session: UserSession, now_utc: datetime) -> datetime:
    if session.disconnected_at is not None:
        end = session.disconnected_at
    elif session.is_online:
        end = max(now_utc, session.last_seen_at or session.connected_at)
    else:
        end = session.last_seen_at or session.connected_at
    return max(session.connected_at, end)


def _session_seconds(session: UserSession, now_utc: datetime) -> int:
    if session.duration_seconds is not None:
        return max(0, int(session.duration_seconds))
    return max(0, int((_session_end(session, now_utc) - session.connected_at).total_seconds()))


def _merge_intervals(sessions: List[UserSession], now_utc: datetime) -> List[List[datetime]]:
    intervals = sorted(
        (session.connected_at, _session_end(session, now_utc)) for session in sessions
    )
    merged: List[List[datetime]] = []
    for start, end in intervals:
        if not merged or start > merged[-1][1] + timedelta(seconds=60):
            merged.append([start, end])
        elif end > merged[-1][1]:
            merged[-1][1] = end
    return merged


def _date_range(start_date: date, end_date: date) -> List[date]:
    days = []
    current = start_date
    while current <= end_date:
        days.append(current)
        current += timedelta(days=1)
    return days


def _build_buckets(
    sessions: List[UserSession],
    merged_intervals: List[List[datetime]],
    start_date: date,
    end_date: date,
    offset: timedelta,
    min_sleep_seconds: int,
    now_utc: datetime,
) -> Dict[str, dict]:
    date_keys = [day.isoformat() for day in _date_range(start_date, end_date)]
    buckets: Dict[str, dict] = {}
    for key in date_keys:
        buckets[key] = {
            "date": key,
            "active_seconds": 0.0,
            "sleep_seconds": 0,
            "sleep_started_at": None,
            "sleep_ended_at": None,
            "wake_up_at": None,
            "first_online_at": None,
            "last_offline_at": None,
            "session_count": 0,
            "traffic": 0,
            "unique_ips": set(),
            "sleep_intervals": [],
            "hourly_active_minutes": [0.0] * 24,
        }

    range_start_local = datetime.combine(start_date, time.min)
    range_end_local = datetime.combine(end_date + timedelta(days=1), time.min)

    # Split merged online intervals into local hours (clipped to range).
    for interval_start, interval_end in merged_intervals:
        current = max(interval_start + offset, range_start_local)
        local_end = min(interval_end + offset, range_end_local)
        while current < local_end:
            day_key = current.date().isoformat()
            hour = current.hour
            next_hour = datetime(current.year, current.month, current.day, hour) + timedelta(hours=1)
            segment_end = min(local_end, next_hour)
            seconds = (segment_end - current).total_seconds()
            if seconds > 0 and day_key in buckets:
                bucket = buckets[day_key]
                bucket["hourly_active_minutes"][hour] += seconds / 60.0
                bucket["active_seconds"] += seconds
                if bucket["first_online_at"] is None or current < bucket["first_online_at"]:
                    bucket["first_online_at"] = current
                if bucket["last_offline_at"] is None or segment_end > bucket["last_offline_at"]:
                    bucket["last_offline_at"] = segment_end
            current = segment_end

    # Session counters, traffic and IPs belong to the local start date.
    for session in sessions:
        local_start = session.connected_at + offset
        day_key = local_start.date().isoformat()
        if day_key not in buckets:
            continue
        local_end = _session_end(session, now_utc) + offset
        bucket = buckets[day_key]
        bucket["session_count"] += 1
        bucket["traffic"] += session.used_traffic or 0
        clean_ip = normalize_client_ip(session.ip_address)
        if clean_ip:
            bucket["unique_ips"].add(clean_ip)
        if bucket["first_online_at"] is None or local_start < bucket["first_online_at"]:
            bucket["first_online_at"] = local_start
        if bucket["last_offline_at"] is None or local_end > bucket["last_offline_at"]:
            bucket["last_offline_at"] = local_end

    # Offline gaps between merged intervals become sleep intervals.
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
        wake_key = sleep_end_local.date().isoformat()
        if wake_key not in buckets:
            continue
        buckets[wake_key]["sleep_intervals"].append(
            {
                "sleep_started_at": sleep_start_local,
                "sleep_ended_at": sleep_end_local,
                "duration_seconds": gap_seconds,
            }
        )

    for bucket in buckets.values():
        sleep_intervals = sorted(
            bucket["sleep_intervals"], key=lambda item: item["sleep_started_at"]
        )
        bucket["sleep_intervals"] = sleep_intervals
        if sleep_intervals:
            primary = max(sleep_intervals, key=lambda item: item["duration_seconds"])
            bucket["sleep_started_at"] = primary["sleep_started_at"]
            bucket["sleep_ended_at"] = primary["sleep_ended_at"]
            bucket["wake_up_at"] = primary["sleep_ended_at"]
            bucket["sleep_seconds"] = sum(
                item["duration_seconds"] for item in sleep_intervals
            )
        bucket["unique_ips"] = sorted(bucket["unique_ips"])
        bucket["hourly_active_minutes"] = [
            int(round(minutes)) for minutes in bucket["hourly_active_minutes"]
        ]
        bucket["active_seconds"] = int(round(bucket["active_seconds"]))
        if bucket["first_online_at"] is None:
            bucket["first_online_at"] = bucket["sleep_ended_at"] or bucket["sleep_started_at"]
        if bucket["last_offline_at"] is None:
            bucket["last_offline_at"] = bucket["first_online_at"]
    return buckets


def _normalize_host(destination: Optional[str]) -> str:
    host = normalize_host(destination)
    return host or "-"


def _categorize_host(host: str) -> str:
    return identify_service(host) or "Other"


def _build_forecast(
    display_buckets: Dict[str, dict],
    all_buckets: Dict[str, dict],
    history_keys: List[str],
    sessions: List[UserSession],
    offset: timedelta,
    now_utc: datetime,
    display_days: int,
) -> dict:
    now_local = now_utc + offset
    today_local = now_local.date()

    display_days_with_data = sum(
        1
        for bucket in display_buckets.values()
        if bucket["active_seconds"] > 0 or bucket["session_count"] > 0
    )
    history_buckets = [all_buckets[key] for key in history_keys if key in all_buckets]
    history_days_with_data = sum(
        1
        for bucket in history_buckets
        if bucket["active_seconds"] > 0 or bucket["session_count"] > 0
    )

    if history_days_with_data < MIN_FORECAST_DAYS:
        confidence = "insufficient"
    elif history_days_with_data < 7:
        confidence = "low"
    elif history_days_with_data < 14:
        confidence = "medium"
    else:
        confidence = "high"
    data_sufficient = history_days_with_data >= MIN_FORECAST_DAYS

    # ---- Online probability for the next 24 hours -------------------------
    hourly_ratios: List[List[float]] = []
    weekday_hourly: Dict[Tuple[int, int], List[float]] = defaultdict(list)
    for bucket in history_buckets:
        day = date.fromisoformat(bucket["date"])
        ratios = [min(1.0, minutes / 60.0) for minutes in bucket["hourly_active_minutes"]]
        hourly_ratios.append(ratios)
        for hour in range(24):
            weekday_hourly[(day.weekday(), hour)].append(ratios[hour])

    online_probability = []
    if data_sufficient and hourly_ratios:
        days_n = len(hourly_ratios)
        overall_by_hour = [
            sum(ratios[hour] for ratios in hourly_ratios) / days_n for hour in range(24)
        ]
        slot_start = now_local.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)
        prior_weight = 2.0
        for step in range(24):
            slot = slot_start + timedelta(hours=step)
            weekday = slot.weekday()
            hour = slot.hour
            overall = overall_by_hour[hour]
            weekday_values = weekday_hourly.get((weekday, hour), [])
            if weekday_values:
                prob = (
                    sum(weekday_values) + prior_weight * overall
                ) / (len(weekday_values) + prior_weight)
            else:
                prob = overall
            prob = max(0.0, min(1.0, prob))
            effective_n = max(2, days_n)
            standard_error = sqrt(max(0.0001, prob * (1.0 - prob)) / effective_n)
            low = max(0.0, prob - 1.28 * standard_error)
            high = min(1.0, prob + 1.28 * standard_error)
            online_probability.append(
                {
                    "start": slot,
                    "hour": hour,
                    "weekday": weekday,
                    "probability": round(prob, 4),
                    "low": round(low, 4),
                    "high": round(high, 4),
                }
            )

    # ---- Sleep / wake time predictions ------------------------------------
    sleep_intervals = []
    for bucket in history_buckets:
        sleep_intervals.extend(bucket["sleep_intervals"])
    sleep_intervals.sort(key=lambda item: item["sleep_started_at"])

    next_wake = None
    next_sleep = None
    privacy_confidence = "low" if len(sleep_intervals) < 4 else ("medium" if len(sleep_intervals) < 10 else "high")
    if len(sleep_intervals) >= MIN_FORECAST_DAYS:
        wake_minutes = [
            item["sleep_ended_at"].hour * 60 + item["sleep_ended_at"].minute
            for item in sleep_intervals
        ]
        wake_median = _median(wake_minutes)
        wake_p10 = _quantile(wake_minutes, 0.1)
        wake_p90 = _quantile(wake_minutes, 0.9)
        if wake_median is not None:
            day_start = datetime.combine(today_local, time.min)
            median_dt = day_start + timedelta(minutes=wake_median)
            while median_dt <= now_local:
                median_dt += timedelta(days=1)
            next_wake = {
                "median": median_dt,
                "p10": median_dt + timedelta(minutes=(wake_p10 or wake_median) - wake_median),
                "p90": median_dt + timedelta(minutes=(wake_p90 or wake_median) - wake_median),
                "confidence": privacy_confidence,
            }

        sleep_start_minutes = []
        for item in sleep_intervals:
            minute = item["sleep_started_at"].hour * 60 + item["sleep_started_at"].minute
            if minute < 12 * 60:
                minute += 24 * 60
            sleep_start_minutes.append(minute)
        sleep_median_ext = _median(sleep_start_minutes)
        sleep_p10 = _quantile(sleep_start_minutes, 0.1)
        sleep_p90 = _quantile(sleep_start_minutes, 0.9)
        if sleep_median_ext is not None:
            median_minute = int(sleep_median_ext) % (24 * 60)
            day_start = datetime.combine(today_local, time.min)
            median_dt = day_start + timedelta(minutes=median_minute)
            while median_dt <= now_local:
                median_dt += timedelta(days=1)
            next_sleep = {
                "median": median_dt,
                "p10": median_dt + timedelta(minutes=(sleep_p10 or sleep_median_ext) - sleep_median_ext),
                "p90": median_dt + timedelta(minutes=(sleep_p90 or sleep_median_ext) - sleep_median_ext),
                "confidence": privacy_confidence,
            }

    # ---- Traffic forecast (weighted last 14 days) --------------------------
    traffic_forecast = None
    if data_sufficient:
        recent_buckets = [
            bucket
            for bucket in history_buckets
            if bucket["active_seconds"] > 0 or bucket["session_count"] > 0
        ][-14:]
        if recent_buckets:
            weighted_sum = 0.0
            weight_total = 0.0
            for index, bucket in enumerate(recent_buckets):
                age_days = len(recent_buckets) - 1 - index
                weight = 0.5 ** (age_days / 14.0)
                weighted_sum += bucket["traffic"] * weight
                weight_total += weight
            daily_avg = int(weighted_sum / weight_total) if weight_total else 0
            daily_values = [bucket["traffic"] for bucket in recent_buckets]
            p25 = int(_quantile(daily_values, 0.25) or 0)
            p75 = int(_quantile(daily_values, 0.75) or 0)
            traffic_forecast = {
                "daily_avg": daily_avg,
                "next_7_days_total": daily_avg * 7,
                "p25_daily": p25,
                "p75_daily": p75,
                "confidence": confidence if data_sufficient else "insufficient",
            }

    # ---- Rule-based anomalies ---------------------------------------------
    anomalies = []
    active_buckets = [
        bucket
        for bucket in history_buckets
        if bucket["traffic"] > 0 or bucket["active_seconds"] > 0
    ]
    traffic_values = [bucket["traffic"] for bucket in active_buckets if bucket["traffic"] > 0]
    if len(traffic_values) >= 5:
        traffic_mean = sum(traffic_values) / len(traffic_values)
        traffic_std = _std(traffic_values)
        threshold = traffic_mean + 2.5 * traffic_std
        if traffic_std > 0:
            for bucket in active_buckets:
                if bucket["traffic"] > threshold:
                    anomalies.append(
                        {
                            "date": bucket["date"],
                            "kind": "traffic_spike",
                            "severity": "warning",
                            "value": float(bucket["traffic"]),
                            "baseline": float(traffic_mean),
                        }
                    )
    sleep_durations = [
        bucket["sleep_seconds"] for bucket in history_buckets if bucket["sleep_seconds"] > 0
    ]
    baseline_sleep = _median(sleep_durations) or 8 * 3600
    for bucket in history_buckets:
        if 0 < bucket["sleep_seconds"] < 4 * 3600:
            anomalies.append(
                {
                    "date": bucket["date"],
                    "kind": "short_sleep",
                    "severity": "warning",
                    "value": bucket["sleep_seconds"] / 3600.0,
                    "baseline": baseline_sleep / 3600.0,
                }
            )
        late_night_minutes = sum(bucket["hourly_active_minutes"][0:5])
        if late_night_minutes >= 90:
            anomalies.append(
                {
                    "date": bucket["date"],
                    "kind": "late_night",
                    "severity": "info",
                    "value": float(late_night_minutes),
                    "baseline": 0.0,
                }
            )
        if len(bucket["unique_ips"]) >= 3:
            anomalies.append(
                {
                    "date": bucket["date"],
                    "kind": "multiple_ips",
                    "severity": "info",
                    "value": float(len(bucket["unique_ips"])),
                    "baseline": 1.0,
                }
            )

    anomalies.sort(key=lambda item: item["date"], reverse=True)
    anomalies = anomalies[:30]

    risk_flags = []
    kind_counts: Dict[str, int] = defaultdict(int)
    for anomaly in anomalies:
        kind_counts[anomaly["kind"]] += 1
    if kind_counts["short_sleep"] >= 2:
        risk_flags.append("sleep_disruption")
    if kind_counts["traffic_spike"] >= 1:
        risk_flags.append("traffic_spike")
    if kind_counts["late_night"] >= 2:
        risk_flags.append("late_night_activity")
    if kind_counts["multiple_ips"] >= 2:
        risk_flags.append("multiple_ips")

    return {
        "method": "historical_profile_v1",
        "confidence": confidence,
        "data_sufficient": data_sufficient,
        "online_probability": online_probability,
        "next_wake": next_wake,
        "next_sleep": next_sleep,
        "traffic": traffic_forecast,
        "anomalies": anomalies,
        "risk_flags": risk_flags,
    }


def build_user_insights(
    sessions: List[UserSession],
    username: str,
    start_date: date,
    end_date: date,
    tz_offset_minutes: int,
    min_sleep_minutes: int,
    now_utc: Optional[datetime] = None,
) -> dict:
    offset = timedelta(minutes=tz_offset_minutes)
    now_utc = now_utc or datetime.utcnow()
    now_local = now_utc + offset
    today_local = now_local.date()
    min_sleep_seconds = max(0, int(min_sleep_minutes * 60))

    # Build buckets for the requested range plus the recent 30 days used for
    # forecasting, so choosing "today" still has enough history for prediction.
    history_start_date = today_local - timedelta(days=29)
    history_end_date = today_local
    all_start_date = min(start_date, history_start_date)
    all_end_date = max(end_date, history_end_date)

    sessions = [s for s in sessions if not is_noise_session_obj(s)]
    merged_intervals = _merge_intervals(sessions, now_utc)
    all_buckets = _build_buckets(
        sessions=sessions,
        merged_intervals=merged_intervals,
        start_date=all_start_date,
        end_date=all_end_date,
        offset=offset,
        min_sleep_seconds=min_sleep_seconds,
        now_utc=now_utc,
    )

    display_keys = [day.isoformat() for day in _date_range(start_date, end_date)]
    display_buckets = {key: all_buckets[key] for key in display_keys}

    def _public_daily(bucket: dict) -> dict:
        return {
            "date": bucket["date"],
            "active_seconds": bucket["active_seconds"],
            "sleep_seconds": bucket["sleep_seconds"],
            "sleep_started_at": bucket["sleep_started_at"],
            "sleep_ended_at": bucket["sleep_ended_at"],
            "wake_up_at": bucket["wake_up_at"],
            "first_online_at": bucket["first_online_at"],
            "last_offline_at": bucket["last_offline_at"],
            "session_count": bucket["session_count"],
            "traffic": bucket["traffic"],
            "unique_ips": bucket["unique_ips"],
            "sleep_intervals": bucket["sleep_intervals"],
            "hourly_active_minutes": bucket["hourly_active_minutes"],
        }

    daily = [_public_daily(display_buckets[key]) for key in display_keys]

    # Sessions belonging to the display range (by local start date).
    display_date_set = set(display_keys)
    display_sessions = [
        session
        for session in sessions
        if (session.connected_at + offset).date().isoformat() in display_date_set
    ]

    days_with_data = sum(
        1
        for bucket in display_buckets.values()
        if bucket["active_seconds"] > 0 or bucket["session_count"] > 0
    )
    total_sessions = len(display_sessions)
    total_traffic = sum(session.used_traffic or 0 for session in display_sessions)
    if days_with_data >= 7:
        data_quality = "high"
    elif days_with_data >= 3:
        data_quality = "medium"
    else:
        data_quality = "low"

    # ---- Hourly profile and 7x24 weekday heatmap --------------------------
    display_days_count = max(1, len(display_keys))
    active_day_count = max(1, days_with_data)
    hourly_totals = [0.0] * 24
    weekday_sums = [[0.0] * 24 for _ in range(7)]
    weekday_counts = [0] * 7
    for key in display_keys:
        bucket = display_buckets[key]
        day = date.fromisoformat(key)
        weekday = day.weekday()
        weekday_counts[weekday] += 1
        for hour in range(24):
            minutes = bucket["hourly_active_minutes"][hour]
            hourly_totals[hour] += minutes
            weekday_sums[weekday][hour] += minutes
    hourly_profile = [
        round(minutes / active_day_count, 2) for minutes in hourly_totals
    ]
    weekday_heatmap = [
        [
            round(weekday_sums[weekday][hour] / max(1, weekday_counts[weekday]), 2)
            for hour in range(24)
        ]
        for weekday in range(7)
    ]

    session_counts_by_hour = [0] * 24
    traffic_by_hour = [0] * 24
    for session in display_sessions:
        local_start = session.connected_at + offset
        hour = local_start.hour
        session_counts_by_hour[hour] += 1
        traffic_by_hour[hour] += session.used_traffic or 0

    # ---- Sleep summary -----------------------------------------------------
    display_sleep_intervals = []
    for key in display_keys:
        display_sleep_intervals.extend(display_buckets[key]["sleep_intervals"])
    display_sleep_intervals.sort(key=lambda item: item["sleep_started_at"])
    nights = len(display_sleep_intervals)
    sleep_summary = {
        "nights": nights,
        "median_wake_minute": None,
        "wake_p10_minute": None,
        "wake_p90_minute": None,
        "median_sleep_start_minute": None,
        "median_sleep_seconds": None,
        "regularity_score": None,
        "weekend_wake_shift_minutes": None,
    }
    if display_sleep_intervals:
        wake_minutes = [
            item["sleep_ended_at"].hour * 60 + item["sleep_ended_at"].minute
            for item in display_sleep_intervals
        ]
        sleep_start_minutes = []
        for item in display_sleep_intervals:
            minute = item["sleep_started_at"].hour * 60 + item["sleep_started_at"].minute
            if minute < 12 * 60:
                minute += 24 * 60
            sleep_start_minutes.append(minute)
        sleep_seconds = [item["duration_seconds"] for item in display_sleep_intervals]
        median_wake = _median(wake_minutes)
        median_sleep_start = _median(sleep_start_minutes)
        sleep_summary.update(
            {
                "median_wake_minute": int(median_wake) if median_wake is not None else None,
                "wake_p10_minute": int(_quantile(wake_minutes, 0.1) or 0),
                "wake_p90_minute": int(_quantile(wake_minutes, 0.9) or 0),
                "median_sleep_start_minute": (
                    int(median_sleep_start) % (24 * 60)
                    if median_sleep_start is not None
                    else None
                ),
                "median_sleep_seconds": int(_median(sleep_seconds) or 0),
                "regularity_score": round(
                    max(0.0, min(100.0, 100.0 - (_std(wake_minutes) / 120.0) * 100.0)),
                    1,
                ),
            }
        )
        workday_wakes = []
        weekend_wakes = []
        for item, minute in zip(display_sleep_intervals, wake_minutes):
            weekday = item["sleep_ended_at"].weekday()
            if weekday in (3, 4):  # Thursday / Friday in Iran
                weekend_wakes.append(minute)
            else:
                workday_wakes.append(minute)
        if workday_wakes and weekend_wakes:
            shift = (_median(weekend_wakes) or 0) - (_median(workday_wakes) or 0)
            while shift > 720:
                shift -= 1440
            while shift < -720:
                shift += 1440
            sleep_summary["weekend_wake_shift_minutes"] = round(shift, 1)

    # ---- Services, Destinations, IPs, user agents, nodes -------------------
    dest_stats: Dict[str, dict] = {}
    service_stats: Dict[str, dict] = {}
    ip_stats: Dict[str, dict] = {}
    ua_stats: Dict[str, dict] = {}
    node_stats: Dict[Optional[int], dict] = {}
    for session in display_sessions:
        local_start = session.connected_at + offset
        local_end = _session_end(session, now_utc) + offset
        duration = _session_seconds(session, now_utc)
        traffic = session.used_traffic or 0
        day_iso = local_start.date().isoformat()
        start_hour = local_start.hour

        parsed_dests = parse_destinations_json(
            getattr(session, "destinations", None), session.destination
        )
        if not parsed_dests:
            parsed_dests = [{"host": "-", "service": None, "count": 1}]

        # Prefer non-noise destinations for proportional split when present.
        meaningful_dests = [
            d for d in parsed_dests if d["host"] != "-" and not is_noise_destination(d["host"])
        ]
        weighted_dests = meaningful_dests if meaningful_dests else parsed_dests
        total_weight = sum(max(1, int(d.get("count") or 1)) for d in weighted_dests) or 1

        seen_services_in_session = set()
        seen_hosts_in_session = set()
        for d in weighted_dests:
            raw_host = d["host"]
            weight_count = max(1, int(d.get("count") or 1))
            ratio = weight_count / total_weight
            w_traffic = int(round(traffic * ratio))
            w_duration = int(round(duration * ratio))

            host_key = raw_host or "-"
            info = classify_destination(host_key)
            dest = dest_stats.setdefault(
                host_key,
                {
                    "host": host_key,
                    "category": info["name"],
                    "sessions": 0,
                    "traffic": 0,
                    "duration_seconds": 0,
                    "days": set(),
                },
            )
            if host_key not in seen_hosts_in_session:
                dest["sessions"] += 1
                seen_hosts_in_session.add(host_key)
            dest["traffic"] += w_traffic
            dest["duration_seconds"] += w_duration
            dest["days"].add(day_iso)

            svc_name = info["name"]
            svc = service_stats.setdefault(
                svc_name,
                {
                    "name": svc_name,
                    "group": info["group"],
                    "kind": info["kind"],
                    "is_infrastructure": info["is_infrastructure"],
                    "sessions": 0,
                    "hits": 0,
                    "traffic": 0,
                    "duration_seconds": 0,
                    "days": set(),
                    "hourly_weight": [0.0] * 24,
                    "hosts": {},
                },
            )
            if svc_name not in seen_services_in_session:
                svc["sessions"] += 1
                seen_services_in_session.add(svc_name)
            svc["hits"] += weight_count
            svc["traffic"] += w_traffic
            svc["duration_seconds"] += w_duration
            svc["days"].add(day_iso)
            svc["hourly_weight"][start_hour] += max(1.0, float(weight_count))

            if host_key != "-":
                h_entry = svc["hosts"].setdefault(
                    host_key,
                    {"host": host_key, "traffic": 0, "hits": 0, "sessions": 0, "_seen": set()},
                )
                h_entry["traffic"] += w_traffic
                h_entry["hits"] += weight_count
                if session.id not in h_entry["_seen"]:
                    h_entry["sessions"] += 1
                    h_entry["_seen"].add(session.id)

        clean_ip = normalize_client_ip(session.ip_address)
        if clean_ip:
            ip_entry = ip_stats.setdefault(
                clean_ip,
                {
                    "ip_address": clean_ip,
                    "sessions": 0,
                    "traffic": 0,
                    "first_seen": local_start,
                    "last_seen": local_end,
                },
            )
            ip_entry["sessions"] += 1
            ip_entry["traffic"] += traffic
            if local_start < ip_entry["first_seen"]:
                ip_entry["first_seen"] = local_start
            if local_end > ip_entry["last_seen"]:
                ip_entry["last_seen"] = local_end

        agent = session.client_user_agent or "Unknown"
        ua_entry = ua_stats.setdefault(
            agent,
            {
                "user_agent": agent,
                "sessions": 0,
                "days": set(),
                "last_seen": local_start,
            },
        )
        ua_entry["sessions"] += 1
        ua_entry["days"].add(day_iso)
        if local_start > ua_entry["last_seen"]:
            ua_entry["last_seen"] = local_start

        node_entry = node_stats.setdefault(
            session.node_id,
            {"node_id": session.node_id, "sessions": 0, "traffic": 0},
        )
        node_entry["sessions"] += 1
        node_entry["traffic"] += traffic

    top_destinations = []
    for entry in dest_stats.values():
        entry["days"] = len(entry["days"])
        top_destinations.append(entry)
    top_destinations.sort(key=lambda item: (item["traffic"], item["sessions"]), reverse=True)

    total_service_traffic = sum(item["traffic"] for item in service_stats.values()) or 0
    top_services = []
    for svc in service_stats.values():
        hourly_w = svc.pop("hourly_weight")
        peak_hour = (
            max(range(24), key=lambda h: hourly_w[h])
            if any(v > 0 for v in hourly_w)
            else None
        )
        raw_hosts = svc.pop("hosts")
        top_hosts = []
        for h_item in raw_hosts.values():
            h_item.pop("_seen", None)
            top_hosts.append(h_item)
        top_hosts.sort(key=lambda item: (item["traffic"], item["hits"]), reverse=True)

        svc["days"] = len(svc["days"])
        svc["traffic_share"] = (
            round((svc["traffic"] / total_service_traffic) * 100, 1)
            if total_service_traffic > 0
            else 0.0
        )
        svc["peak_hour"] = peak_hour
        svc["top_hosts"] = top_hosts[:8]
        top_services.append(svc)
    top_services.sort(
        key=lambda item: (item["traffic"], item["duration_seconds"], item["hits"]),
        reverse=True,
    )

    top_ips = sorted(
        ip_stats.values(), key=lambda item: (item["sessions"], item["traffic"]), reverse=True
    )
    user_agents = []
    for entry in ua_stats.values():
        entry["days"] = len(entry["days"])
        user_agents.append(entry)
    user_agents.sort(key=lambda item: (item["sessions"], item["days"]), reverse=True)
    nodes = sorted(
        node_stats.values(), key=lambda item: (item["sessions"], item["traffic"]), reverse=True
    )

    # ---- Forecast ----------------------------------------------------------
    history_keys = [day.isoformat() for day in _date_range(history_start_date, history_end_date)]
    forecast = _build_forecast(
        display_buckets=display_buckets,
        all_buckets=all_buckets,
        history_keys=history_keys,
        sessions=sessions,
        offset=offset,
        now_utc=now_utc,
        display_days=display_days_count,
    )

    return {
        "meta": {
            "username": username,
            "start_date": start_date.isoformat(),
            "end_date": end_date.isoformat(),
            "tz_offset_minutes": tz_offset_minutes,
            "min_sleep_minutes": min_sleep_minutes,
            "days": len(display_keys),
            "days_with_data": days_with_data,
            "total_sessions": total_sessions,
            "total_traffic": total_traffic,
            "data_quality": data_quality,
            "generated_at": now_local,
        },
        "daily": daily,
        "hourly_profile": {
            "hourly": hourly_profile,
            "weekday_heatmap": weekday_heatmap,
            "session_counts_by_hour": session_counts_by_hour,
            "traffic_by_hour": traffic_by_hour,
        },
        "sleep_summary": sleep_summary,
        "top_services": top_services,
        "top_destinations": top_destinations,
        "top_ips": top_ips,
        "user_agents": user_agents,
        "nodes": nodes,
        "forecast": forecast,
    }
