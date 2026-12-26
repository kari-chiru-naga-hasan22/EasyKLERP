from __future__ import annotations

import json
import logging
import os
import re
import time
import traceback
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx

from api.tg_alerts.store import SUBSCRIBERS_KEY, derive_student_key

logger = logging.getLogger(__name__)

IST_TZ = timezone(timedelta(hours=5, minutes=30))
DAY_TTL_S = 7776000  # 90 days
MONTH_TTL_S = 34560000  # 400 days
ACTIVE_WINDOW_S = 900  # 15 minutes
ERRORS_RECENT_KEY = "analytics:errors:recent"
ERRORS_RECENT_TTL_S = 1209600  # 14 days
ERRORS_ROUTES_TTL_S = 3024000  # 35 days
PAGES_TTL_S = 3024000  # 35 days
SESSIONS_LIVE_KEY = "analytics:sessions:live"
SESSIONS_LIVE_TTL_S = 3600  # 1 hour
ACTIVE_PAGE_WINDOW_S = 600  # 10 minutes
LIVE_DOT_WINDOW_S = 300  # 5 minutes
RECENT_SESSION_WINDOW_S = 1800  # 30 minutes
MAX_RECENT_SESSIONS = 20
MAX_TRAIL_ITEMS = 10
MAX_RECENT_ERRORS = 25
WRITE_TIMEOUT_S = 1.2
READ_TIMEOUT_S = 3.0

ALLOWED_PAGES = frozenset(
    {
        "login",
        "demo",
        "home",
        "attendance",
        "timetable",
        "cgpa",
        "courses",
        "exams",
        "hall-ticket",
        "fees",
        "library",
        "counselling",
        "profile",
    }
)

_PAGE_ALIASES = {
    "dashboard": "home",
    "hallticket": "hall-ticket",
}

ALLOWED_MODES = frozenset({"student", "demo", "guest"})

_EXPLORED_PAGES = ALLOWED_PAGES - {"login", "demo", "home"}


def normalize_page(page: str | None) -> str | None:
    raw = (page or "").strip().lower()
    mapped = _PAGE_ALIASES.get(raw, raw)
    return mapped if mapped in ALLOWED_PAGES else None


def normalize_mode(mode: str | None, page: str) -> str:
    m = (mode or "").strip().lower()
    if m in ALLOWED_MODES:
        return m
    if page == "login":
        return "guest"
    if page == "demo":
        return "demo"
    return "student"


def sanitize_trail(trail: list[str] | None, current_page: str) -> list[str]:
    clean: list[str] = []
    if isinstance(trail, list):
        for item in trail:
            slug = normalize_page(item if isinstance(item, str) else None)
            if slug and (not clean or clean[-1] != slug):
                clean.append(slug)
    if not clean or clean[-1] != current_page:
        clean.append(current_page)
    return clean[-MAX_TRAIL_ITEMS:]


def derive_session_tag(vid: str) -> str:
    """Derive a 4-char anonymous display tag from vid (raw vid is never exposed on /admin)."""
    return derive_analytics_student_hash(f"vid:{vid.strip()}")[:4]

_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_LONG_ID_RE = re.compile(r"\b\d{8,12}\b")
_QUERY_RE = re.compile(r"\?[^\s'\"<>]+")


def scrub_error_message(msg: str, max_len: int = 160) -> str:
    """Strip query strings, emails, and 8–12 digit IDs before persisting error messages."""
    text = str(msg or "")
    text = _QUERY_RE.sub("", text)
    text = _EMAIL_RE.sub("[email]", text)
    text = _LONG_ID_RE.sub("[id]", text)
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) > max_len:
        return text[: max_len - 1] + "…"
    return text


def sanitize_error_path(path: str) -> str:
    clean = str(path or "").split("?", 1)[0].split("#", 1)[0].strip()
    return _LONG_ID_RE.sub("[id]", clean)[:120] or "/api/unknown"


