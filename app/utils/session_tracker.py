import re
import threading
from datetime import datetime, timedelta
from typing import Dict, Optional

from app.db import GetDB
from app.db.models import User, UserSession
from app.utils.session_utils import (
    build_destinations_payload,
    is_loopback_ip,
    is_noise_destination,
    normalize_client_ip,
    normalize_host,
    parse_destinations_json,
)
from config import (
    SESSION_MIN_TRAFFIC_BYTES,
    SESSION_OFFLINE_TIMEOUT,
    SESSION_RESUME_WINDOW,
)

# Matches Xray access log lines, e.g.:
# 2024/01/01 12:00:00 1.2.3.4:54321 accepted tcp:example.com:443 [VLESS TCP -> DIRECT] email: 1.alice
# 2024/01/01 12:00:00 from [::1]:54321 accepted udp:8.8.8.8:53 [VMESS WS >> DIRECT] email: 2.bob
_ACCESS_LOG_RE = re.compile(
    r"(?:from\s+)?(?:\[(?P<ipv6>[^\]]+)\]|(?P<ipv4>\d{1,3}(?:\.\d{1,3}){3})):\d+\s+"
    r"accepted\s+(?P<network>tcp|udp):(?P<destination>\S+)\s+"
    r"\[(?P<inbound>[^\]]+?)\s*(?:->|>>)\s*(?P<outbound>[^\]]+?)\]\s+"
    r"email:\s*(?P<user_id>\d+)\.(?P<username>\S+)"
)

_lock = threading.Lock()
_session_dest_counts: Dict[int, Dict[str, int]] = {}
_MAX_TRACKED_HOSTS_PER_SESSION = 32


def _resolve_inbound_protocol(inbound_tag: Optional[str]) -> Optional[str]:
    if not inbound_tag:
        return None
    try:
        from app import xray

        inbound = xray.config.inbounds_by_tag.get(inbound_tag)
        if isinstance(inbound, dict):
            proto = inbound.get("protocol")
            if proto:
                return str(proto)[:32]
    except Exception:
        pass
    # Fallback heuristic from common inbound tag prefixes (e.g., VLESS-Tunnel-IR)
    lowered = inbound_tag.lower()
    for proto in ("vless", "vmess", "trojan", "shadowsocks"):
        if proto in lowered:
            return proto
    return None


def parse_xray_access_log(line: str) -> Optional[dict]:
    """Parse an Xray access log line and return extracted session metadata."""
    match = _ACCESS_LOG_RE.search(line)
    if not match:
        return None

    ip_address = match.group("ipv6") or match.group("ipv4")
    inbound_tag = match.group("inbound").strip()[:256]
    return {
        "user_id": int(match.group("user_id")),
        "username": match.group("username"),
        "ip_address": ip_address,
        "network": match.group("network"),
        "protocol": _resolve_inbound_protocol(inbound_tag),
        "destination": match.group("destination")[:256],
        "inbound_tag": inbound_tag,
        "outbound_tag": match.group("outbound").strip()[:256],
    }


def _close_session(session: UserSession, disconnected_at: Optional[datetime] = None) -> None:
    end_time = disconnected_at or session.last_seen_at or datetime.utcnow()
    session.is_online = False
    session.disconnected_at = end_time
    session.duration_seconds = max(0, int((end_time - session.connected_at).total_seconds()))
    if session.id is not None:
        _session_dest_counts.pop(session.id, None)


def _seed_dest_counts(session: UserSession) -> Dict[str, int]:
    counts = _session_dest_counts.get(session.id)
    if counts is not None:
        return counts
    counts = {}
    for entry in parse_destinations_json(session.destinations, session.destination):
        host = entry.get("host")
        if host:
            counts[host] = int(entry.get("count") or 1)
    if session.id is not None:
        _session_dest_counts[session.id] = counts
    return counts


def _apply_destination(session: UserSession, raw_destination: Optional[str]) -> None:
    if not raw_destination:
        return
    host = normalize_host(raw_destination)
    if not host:
        return
    # Skip port-based noise (e.g. :53, :853, :123) when meaningful destinations are already recorded
    counts = _seed_dest_counts(session)
    if is_noise_destination(raw_destination) and any(not is_noise_destination(h) for h in counts):
        return
    if host in counts:
        counts[host] += 1
    elif len(counts) < _MAX_TRACKED_HOSTS_PER_SESSION:
        counts[host] = 1
    else:
        # Evict lowest-count entry to keep memory bounded
        weakest = min(counts.items(), key=lambda item: item[1])[0]
        if counts[weakest] <= 1:
            del counts[weakest]
            counts[host] = 1

    primary, encoded = build_destinations_payload(counts)
    if primary:
        session.destination = primary[:256]
    if encoded:
        session.destinations = encoded


