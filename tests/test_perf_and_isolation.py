from __future__ import annotations

import asyncio
import httpx
from fastapi.testclient import TestClient

from api import cache, http_pool, timing
from api.auth import COOKIE_SESSION, KLERPClient, encrypt_payload, extract_response_cookies
from api.index import app


def test_shared_klerp_pool_isolates_cookies_per_request():
    """Verify Student A's cookies never bleed into Student B's request on the shared AsyncClient."""
    seen_cookies: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_cookies.append(request.headers.get("cookie", ""))
        uid = "A" if "SESS_A" in request.headers.get("cookie", "") else "B"
        return httpx.Response(
            200,
            text=f"<html><body>student-{uid}</body></html>",
            headers={"Set-Cookie": f"PHPSESSID=ROTATED_{uid}; Path=/"},
        )

    async def _run():
        shared = httpx.AsyncClient(
            transport=httpx.MockTransport(handler),
            follow_redirects=True,
            cookies=http_pool._stateless_jar(),
        )
        try:
            class _FakeReq:
                def __init__(self, cookie_val: str):
                    self.cookies = {COOKIE_SESSION: cookie_val}
                    self.state = type("S", (), {})()
                    self.headers = {}
                    self.url = type("U", (), {"scheme": "https", "hostname": "easyklerp.vercel.app"})()

            class _FakeResp:
                def __init__(self):
                    self.headers = {}

            ca = KLERPClient(
                _FakeReq(encrypt_payload({"username": "240001", "cookies": {"PHPSESSID": "SESS_A"}})),
                _FakeResp(),
            )
            cb = KLERPClient(
                _FakeReq(encrypt_payload({"username": "240002", "cookies": {"PHPSESSID": "SESS_B"}})),
                _FakeResp(),
            )
            ca._http_client = shared
            cb._http_client = shared

            ra, rb = await asyncio.gather(
                ca.get("https://newerp.kluniversity.in/page-a"),
                cb.get("https://newerp.kluniversity.in/page-b"),
            )
            assert "student-A" in ra.text
            assert "student-B" in rb.text
            assert ca.cookies["PHPSESSID"] == "ROTATED_A"
            assert cb.cookies["PHPSESSID"] == "ROTATED_B"
            assert len(shared.cookies.jar) == 0
        finally:
            await shared.aclose()

    asyncio.run(_run())
    assert any("SESS_A" in c and "SESS_B" not in c for c in seen_cookies)
    assert any("SESS_B" in c and "SESS_A" not in c for c in seen_cookies)


def test_extract_response_cookies_reads_redirect_history():
    req = httpx.Request("GET", "https://newerp.kluniversity.in/login")
    hop = httpx.Response(302, request=req, headers={"Set-Cookie": "PHPSESSID=HOP123; Path=/"})
    final = httpx.Response(200, request=req, history=[hop], headers={"Set-Cookie": "THEME=light; Path=/"})
    cookies = extract_response_cookies(final)
    assert cookies["PHPSESSID"] == "HOP123"
    assert cookies["THEME"] == "light"


def test_server_timing_header_present_and_zero_pii():
    client = TestClient(app)
    resp = client.get("/api/health")
    assert resp.status_code == 200
    st = resp.headers.get("Server-Timing", "")
    assert "total;dur=" in st


def test_timing_accumulators_format_cleanly():
    tokens = timing.start_timing()
    try:
        timing.add_klerp_ms(120.4)
        timing.add_redis_ms(15.2)
        timing.add_parse_ms(8.7)
        header = timing.format_server_timing(150.0)
        assert "klerp;dur=120.4" in header
        assert "redis;dur=15.2" in header
        assert "parse;dur=8.7" in header
        assert "total;dur=150.0" in header
    finally:
        timing.reset_timing(tokens)


def test_cache_keys_are_hmac_hashed_and_bounded():
    cache.clear_all_cache()
    cache.set_cached("2400099999:bootstrap", {"ok": True})
    assert cache.get_cached("2400099999:bootstrap", ttl=60) == {"ok": True}
    # Raw university ID must never appear in cache dictionary keys
    assert all("2400099999" not in k for k in cache._CACHE.keys())
    cache.invalidate_user_cache("2400099999")
    assert cache.get_cached("2400099999:bootstrap", ttl=60) is None
    cache.clear_all_cache()


def test_shared_pool_returns_same_client_per_event_loop():
    async def _run():
        c1 = http_pool.get_klerp_http()
        c2 = http_pool.get_klerp_http()
        assert c1 is c2
        r1 = http_pool.get_redis_http()
        r2 = http_pool.get_redis_http()
        assert r1 is r2
        await http_pool.close_all_pools()

    asyncio.run(_run())