def extract_repo_frame(exc: BaseException) -> str:
    """Return innermost repo frame formatted as api/...py:<lineno>."""
    tb = traceback.extract_tb(exc.__traceback__)
    for frame in reversed(tb):
        norm = frame.filename.replace("\\", "/")
        idx = norm.find("/api/")
        if idx >= 0:
            rel = norm[idx + 1 :]
            return f"{rel}:{frame.lineno}"
    if tb:
        last = tb[-1]
        base = os.path.basename(last.filename)
        return f"{base}:{last.lineno}"
    return "unknown"

VALID_VIEWS = frozenset(
    {
        "login",
        "dashboard",
        "attendance",
        "timetable",
        "courses",
        "cgpa",
        "exams",
        "fees",
        "profile",
        "counselling",
        "hallticket",
        "library",
        "demo",
        "other",
    }
)

_BOT_UA_RE = re.compile(
    r"(bot|crawler|spider|headless|vercel-screenshot|uptime)",
    re.IGNORECASE,
)

_VID_RE = re.compile(r"^[A-Za-z0-9._:-]{1,64}$")

_CUSTOM_STORE_OVERRIDE: Any = None


def set_analytics_store_override(store: Any) -> None:
    """Hook for unit tests to inject an in-memory Upstash pipeline store."""
    global _CUSTOM_STORE_OVERRIDE
    _CUSTOM_STORE_OVERRIDE = store


def ist_now(ts: float | None = None) -> datetime:
    if ts is None:
        return datetime.now(IST_TZ)
    return datetime.fromtimestamp(ts, tz=IST_TZ)


def ist_day_str(ts: float | None = None) -> str:
    return ist_now(ts).strftime("%Y-%m-%d")


def ist_month_str(ts: float | None = None) -> str:
    return ist_now(ts).strftime("%Y-%m")


def ist_date_range(days: int, now_ts: float | None = None) -> list[str]:
    base = ist_now(now_ts).date()
    return [
        (base - timedelta(days=offset)).strftime("%Y-%m-%d")
        for offset in range(days - 1, -1, -1)
    ]


def is_bot_user_agent(user_agent: str | None) -> bool:
    if not user_agent:
        return False
    return bool(_BOT_UA_RE.search(user_agent))


def is_valid_vid(vid: str | None) -> bool:
    if not vid:
        return False
    return bool(_VID_RE.match(vid.strip()))


def normalize_view(view: str | None) -> str:
    v = (view or "").strip().lower()
    return v if v in VALID_VIEWS else "other"


def normalize_device(device: str | None) -> str:
    d = (device or "").strip().lower()
    return "mobile" if d == "mobile" else "desktop"


def get_redis_credentials() -> tuple[str, str]:
    url = (
        os.getenv("UPSTASH_REDIS_REST_URL", "").strip()
        or os.getenv("KV_REST_API_URL", "").strip()
    ).rstrip("/")
    token = (
        os.getenv("UPSTASH_REDIS_REST_TOKEN", "").strip()
        or os.getenv("KV_REST_API_TOKEN", "").strip()
    )
    return url, token


def derive_analytics_student_hash(university_id: str) -> str:
    pepper = (
        os.getenv("TELEGRAM_KEY_PEPPER", "").strip()
        or os.getenv("EASYKLERP_SECRET_KEY", "").strip()
        or "easyklerp-analytics-default"
    )
    return derive_student_key(university_id, pepper)


class AnalyticsRedisClient:
    """Minimal Upstash REST client supporting single-roundtrip /pipeline."""

    def __init__(self, redis_url: str, redis_token: str) -> None:
        self.redis_url = redis_url.rstrip("/")
        self.redis_token = redis_token

    async def pipeline(
        self,
        commands: list[list[Any]],
        timeout: float = WRITE_TIMEOUT_S,
    ) -> list[Any]:
        if not commands:
            return []
        payload = [
            [str(a) if not isinstance(a, (int, float)) else a for a in cmd]
            for cmd in commands
        ]
        import time as _time
        from api.http_pool import get_redis_http
        from api.timing import add_redis_ms

        client = get_redis_http()
        t0 = _time.perf_counter()
        resp = await client.post(
            f"{self.redis_url}/pipeline",
            headers={
                "Authorization": f"Bearer {self.redis_token}",
                "Content-Type": "application/json",
            },
            json=payload,
            timeout=timeout,
        )
        add_redis_ms((_time.perf_counter() - t0) * 1000)
        resp.raise_for_status()
        data = resp.json()
        if not isinstance(data, list):
            return []
        out: list[Any] = []
        for item in data:
            if isinstance(item, dict):
                if item.get("error"):
                    out.append(None)
                else:
                    out.append(item.get("result"))
            else:
                out.append(item)
        return out