def _ips_conflict(existing_ip: Optional[str], incoming_ip: Optional[str]) -> bool:
    """Only split a session on IP change when both IPs are real non-loopback addresses."""
    if not existing_ip or not incoming_ip:
        return False
    if existing_ip == incoming_ip:
        return False
    if is_loopback_ip(existing_ip) or is_loopback_ip(incoming_ip):
        return False
    return True


def _update_session_metadata(
    session: UserSession,
    ip_address: Optional[str],
    inbound_tag: Optional[str],
    outbound_tag: Optional[str],
    protocol: Optional[str],
    network: Optional[str],
    destination: Optional[str],
    traffic_bytes: int,
    increment_connection: bool,
) -> None:
    clean_ip = normalize_client_ip(ip_address)
    if clean_ip and not normalize_client_ip(session.ip_address):
        session.ip_address = clean_ip
    if inbound_tag:
        session.inbound_tag = inbound_tag
    if outbound_tag:
        session.outbound_tag = outbound_tag
    if protocol:
        session.protocol = protocol
    elif inbound_tag and not session.protocol:
        session.protocol = _resolve_inbound_protocol(inbound_tag)
    if network:
        # Keep tcp if already tcp? Track latest meaningful network or keep latest.
        session.network = network
    if destination:
        _apply_destination(session, destination)
    if increment_connection:
        session.connection_count = (session.connection_count or 0) + 1
    if traffic_bytes:
        session.used_traffic = (session.used_traffic or 0) + traffic_bytes


