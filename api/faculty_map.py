from __future__ import annotations

import logging
import os
import re
import time
from typing import Any

from api.http_pool import get_redis_http
from api.timing import add_redis_ms

logger = logging.getLogger(__name__)

FACULTY_MAP_PREFIX = "easyklerp:faculty_map:v1"
FACULTY_MAP_TTL_S = 2_592_000  # 30 days
FACULTY_REDIS_TIMEOUT_S = 1.5

_SECTION_SPLIT_RE = re.compile(
    r"^(S\s*[-–]?\s*\d{1,3}[A-Z]?)(?:\s*[-–/\s]\s*\(?\s*([A-Z0-9]{1,4})\s*\)?)?$",
    re.IGNORECASE,
)


def _get_redis_credentials() -> tuple[str, str]:
    url = (
        os.getenv("UPSTASH_REDIS_REST_URL", "").strip()
        or os.getenv("KV_REST_API_URL", "").strip()
    ).rstrip("/")
    token = (
        os.getenv("UPSTASH_REDIS_REST_TOKEN", "").strip()
        or os.getenv("KV_REST_API_TOKEN", "").strip()
    )
    return url, token


def normalize_section_token(raw: str) -> str:
    """Normalize a section token like 'S51' or 's-51' -> 'S-51', 'S-51-c' -> 'S-51-C'."""
    text = re.sub(r"\s+", " ", (raw or "").strip()).upper()
    if not text:
        return ""
    m_main = re.match(r"^S\s*[-–]?\s*(\d{1,3}[A-Z]?)(.*)$", text)
    if not m_main:
        return text
    num = m_main.group(1)
    rest = re.sub(r"^[\s\-–/()]+|[\s()]+$", "", m_main.group(2))
    return f"S-{num}-{rest}" if rest else f"S-{num}"


def parse_attendance_section(raw: str) -> tuple[str, str, str]:
    """
    Parse an Attendance Register section cell into (full_section, main_section, assoc_section).
    Examples:
      'S-50-MA' -> ('S-50-MA', 'S-50', 'MA')
      'S-50-B'  -> ('S-50-B', 'S-50', 'B')
      'S-51-C'  -> ('S-51-C', 'S-51', 'C')
      'S-51'    -> ('S-51', 'S-51', '')
    """
    norm = normalize_section_token(raw)
    if not norm:
        return "", "", ""
    m = _SECTION_SPLIT_RE.match(norm)
    if m:
        main = normalize_section_token(m.group(1))
        assoc = (m.group(2) or "").strip().upper()
        full = f"{main}-{assoc}" if assoc else main
        return full, main, assoc
    parts = norm.split("-", 2)
    if len(parts) >= 3 and parts[0] == "S":
        main = f"S-{parts[1]}"
        assoc = parts[2].strip().upper()
        return f"{main}-{assoc}", main, assoc
    return norm, norm, ""


def _norm_segment(value: str) -> str:
    return re.sub(r"\s+", "_", (value or "").strip().upper())


def faculty_redis_key(year: str, sem: str, course_code: str, component: str, full_section: str) -> str:
    """
    Build a strictly zero-PII Redis key:
      easyklerp:faculty_map:v1:{year}:{sem}:{course_code}:{component}:{full_section}
    """
    return (
        f"{FACULTY_MAP_PREFIX}:"
        f"{_norm_segment(year)}:"
        f"{_norm_segment(sem)}:"
        f"{_norm_segment(course_code)}:"
        f"{_norm_segment(component)}:"
        f"{_norm_segment(full_section)}"
    )


