from __future__ import annotations

import asyncio

from api.faculty_map import (
    batch_read_faculty_map,
    batch_write_faculty_map,
    faculty_redis_key,
    parse_attendance_section,
)


def test_parse_attendance_section_variants():
    assert parse_attendance_section("S-50-MA") == ("S-50-MA", "S-50", "MA")
    assert parse_attendance_section("S-50-B") == ("S-50-B", "S-50", "B")
    assert parse_attendance_section("S-51-C") == ("S-51-C", "S-51", "C")
    assert parse_attendance_section("S-51") == ("S-51", "S-51", "")
    assert parse_attendance_section("s51-b") == ("S-51-B", "S-51", "B")
    assert parse_attendance_section("") == ("", "", "")


def test_faculty_redis_key_zero_pii_and_normalized():
    key = faculty_redis_key("2026-2027", "Even Sem", "24ec07hf", "p", "s-51-c")
    assert key == "easyklerp:faculty_map:v1:2026-2027:EVEN_SEM:24EC07HF:P:S-51-C"
    assert "2400040261" not in key


def test_faculty_map_fails_open_when_redis_unavailable(monkeypatch):
    monkeypatch.delenv("UPSTASH_REDIS_REST_URL", raising=False)
    monkeypatch.delenv("KV_REST_API_URL", raising=False)
    monkeypatch.delenv("UPSTASH_REDIS_REST_TOKEN", raising=False)
    monkeypatch.delenv("KV_REST_API_TOKEN", raising=False)

    res = asyncio.run(batch_read_faculty_map([("2026-2027", "Even Sem", "24EC07HF", "P", "S-51-C")]))
    assert res == {}

    # Write path also silently fails open
    asyncio.run(batch_write_faculty_map([("2026-2027", "Even Sem", "24EC07HF", "P", "S-51-C", "Dr. Rao")]))