def get_analytics_store() -> AnalyticsRedisClient | Any | None:
    if _CUSTOM_STORE_OVERRIDE is not None:
        return _CUSTOM_STORE_OVERRIDE
    url, token = get_redis_credentials()
    if not url or not token:
        return None
    return AnalyticsRedisClient(url, token)


def _safe_int(val: Any) -> int:
    try:
        return int(val or 0)
    except (TypeError, ValueError):
        return 0


def _parse_redis_hash(val: Any) -> dict[str, int]:
    """Handle Upstash HGETALL response (flat list [k, v, ...] or dict)."""
    out: dict[str, int] = {}
    if isinstance(val, dict):
        for k, v in val.items():
            out[str(k)] = _safe_int(v)
        return out
    if isinstance(val, list):
        for i in range(0, len(val) - 1, 2):
            out[str(val[i])] = _safe_int(val[i + 1])
    return out


async def record_pageview(
    vid: str,
    view: str,
    device: str,
    now_ts: float | None = None,
    mode: str | None = None,
    trail: list[str] | None = None,
) -> None:
    store = get_analytics_store()
    if store is None:
        return
    ts = int(now_ts if now_ts is not None else time.time())
    day = ist_day_str(ts)
    month = ist_month_str(ts)
    safe_vid = vid.strip()
    safe_page = normalize_page(view)
    if safe_page is None:
        return
    safe_mode = normalize_mode(mode, safe_page)
    safe_trail = sanitize_trail(trail, safe_page)
    safe_device = normalize_device(device)
    tag = derive_session_tag(safe_vid)
    session_payload = json.dumps(
        {
            "tag": tag,
            "mode": safe_mode,
            "current": safe_page,
            "trail": safe_trail,
            "lastSeen": ts,
        },
        separators=(",", ":"),
    )

    commands: list[list[Any]] = [
        ["PFADD", "analytics:hll:visitors:all", safe_vid],
        ["PFADD", f"analytics:hll:visitors:day:{day}", safe_vid],
        ["EXPIRE", f"analytics:hll:visitors:day:{day}", DAY_TTL_S],
        ["PFADD", f"analytics:hll:visitors:month:{month}", safe_vid],
        ["EXPIRE", f"analytics:hll:visitors:month:{month}", MONTH_TTL_S],
        ["INCR", "analytics:pv:all"],
        ["INCR", f"analytics:pv:day:{day}"],
        ["EXPIRE", f"analytics:pv:day:{day}", DAY_TTL_S],
        ["HINCRBY", f"analytics:views:day:{day}", safe_page, 1],
        ["EXPIRE", f"analytics:views:day:{day}", DAY_TTL_S],
        ["HINCRBY", "analytics:views:all", safe_page, 1],
        ["HINCRBY", f"analytics:pages:day:{day}", safe_page, 1],
        ["EXPIRE", f"analytics:pages:day:{day}", PAGES_TTL_S],
        ["HINCRBY", f"analytics:device:day:{day}", safe_device, 1],
        ["EXPIRE", f"analytics:device:day:{day}", DAY_TTL_S],
        ["ZADD", "analytics:active", ts, safe_vid],
        ["ZREMRANGEBYSCORE", "analytics:active", "-inf", ts - ACTIVE_WINDOW_S],
        ["HSET", SESSIONS_LIVE_KEY, tag, session_payload],
        ["EXPIRE", SESSIONS_LIVE_KEY, SESSIONS_LIVE_TTL_S],
    ]
    if safe_mode == "student":
        commands.extend(
            [
                ["PFADD", f"analytics:hll:student_active:day:{day}", safe_vid],
                ["EXPIRE", f"analytics:hll:student_active:day:{day}", PAGES_TTL_S],
            ]
        )
        if safe_page in _EXPLORED_PAGES:
            commands.extend(
                [
                    ["PFADD", f"analytics:hll:student_explored:day:{day}", safe_vid],
                    ["EXPIRE", f"analytics:hll:student_explored:day:{day}", PAGES_TTL_S],
                ]
            )
    try:
        await store.pipeline(commands, timeout=WRITE_TIMEOUT_S)
    except Exception as exc:
        logger.debug("analytics record_pageview skipped: %s", exc)


