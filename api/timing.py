from __future__ import annotations

import contextvars
from typing import Optional

# Zero-PII per-request duration accumulators (milliseconds) for Server-Timing header.
_KLERP_MS: contextvars.ContextVar[Optional[list[float]]] = contextvars.ContextVar("st_klerp_ms", default=None)
_REDIS_MS: contextvars.ContextVar[Optional[list[float]]] = contextvars.ContextVar("st_redis_ms", default=None)
_PARSE_MS: contextvars.ContextVar[Optional[list[float]]] = contextvars.ContextVar("st_parse_ms", default=None)


def start_timing() -> tuple[contextvars.Token, contextvars.Token, contextvars.Token]:
    return (
        _KLERP_MS.set([0.0]),
        _REDIS_MS.set([0.0]),
        _PARSE_MS.set([0.0]),
    )


def reset_timing(tokens: tuple[contextvars.Token, contextvars.Token, contextvars.Token]) -> None:
    _KLERP_MS.reset(tokens[0])
    _REDIS_MS.reset(tokens[1])
    _PARSE_MS.reset(tokens[2])


def add_klerp_ms(ms: float) -> None:
    bucket = _KLERP_MS.get()
    if bucket is not None and ms > 0:
        bucket[0] += ms


def add_redis_ms(ms: float) -> None:
    bucket = _REDIS_MS.get()
    if bucket is not None and ms > 0:
        bucket[0] += ms


def add_parse_ms(ms: float) -> None:
    bucket = _PARSE_MS.get()
    if bucket is not None and ms > 0:
        bucket[0] += ms


def format_server_timing(total_ms: float) -> str:
    parts: list[str] = []
    kb = _KLERP_MS.get()
    rb = _REDIS_MS.get()
    pb = _PARSE_MS.get()
    if kb and kb[0] > 0:
        parts.append(f"klerp;dur={round(kb[0], 1)}")
    if rb and rb[0] > 0:
        parts.append(f"redis;dur={round(rb[0], 1)}")
    if pb and pb[0] > 0:
        parts.append(f"parse;dur={round(pb[0], 1)}")
    parts.append(f"app;dur={round(total_ms, 2)}")
    parts.append(f"total;dur={round(total_ms, 1)}")
    return ", ".join(parts)