async def batch_read_faculty_map(
    lookups: list[tuple[str, str, str, str, str]],
) -> dict[tuple[str, str, str, str, str], str]:
    """
    Single Upstash Redis /pipeline MGET for a batch of
    (year, sem, course_code, component, full_section) tuples.
    Fails open to {} on missing credentials, timeout, or error.
    """
    if not lookups:
        return {}
    url, token = _get_redis_credentials()
    if not url or not token:
        return {}

    unique = list(dict.fromkeys(
        (
            _norm_segment(y),
            _norm_segment(s),
            _norm_segment(c),
            _norm_segment(comp),
            _norm_segment(sec),
        )
        for y, s, c, comp, sec in lookups
        if y and s and c and comp and sec
    ))
    if not unique:
        return {}

    keys = [faculty_redis_key(*item) for item in unique]
    t0 = time.perf_counter()
    try:
        resp = await get_redis_http().post(
            f"{url}/pipeline",
            headers={"Authorization": f"Bearer {token}"},
            json=[["MGET", *keys]],
            timeout=FACULTY_REDIS_TIMEOUT_S,
        )
        add_redis_ms((time.perf_counter() - t0) * 1000)
        if resp.status_code != 200:
            return {}
        data = resp.json()
        if not isinstance(data, list) or not data:
            return {}
        values = data[0].get("result") if isinstance(data[0], dict) else None
        if not isinstance(values, list):
            return {}
        out: dict[tuple[str, str, str, str, str], str] = {}
        for item, val in zip(unique, values):
            if isinstance(val, str) and val.strip():
                out[item] = val.strip()
        return out
    except Exception as exc:
        logger.debug("faculty_map redis mget skipped: %r", exc)
        return {}


async def batch_write_faculty_map(
    entries: list[tuple[str, str, str, str, str, str]],
) -> None:
    """
    Single Upstash Redis /pipeline SET EX batch for
    (year, sem, course_code, component, full_section, faculty_name) tuples.
    Zero student PII; fails open silently on error/timeout.
    """
    if not entries:
        return
    url, token = _get_redis_credentials()
    if not url or not token:
        return

    commands: list[list[Any]] = []
    seen_keys: set[str] = set()
    for y, s, c, comp, sec, fac in entries:
        fac_clean = re.sub(r"\s+", " ", (fac or "").strip())
        if not (y and s and c and comp and sec and fac_clean):
            continue
        key = faculty_redis_key(y, s, c, comp, sec)
        if key in seen_keys:
            continue
        seen_keys.add(key)
        commands.append(["SET", key, fac_clean, "EX", FACULTY_MAP_TTL_S])

    if not commands:
        return

    t0 = time.perf_counter()
    try:
        await get_redis_http().post(
            f"{url}/pipeline",
            headers={"Authorization": f"Bearer {token}"},
            json=commands,
            timeout=FACULTY_REDIS_TIMEOUT_S,
        )
        add_redis_ms((time.perf_counter() - t0) * 1000)
    except Exception as exc:
        logger.debug("faculty_map redis write skipped: %r", exc)


async def hydrate_attendance_faculty_names(attendance: dict[str, Any]) -> None:
    """Attach cached Redis faculty_name to attendance components via one MGET (fail-open)."""
    subjects = attendance.get("subjects") or []
    lookups: list[tuple[str, str, str, str, str]] = []
    refs: list[tuple[dict[str, Any], tuple[str, str, str, str, str]]] = []
    for subj in subjects:
        code = subj.get("course_code") or ""
        year = subj.get("academic_year") or ""
        sem = subj.get("semester") or ""
        for comp in subj.get("components") or []:
            sec = comp.get("section") or ""
            ltps = comp.get("ltps") or ""
            if not (year and sem and code and ltps and sec):
                continue
            item = (
                _norm_segment(year),
                _norm_segment(sem),
                _norm_segment(code),
                _norm_segment(ltps),
                _norm_segment(sec),
            )
            lookups.append(item)
            refs.append((comp, item))

    if not lookups:
        return
    found = await batch_read_faculty_map(lookups)
    if not found:
        return
    for comp, item in refs:
        fac = found.get(item)
        if fac:
            comp["faculty_name"] = fac
