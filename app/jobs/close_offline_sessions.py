from app import scheduler
from app.utils.session_tracker import close_stale_sessions
from config import JOB_CLOSE_OFFLINE_SESSIONS_INTERVAL


def close_offline_sessions():
    close_stale_sessions()


scheduler.add_job(
    close_offline_sessions,
    'interval',
    seconds=JOB_CLOSE_OFFLINE_SESSIONS_INTERVAL,
    coalesce=True,
    max_instances=1,
)