async def prune_stale_sessions(stale_tags: list[str]) -> None:
    if not stale_tags:
        return
    store = get_analytics_store()
    if store is None:
        return
    try:
        await store.pipeline(
            [["HDEL", SESSIONS_LIVE_KEY, *stale_tags]],
            timeout=WRITE_TIMEOUT_S,
        )
    except Exception as exc:
        logger.debug("analytics prune_stale_sessions skipped: %s", exc)


async def record_login_success(university_id: str, now_ts: float | None = None) -> None:
    store = get_analytics_store()
    if store is None or not (university_id or "").strip():
        return
    ts = int(now_ts if now_ts is not None else time.time())
    day = ist_day_str(ts)
    month = ist_month_str(ts)
    student_hash = derive_analytics_student_hash(university_id)

    commands: list[list[Any]] = [
        ["PFADD", "analytics:hll:students:all", student_hash],
        ["PFADD", f"analytics:hll:students:day:{day}", student_hash],
        ["EXPIRE", f"analytics:hll:students:day:{day}", DAY_TTL_S],
        ["PFADD", f"analytics:hll:students:month:{month}", student_hash],
        ["EXPIRE", f"analytics:hll:students:month:{month}", MONTH_TTL_S],
        ["INCR", "analytics:logins:all"],
        ["INCR", f"analytics:logins:day:{day}"],
        ["EXPIRE", f"analytics:logins:day:{day}", DAY_TTL_S],
    ]
    try:
        await store.pipeline(commands, timeout=WRITE_TIMEOUT_S)
    except Exception as exc:
        logger.debug("analytics record_login_success skipped: %s", exc)


async def record_login_failure(now_ts: float | None = None) -> None:
    store = get_analytics_store()
    if store is None:
        return
    ts = int(now_ts if now_ts is not None else time.time())
    day = ist_day_str(ts)
    commands: list[list[Any]] = [
        ["INCR", f"analytics:login_fail:day:{day}"],
        ["EXPIRE", f"analytics:login_fail:day:{day}", DAY_TTL_S],
    ]
    try:
        await store.pipeline(commands, timeout=WRITE_TIMEOUT_S)
    except Exception as exc:
        logger.debug("analytics record_login_failure skipped: %s", exc)


async def record_api_health(
    outcome: str,
    latency_ms: int,
    now_ts: float | None = None,
) -> None:
    store = get_analytics_store()
    if store is None:
        return
    field = outcome if outcome in ("ok", "timeout", "unavailable", "err5xx") else "err5xx"
    ts = int(now_ts if now_ts is not None else time.time())
    day = ist_day_str(ts)
    safe_lat = max(0, int(latency_ms))
    key = f"analytics:api:day:{day}"
    commands: list[list[Any]] = [
        ["HINCRBY", key, field, 1],
        ["HINCRBY", key, "latency_sum_ms", safe_lat],
        ["HINCRBY", key, "latency_count", 1],
        ["EXPIRE", key, DAY_TTL_S],
    ]
    try:
        await store.pipeline(commands, timeout=WRITE_TIMEOUT_S)
    except Exception as exc:
        logger.debug("analytics record_api_health skipped: %s", exc)


