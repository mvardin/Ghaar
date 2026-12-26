import re
import threading
from datetime import datetime, timedelta
from typing import Optional

from app.db import GetDB
from app.db.models import User, UserSession
from config import SESSION_OFFLINE_TIMEOUT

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


def parse_xray_access_log(line: str) -> Optional[dict]:
    """Parse an Xray access log line and return extracted session metadata."""
    match = _ACCESS_LOG_RE.search(line)
    if not match:
        return None

    ip_address = match.group("ipv6") or match.group("ipv4")
    return {
        "user_id": int(match.group("user_id")),
        "username": match.group("username"),
        "ip_address": ip_address,
        "network": match.group("network"),
        "destination": match.group("destination")[:256],
        "inbound_tag": match.group("inbound").strip()[:256],
        "outbound_tag": match.group("outbound").strip()[:256],
    }


def _close_session(session: UserSession, disconnected_at: Optional[datetime] = None) -> None:
    end_time = disconnected_at or session.last_seen_at or datetime.utcnow()
    session.is_online = False
    session.disconnected_at = end_time
    session.duration_seconds = max(0, int((end_time - session.connected_at).total_seconds()))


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
    """Create or update an active UserSession record for a user."""
    now = datetime.utcnow()
    with _lock:
        with GetDB() as db:
            active_session = (
                db.query(UserSession)
                .filter(
                    UserSession.user_id == user_id,
                    UserSession.node_id == node_id,
                    UserSession.is_online.is_(True),
                )
                .order_by(UserSession.last_seen_at.desc())
                .first()
            )

            # If IP changed on an active session, close the old one and open a new session.
            if (
                active_session
                and ip_address
                and active_session.ip_address
                and active_session.ip_address != ip_address
            ):
                _close_session(active_session, disconnected_at=now)
                active_session = None

            if active_session:
                active_session.last_seen_at = now
                active_session.duration_seconds = max(
                    0, int((now - active_session.connected_at).total_seconds())
                )
                if ip_address and not active_session.ip_address:
                    active_session.ip_address = ip_address
                if inbound_tag:
                    active_session.inbound_tag = inbound_tag
                if outbound_tag:
                    active_session.outbound_tag = outbound_tag
                if protocol:
                    active_session.protocol = protocol
                if network:
                    active_session.network = network
                if destination:
                    active_session.destination = destination
                if traffic_bytes:
                    active_session.used_traffic = (active_session.used_traffic or 0) + traffic_bytes
                db.commit()
                return

            user = db.query(User).filter(User.id == user_id).first()
            if not user:
                return

            resolved_username = username or user.username
            session = UserSession(
                user_id=user_id,
                username=resolved_username,
                node_id=node_id,
                ip_address=ip_address,
                inbound_tag=inbound_tag,
                outbound_tag=outbound_tag,
                protocol=protocol,
                network=network,
                destination=destination,
                client_user_agent=user.sub_last_user_agent,
                used_traffic=traffic_bytes or 0,
                is_online=True,
                connected_at=now,
                last_seen_at=now,
                disconnected_at=None,
                duration_seconds=0,
            )
            db.add(session)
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
    return closed_count