def record_user_activity(
    user_id: int,
    username: Optional[str] = None,
    ip_address: Optional[str] = None,
    node_id: Optional[int] = None,
    inbound_tag: Optional[str] = None,
    outbound_tag: Optional[str] = None,
    protocol: Optional[str] = None,
    network: Optional[str] = None,
    destination: Optional[str] = None,
    traffic_bytes: int = 0,
) -> None:
    """Create, update, or smoothly resume a UserSession record for a user.

    Loopback IPs (127.0.0.1, ::1, etc.) are ignored so local reverse proxies
    never pollute client IPs or fragment sessions. Concurrent real IPs each keep
    their own active session keyed by (user_id, node_id, clean_ip) until stale
    timeout closes them.
    """
    now = datetime.utcnow()
    clean_ip = normalize_client_ip(ip_address)
    is_traffic_only = not any((ip_address, inbound_tag, outbound_tag, protocol, network, destination))
    resume_cutoff = now - timedelta(seconds=max(0, SESSION_RESUME_WINDOW))

    with _lock:
        with GetDB() as db:
            base_active = db.query(UserSession).filter(
                UserSession.user_id == user_id,
                UserSession.node_id == node_id,
                UserSession.is_online.is_(True),
            )

            active_session: Optional[UserSession] = None
            if clean_ip:
                # 1) Reuse existing active session for this exact real client IP.
                active_session = (
                    base_active.filter(UserSession.ip_address == clean_ip)
                    .order_by(UserSession.last_seen_at.desc())
                    .first()
                )
                # 2) Otherwise adopt an active session that has no real IP yet.
                if active_session is None:
                    for candidate in base_active.order_by(UserSession.last_seen_at.desc()).all():
                        if not normalize_client_ip(candidate.ip_address):
                            active_session = candidate
                            active_session.ip_address = clean_ip
                            break
            else:
                # Traffic polling or loopback log line: attach to most recent active session.
                active_session = base_active.order_by(UserSession.last_seen_at.desc()).first()

            if active_session:
                active_session.last_seen_at = now
                active_session.duration_seconds = max(
                    0, int((now - active_session.connected_at).total_seconds())
                )
                _update_session_metadata(
                    active_session,
                    ip_address=clean_ip,
                    inbound_tag=inbound_tag,
                    outbound_tag=outbound_tag,
                    protocol=protocol,
                    network=network,
                    destination=destination,
                    traffic_bytes=traffic_bytes,
                    increment_connection=not is_traffic_only,
                )
                db.commit()
                return

            # Look for a recently closed session within SESSION_RESUME_WINDOW to avoid fragmentation.
            recent_session = None
            if SESSION_RESUME_WINDOW > 0:
                recent_candidates = (
                    db.query(UserSession)
                    .filter(
                        UserSession.user_id == user_id,
                        UserSession.node_id == node_id,
                        UserSession.is_online.is_(False),
                        UserSession.last_seen_at >= resume_cutoff,
                    )
                    .order_by(UserSession.last_seen_at.desc())
                    .all()
                )
                for candidate in recent_candidates:
                    cand_ip = normalize_client_ip(candidate.ip_address)
                    if not clean_ip or not cand_ip or cand_ip == clean_ip:
                        recent_session = candidate
                        break

            if recent_session:
                if is_traffic_only and traffic_bytes < SESSION_MIN_TRAFFIC_BYTES:
                    # Absorb tiny trailing packets (e.g. 64 B FIN/ACK) into the recent closed session
                    # without reopening it or creating a ghost 0s row.
                    if traffic_bytes:
                        recent_session.used_traffic = (recent_session.used_traffic or 0) + traffic_bytes
                        db.commit()
                    return

                # Reopen / resume the recent session cleanly.
                recent_session.is_online = True
                recent_session.disconnected_at = None
                recent_session.last_seen_at = now
                recent_session.duration_seconds = max(
                    0, int((now - recent_session.connected_at).total_seconds())
                )
                _update_session_metadata(
                    recent_session,
                    ip_address=clean_ip,
                    inbound_tag=inbound_tag,
                    outbound_tag=outbound_tag,
                    protocol=protocol,
                    network=network,
                    destination=destination,
                    traffic_bytes=traffic_bytes,
                    increment_connection=not is_traffic_only,
                )
                db.commit()
                return

            # Never open a brand-new session for tiny traffic-only ticks with no access-log metadata.
            if is_traffic_only and traffic_bytes < SESSION_MIN_TRAFFIC_BYTES:
                return

            user = db.query(User).filter(User.id == user_id).first()
            if not user:
                return

            resolved_username = username or user.username
            resolved_protocol = protocol or _resolve_inbound_protocol(inbound_tag)
            primary_dest = None
            encoded_dests = None
            if destination:
                host = normalize_host(destination)
                if host:
                    primary_dest, encoded_dests = build_destinations_payload({host: 1})

            session = UserSession(
                user_id=user_id,
                username=resolved_username,
                node_id=node_id,
                ip_address=clean_ip,
                inbound_tag=inbound_tag,
                outbound_tag=outbound_tag,
                protocol=resolved_protocol,
                network=network,
                destination=primary_dest[:256] if primary_dest else None,
                destinations=encoded_dests,
                connection_count=0 if is_traffic_only else 1,
                client_user_agent=user.sub_last_user_agent,
                used_traffic=traffic_bytes or 0,
                is_online=True,
                connected_at=now,
                last_seen_at=now,
                disconnected_at=None,
                duration_seconds=0,
            )
            db.add(session)
            db.flush()
            if primary_dest and session.id is not None:
                _session_dest_counts[session.id] = {primary_dest: 1}
            db.commit()


def close_stale_sessions(timeout_seconds: int = SESSION_OFFLINE_TIMEOUT) -> int:
    """Mark sessions with no activity within timeout_seconds as offline."""
    cutoff = datetime.utcnow() - timedelta(seconds=timeout_seconds)
    closed_count = 0
    with _lock:
        with GetDB() as db:
            stale_sessions = (
                db.query(UserSession)
                .filter(
                    UserSession.is_online.is_(True),
                    UserSession.last_seen_at < cutoff,
                )
                .all()
            )
            for session in stale_sessions:
                _close_session(session, disconnected_at=session.last_seen_at)
                closed_count += 1
            if closed_count:
                db.commit()
    return closed_count


def close_all_active_sessions() -> int:
    """Mark all currently active sessions as offline (e.g. on service stop)."""
    now = datetime.utcnow()
    closed_count = 0
    with _lock:
        with GetDB() as db:
            active_sessions = (
                db.query(UserSession)
                .filter(UserSession.is_online.is_(True))
                .all()
            )
            for session in active_sessions:
                _close_session(session, disconnected_at=now)
                closed_count += 1
            if closed_count:
                db.commit()
        _session_dest_counts.clear()
    return closed_count