async def record_api_error(
    method: str,
    path: str,
    status: int,
    exc_name: str,
    where: str,
    msg: str,
    now_ts: float | None = None,
) -> None:
    """Record a zero-PII 500/502 error diagnostic in Redis (fail-open, 1.2s timeout)."""
    store = get_analytics_store()
    if store is None:
        return
    ts_val = now_ts if now_ts is not None else time.time()
    day = ist_day_str(ts_val)
    clean_path = sanitize_error_path(path)
    entry = {
        "ts": ist_now(ts_val).isoformat(timespec="seconds"),
        "method": (method or "GET").upper()[:10],
        "path": clean_path,
        "status": int(status),
        "exc": str(exc_name or "Error")[:64],
        "where": str(where or "unknown")[:120],
        "msg": scrub_error_message(msg, 160),
    }
    routes_key = f"analytics:errors:routes:day:{day}"
    commands: list[list[Any]] = [
        ["LPUSH", ERRORS_RECENT_KEY, json.dumps(entry, separators=(",", ":"))],
        ["LTRIM", ERRORS_RECENT_KEY, 0, MAX_RECENT_ERRORS - 1],
        ["EXPIRE", ERRORS_RECENT_KEY, ERRORS_RECENT_TTL_S],
        ["HINCRBY", routes_key, clean_path, 1],
        ["EXPIRE", routes_key, ERRORS_ROUTES_TTL_S],
    ]
    try:
        await store.pipeline(commands, timeout=WRITE_TIMEOUT_S)
    except Exception as exc:
        logger.debug("analytics record_api_error skipped: %s", exc)


async def clear_recent_errors() -> bool:
    """Clear the recent 5xx diagnostics list. Returns True if Redis succeeded."""
    store = get_analytics_store()
    if store is None:
        return False
    try:
        await store.pipeline([["DEL", ERRORS_RECENT_KEY]], timeout=READ_TIMEOUT_S)
        return True
    except Exception as exc:
        logger.warning("analytics clear_recent_errors failed: %s", exc)
        return False


def _format_day_label(day_str: str) -> str:
    try:
        dt = datetime.strptime(day_str, "%Y-%m-%d")
        return dt.strftime("%b %d")
    except ValueError:
        return day_str


def _build_feature_breakdown(counts: dict[str, int]) -> list[dict[str, Any]]:
    total = sum(v for v in counts.values() if v > 0)
    rows = [
        {
            "view": view,
            "count": count,
            "sharePct": round((count / total) * 100, 1) if total > 0 else 0.0,
        }
        for view, count in counts.items()
        if count > 0
    ]
    rows.sort(key=lambda r: (-r["count"], r["view"]))
    return rows


def _compute_health_summary(ok: int, timeout: int, unavailable: int, err5xx: int, lat_sum: int, lat_count: int) -> dict[str, Any]:
    total = ok + timeout + unavailable + err5xx
    uptime_pct = round((ok / total) * 100, 2) if total > 0 else 100.0
    avg_latency_ms = round(lat_sum / lat_count, 1) if lat_count > 0 else 0.0
    return {
        "ok": ok,
        "timeout": timeout,
        "unavailable": unavailable,
        "err5xx": err5xx,
        "total": total,
        "uptimePct": uptime_pct,
        "avgLatencyMs": avg_latency_ms,
    }


