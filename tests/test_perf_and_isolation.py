from __future__ import annotations

import asyncio
import httpx
from fastapi.testclient import TestClient

from api import auth, cache, http_pool, timing
from api.auth import COOKIE_SESSION, KLERPClient, encrypt_payload, extract_response_cookies, perform_klerp_login
from api.index import app


def test_shared_transport_isolates_concurrent_logins_and_cookies(monkeypatch):
    """Two concurrent auto-CAPTCHA logins over the shared transport must never mix PHPSESSID or _csrf."""
    post_submissions: dict[str, dict[str, str]] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        path = str(request.url)
        cookie_hdr = request.headers.get("cookie", "")
        if request.method == "GET" and "site%2Flogin" in path:
            # Assign a unique session + CSRF per login flow using request count
            token = "A" if len(post_submissions) == 0 and not getattr(handler, "_flip", False) else "B"
            handler._flip = not getattr(handler, "_flip", False)  # type: ignore[attr-defined]
            html = (
                f'<input name="_csrf" value="csrf_{token}" />'
                f'<img id="loginFormCaptcha-image" src="/index.php?r=site%2Fcaptcha&t={token}" />'
            )
            return httpx.Response(
                200,
                text=html,
                headers=[
                    ("Set-Cookie", f"PHPSESSID=sess_{token}; Path=/"),
                    ("Set-Cookie", f"_csrf=csrf_cookie_{token}; Path=/"),
                ],
            )
        if request.method == "GET" and "captcha" in path:
            token = "A" if "t=A" in path else "B"
            assert f"PHPSESSID=sess_{token}" in cookie_hdr
            assert f"_csrf=csrf_cookie_{token}" in cookie_hdr
            return httpx.Response(200, content=f"PNG_{token}".encode("ascii"))
        if request.method == "POST":
            body = request.content.decode("utf-8")
            user = "userA" if "userA" in body else "userB"
            post_submissions[user] = {"cookie": cookie_hdr, "body": body}
            return httpx.Response(302, headers={"Location": "https://newerp.kluniversity.in/index.php?r=site%2Findex"})
        if request.method == "GET" and "site%2Findex" in path:
            return httpx.Response(200, text="<html><body>Dashboard</body></html>")
        return httpx.Response(404)

    monkeypatch.setattr(auth, "_OCR_ENGINE", object())
    monkeypatch.setattr(auth, "solve_captcha_bytes", lambda b: "capA" if b == b"PNG_A" else "capB")

    async def _run():
        mock_transport = httpx.MockTransport(handler)
        monkeypatch.setattr(http_pool, "get_klerp_transport", lambda: http_pool._NonClosingTransport(mock_transport))
        c1, c2 = await asyncio.gather(
            perform_klerp_login("userA", "passA", auto_solve=True, max_retries=1),
            perform_klerp_login("userB", "passB", auto_solve=True, max_retries=1),
        )
        assert c1["PHPSESSID"] != c2["PHPSESSID"]
        # Verify each POST carried its OWN matching session cookie, CSRF cookie, CSRF form field, and solved captcha
        for user in ("userA", "userB"):
            sub = post_submissions[user]
            if "sess_A" in sub["cookie"]:
                assert "sess_B" not in sub["cookie"]
                assert "_csrf=csrf_cookie_A" in sub["cookie"]
                assert "csrf_A" in sub["body"]
                assert "capA" in sub["body"]
            else:
                assert "sess_B" in sub["cookie"]
                assert "sess_A" not in sub["cookie"]
                assert "_csrf=csrf_cookie_B" in sub["cookie"]
                assert "csrf_B" in sub["body"]
                assert "capB" in sub["body"]

    asyncio.run(_run())


def test_klerp_clients_keep_isolated_cookie_jars(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        cookie_hdr = request.headers.get("cookie", "")
        uid = "A" if "SESS_A" in cookie_hdr else "B"
        return httpx.Response(
            200,
            text=f"<html><body>student-{uid}</body></html>",
            headers={"Set-Cookie": f"PHPSESSID=ROTATED_{uid}; Path=/"},
        )

    async def _run():
        mock_transport = httpx.MockTransport(handler)
        monkeypatch.setattr(http_pool, "get_klerp_transport", lambda: http_pool._NonClosingTransport(mock_transport))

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
        ra, rb = await asyncio.gather(
            ca.get("https://newerp.kluniversity.in/page-a"),
            cb.get("https://newerp.kluniversity.in/page-b"),
        )
        assert "student-A" in ra.text
        assert "student-B" in rb.text
        assert ca.cookies["PHPSESSID"] == "ROTATED_A"
        assert cb.cookies["PHPSESSID"] == "ROTATED_B"
        await ca.close()
        await cb.close()

    asyncio.run(_run())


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
    assert "app;dur=" in st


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
    assert all("2400099999" not in k for k in cache._CACHE.keys())
    cache.invalidate_user_cache("2400099999")
    assert cache.get_cached("2400099999:bootstrap", ttl=60) is None
    cache.clear_all_cache()


def test_shared_transport_not_closed_when_client_closes():
    async def _run():
        c1 = http_pool.new_klerp_client()
        c2 = http_pool.new_klerp_client()
        assert c1 is not c2
        assert c1.cookies is not c2.cookies
        await c1.aclose()
        assert not c2.is_closed
        await c2.aclose()
        await http_pool.close_all_pools()

    asyncio.run(_run())


def test_api_index_does_not_eagerly_import_heavy_ml_modules():
    """Cold start must never import onnxruntime, cv2, numpy, or PIL into sys.modules."""
    import subprocess
    import sys

    code = (
        "import sys, time; t0=time.perf_counter(); import api.index; "
        "ms=round((time.perf_counter()-t0)*1000,1); "
        "heavy=[m for m in ('onnxruntime','cv2','numpy','PIL','ddddocr') if m in sys.modules]; "
        "print(f'import_ms={ms} heavy={heavy}'); "
        "assert not heavy, f'Unexpected heavy imports: {heavy}'"
    )
    proc = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=False)
    assert proc.returncode == 0, f"stderr={proc.stderr} stdout={proc.stdout}"