async def fetch_admin_stats(days: int = 30, now_ts: float | None = None) -> dict[str, Any]:
    safe_days = days if days in (7, 14, 30) else 30
    ts = int(now_ts if now_ts is not None else time.time())
    today_str = ist_day_str(ts)
    month_str = ist_month_str(ts)
    dates = ist_date_range(safe_days, now_ts=ts)
    generated_at = ist_now(ts).isoformat()

    empty_health = _compute_health_summary(0, 0, 0, 0, 0, 0)
    store = get_analytics_store()
    if store is None:
        return {
            "activeNow": 0,
            "today": {
                "date": today_str,
                "visitors": 0,
                "pageviews": 0,
                "uniqueStudents": 0,
                "logins": 0,
                "failedLogins": 0,
                "mobileViews": 0,
                "desktopViews": 0,
            },
            "thisMonth": {"month": month_str, "visitors": 0, "uniqueStudents": 0},
            "allTime": {
                "visitors": 0,
                "pageviews": 0,
                "uniqueStudents": 0,
                "logins": 0,
                "telegramSubscribers": 0,
            },
            "dailySeries": [
                {
                    "date": d,
                    "label": _format_day_label(d),
                    "visitors": 0,
                    "pageviews": 0,
                    "uniqueStudents": 0,
                    "logins": 0,
                    "apiOk": 0,
                    "apiErrors": 0,
                    "avgLatencyMs": 0.0,
                }
                for d in dates
            ],
            "featureBreakdown": [],
            "allTimeFeatures": [],
            "upstreamHealth": {"today": empty_health, "range": empty_health},
            "recentErrors": [],
            "errorRoutes": [],
            "activePages": [],
            "recentSessions": [],
            "staleSessionTags": [],
            "pagePopularity": [],
            "explorationDepth": {"studentVisitors": 0, "exploredBeyondHome": 0, "pct": 0.0},
            "days": safe_days,
            "redisConnected": False,
            "generatedAt": generated_at,
        }

    # Global commands (indices 0..13)
    student_active_keys = [f"analytics:hll:student_active:day:{d}" for d in dates]
    student_explored_keys = [f"analytics:hll:student_explored:day:{d}" for d in dates]
    commands: list[list[Any]] = [
        ["ZREMRANGEBYSCORE", "analytics:active", "-inf", ts - ACTIVE_WINDOW_S],  # 0
        ["ZCARD", "analytics:active"],  # 1
        ["SCARD", SUBSCRIBERS_KEY],  # 2
        ["PFCOUNT", "analytics:hll:visitors:all"],  # 3
        ["PFCOUNT", "analytics:hll:students:all"],  # 4
        ["GET", "analytics:pv:all"],  # 5
        ["GET", "analytics:logins:all"],  # 6
        ["HGETALL", "analytics:views:all"],  # 7
        ["PFCOUNT", f"analytics:hll:visitors:month:{month_str}"],  # 8
        ["PFCOUNT", f"analytics:hll:students:month:{month_str}"],  # 9
        ["LRANGE", ERRORS_RECENT_KEY, 0, MAX_RECENT_ERRORS - 1],  # 10
        ["HGETALL", SESSIONS_LIVE_KEY],  # 11
        ["PFCOUNT", *student_active_keys],  # 12
        ["PFCOUNT", *student_explored_keys],  # 13
    ]
    global_len = len(commands)

    # Per-day commands: 10 commands per day
    per_day_len = 10
    for d in dates:
        commands.extend(
            [
                ["PFCOUNT", f"analytics:hll:visitors:day:{d}"],  # +0
                ["GET", f"analytics:pv:day:{d}"],  # +1
                ["PFCOUNT", f"analytics:hll:students:day:{d}"],  # +2
                ["GET", f"analytics:logins:day:{d}"],  # +3
                ["GET", f"analytics:login_fail:day:{d}"],  # +4
                ["HGETALL", f"analytics:views:day:{d}"],  # +5
                ["HGETALL", f"analytics:device:day:{d}"],  # +6
                ["HGETALL", f"analytics:api:day:{d}"],  # +7
                ["HGETALL", f"analytics:errors:routes:day:{d}"],  # +8
                ["HGETALL", f"analytics:pages:day:{d}"],  # +9
            ]
        )

    try:
        results = await store.pipeline(commands, timeout=READ_TIMEOUT_S)
        redis_connected = True
    except Exception as exc:
        logger.warning("analytics fetch_admin_stats failed: %s", exc)
        results = [None] * len(commands)
        redis_connected = False

    def _at(idx: int) -> Any:
        return results[idx] if idx < len(results) else None

    active_now = _safe_int(_at(1))
    tg_subscribers = _safe_int(_at(2))
    all_visitors = _safe_int(_at(3))
    all_students = _safe_int(_at(4))
    all_pv = _safe_int(_at(5))
    all_logins = _safe_int(_at(6))
    all_views_map = _parse_redis_hash(_at(7))
    month_visitors = _safe_int(_at(8))
    month_students = _safe_int(_at(9))
    raw_recent_errors = _at(10)
    recent_errors: list[dict[str, Any]] = []
    if isinstance(raw_recent_errors, list):
        for item in raw_recent_errors[:MAX_RECENT_ERRORS]:
            if isinstance(item, dict):
                recent_errors.append(item)
            elif isinstance(item, str):
                try:
                    parsed_err = json.loads(item)
                    if isinstance(parsed_err, dict):
                        recent_errors.append(parsed_err)
                except json.JSONDecodeError:
                    continue

    range_views_map: dict[str, int] = {}
    error_routes_map: dict[str, int] = {}
    pages_map: dict[str, int] = {}

    # Parse live sessions hash and separate stale (>30m) tags for lazy HDEL
    raw_sessions_val = _at(11)
    sessions_kv: list[tuple[str, str]] = []
    if isinstance(raw_sessions_val, dict):
        sessions_kv = [(str(k), str(v)) for k, v in raw_sessions_val.items()]
    elif isinstance(raw_sessions_val, list):
        for idx in range(0, len(raw_sessions_val) - 1, 2):
            sessions_kv.append((str(raw_sessions_val[idx]), str(raw_sessions_val[idx + 1])))

    active_page_counts: dict[str, int] = {}
    recent_sessions: list[dict[str, Any]] = []
    stale_session_tags: list[str] = []

    for tag, raw_json in sessions_kv:
        try:
            sess = json.loads(raw_json)
            if not isinstance(sess, dict):
                stale_session_tags.append(tag)
                continue
            last_seen = _safe_int(sess.get("lastSeen"))
            age_s = max(0, ts - last_seen)
            if age_s > RECENT_SESSION_WINDOW_S:
                stale_session_tags.append(tag)
                continue
            cur = normalize_page(sess.get("current")) or "home"
            mode_val = normalize_mode(sess.get("mode"), cur)
            trail_val = sanitize_trail(sess.get("trail"), cur)
            if age_s <= ACTIVE_PAGE_WINDOW_S:
                active_page_counts[cur] = active_page_counts.get(cur, 0) + 1
            recent_sessions.append(
                {
                    "tag": str(sess.get("tag") or tag)[:4],
                    "mode": mode_val,
                    "current": cur,
                    "trail": trail_val,
                    "secondsAgo": age_s,
                    "isLive": age_s <= LIVE_DOT_WINDOW_S,
                    "homeOnly": mode_val == "student" and all(p in ("login", "home") for p in trail_val),
                    "_lastSeen": last_seen,
                }
            )
        except Exception:
            stale_session_tags.append(tag)

    recent_sessions.sort(key=lambda s: s["_lastSeen"], reverse=True)
    recent_sessions = [
        {k: v for k, v in s.items() if k != "_lastSeen"}
        for s in recent_sessions[:MAX_RECENT_SESSIONS]
    ]

    student_visitors = _safe_int(_at(12))
    explored_beyond_home = _safe_int(_at(13))
    depth_pct = (
        round(min(100.0, (explored_beyond_home / student_visitors) * 100), 1)
        if student_visitors > 0
        else 0.0
    )
    range_ok = range_timeout = range_unavail = range_err5xx = 0
    range_lat_sum = range_lat_count = 0

    today_payload: dict[str, Any] = {
        "date": today_str,
        "visitors": 0,
        "pageviews": 0,
        "uniqueStudents": 0,
        "logins": 0,
        "failedLogins": 0,
        "mobileViews": 0,
        "desktopViews": 0,
    }
    today_health = empty_health
    daily_series: list[dict[str, Any]] = []

    for i, d in enumerate(dates):
        base = global_len + i * per_day_len
        d_visitors = _safe_int(_at(base + 0))
        d_pv = _safe_int(_at(base + 1))
        d_students = _safe_int(_at(base + 2))
        d_logins = _safe_int(_at(base + 3))
        d_fail = _safe_int(_at(base + 4))
        d_views = _parse_redis_hash(_at(base + 5))
        d_device = _parse_redis_hash(_at(base + 6))
        d_api = _parse_redis_hash(_at(base + 7))
        d_err_routes = _parse_redis_hash(_at(base + 8))
        d_pages = _parse_redis_hash(_at(base + 9))

        for k, v in d_views.items():
            range_views_map[k] = range_views_map.get(k, 0) + v
        for k, v in d_err_routes.items():
            if v > 0:
                error_routes_map[k] = error_routes_map.get(k, 0) + v
        for k, v in d_pages.items():
            slug = normalize_page(k)
            if slug and v > 0:
                pages_map[slug] = pages_map.get(slug, 0) + v

        a_ok = d_api.get("ok", 0)
        a_timeout = d_api.get("timeout", 0)
        a_unavail = d_api.get("unavailable", 0)
        a_err5xx = d_api.get("err5xx", 0)
        a_lat_sum = d_api.get("latency_sum_ms", 0)
        a_lat_count = d_api.get("latency_count", 0)

        range_ok += a_ok
        range_timeout += a_timeout
        range_unavail += a_unavail
        range_err5xx += a_err5xx
        range_lat_sum += a_lat_sum
        range_lat_count += a_lat_count

        d_errors = a_timeout + a_unavail + a_err5xx
        d_avg_lat = round(a_lat_sum / a_lat_count, 1) if a_lat_count > 0 else 0.0

        daily_series.append(
            {
                "date": d,
                "label": _format_day_label(d),
                "visitors": d_visitors,
                "pageviews": d_pv,
                "uniqueStudents": d_students,
                "logins": d_logins,
                "apiOk": a_ok,
                "apiErrors": d_errors,
                "avgLatencyMs": d_avg_lat,
            }
        )

        if d == today_str:
            today_payload = {
                "date": today_str,
                "visitors": d_visitors,
                "pageviews": d_pv,
                "uniqueStudents": d_students,
                "logins": d_logins,
                "failedLogins": d_fail,
                "mobileViews": d_device.get("mobile", 0),
                "desktopViews": d_device.get("desktop", 0),
            }
            today_health = _compute_health_summary(
                a_ok, a_timeout, a_unavail, a_err5xx, a_lat_sum, a_lat_count
            )

    range_health = _compute_health_summary(
        range_ok, range_timeout, range_unavail, range_err5xx, range_lat_sum, range_lat_count
    )

    return {
        "activeNow": active_now,
        "today": today_payload,
        "thisMonth": {
            "month": month_str,
            "visitors": month_visitors,
            "uniqueStudents": month_students,
        },
        "allTime": {
            "visitors": all_visitors,
            "pageviews": all_pv,
            "uniqueStudents": all_students,
            "logins": all_logins,
            "telegramSubscribers": tg_subscribers,
        },
        "dailySeries": daily_series,
        "featureBreakdown": _build_feature_breakdown(range_views_map),
        "allTimeFeatures": _build_feature_breakdown(all_views_map),
        "upstreamHealth": {
            "today": today_health,
            "range": range_health,
        },
        "recentErrors": recent_errors,
        "errorRoutes": sorted(
            [{"path": p, "count": c} for p, c in error_routes_map.items() if c > 0],
            key=lambda r: (-r["count"], r["path"]),
        ),
        "activePages": sorted(
            [{"page": p, "count": c} for p, c in active_page_counts.items() if c > 0],
            key=lambda r: (-r["count"], r["page"]),
        ),
        "recentSessions": recent_sessions,
        "staleSessionTags": stale_session_tags,
        "pagePopularity": [
            {"page": row["view"], "count": row["count"], "sharePct": row["sharePct"]}
            for row in _build_feature_breakdown(pages_map)
        ],
        "explorationDepth": {
            "studentVisitors": student_visitors,
            "exploredBeyondHome": explored_beyond_home,
            "pct": depth_pct,
        },
        "days": safe_days,
        "redisConnected": redis_connected,
        "generatedAt": generated_at,
    }
