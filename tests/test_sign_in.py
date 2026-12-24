"""Staying signed in: the cookies, their renewal, and signing in again when the ERP ends a session."""
import asyncio
import json
import time

import httpx
import pytest
from cryptography.fernet import Fernet
from fastapi import HTTPException
from fastapi.testclient import TestClient
from starlette.requests import Request
from starlette.responses import Response

import api.auth as auth
import api.index as api_index

UID = "2400000001"
LOGIN_HTML = '<form><input name="LoginForm[username]"><input name="_csrf" value="x"></form>'


def cookie_headers(response) -> dict[str, str]:
    return {c.split("=", 1)[0]: c for c in response.headers.get_list("set-cookie")}


def token_from_the_past(payload: dict, hours: float) -> str:
    raw = json.dumps(payload).encode()
    return auth._FERNET.encrypt_at_time(raw, int(time.time() - hours * 3600)).decode()


def make_client(cookies: dict[str, str]) -> auth.KLERPClient:
    header = "; ".join(f"{k}={v}" for k, v in cookies.items()).encode()
    request = Request({"type": "http", "path": "/", "headers": [(b"cookie", header)], "scheme": "http",
                       "server": ("testserver", 80)})
    return auth.KLERPClient(request, Response())


def use_fake_erp(monkeypatch, handler) -> None:
    """Answer every ERP request from `handler` instead of the network."""
    real_client = httpx.AsyncClient

    def build(**kwargs):
        kwargs.pop("limits", None)
        return real_client(transport=httpx.MockTransport(handler), **kwargs)

    monkeypatch.setattr(auth.httpx, "AsyncClient", build)


# --- The key that protects the cookies -------------------------------------------------


def test_any_secret_text_works_as_a_key():
    first = auth._fernet_from_secret("a long passphrase, not a Fernet key")
    second = auth._fernet_from_secret("a long passphrase, not a Fernet key")
    assert second.decrypt(first.encrypt(b"hello")) == b"hello"


def test_local_key_survives_a_restart(tmp_path):
    path = tmp_path / "keys" / "secret.key"
    first = auth._read_or_create_local_key(path)
    second = auth._read_or_create_local_key(path)
    assert second.decrypt(first.encrypt(b"hello")) == b"hello"


def test_damaged_local_key_is_replaced(tmp_path):
    path = tmp_path / "secret.key"
    path.write_text("not a key", encoding="utf-8")
    assert auth._read_or_create_local_key(path) is not None
    Fernet(path.read_text(encoding="utf-8").encode())


def test_example_key_is_never_used(monkeypatch, tmp_path):
    monkeypatch.setenv("EASYKLERP_SECRET_KEY", "replace-with-your-fernet-key")
    monkeypatch.setenv("VERCEL", "1")
    _, source = auth._load_session_cipher()
    assert source == "temporary"


# --- Cookies ---------------------------------------------------------------------------


def sign_in(monkeypatch, **body):
    async def fake_login(**kwargs):
        return {"PHPSESSID": "fresh"}

    monkeypatch.setattr(auth, "perform_klerp_login", fake_login)
    client = TestClient(api_index.app)
    return client.post(
        "/api/auth/login",
        json={"username": UID, "password": "not-a-real-password", "auto_solve_captcha": True, **body},
    )


def test_keep_me_signed_in_outlives_the_browser(monkeypatch):
    res = sign_in(monkeypatch, remember_me=True)
    assert res.status_code == 200
    cookies = cookie_headers(res)
    for name in (auth.COOKIE_SESSION, auth.COOKIE_CREDS):
        assert f"Max-Age={auth.REMEMBER_MAX_AGE}" in cookies[name]
        assert "HttpOnly" in cookies[name]


def test_without_it_the_browser_forgets_on_close(monkeypatch):
    res = sign_in(monkeypatch, remember_me=False)
    cookies = cookie_headers(res)
    assert "Max-Age" not in cookies[auth.COOKIE_SESSION]
    assert "Max-Age=0" in cookies[auth.COOKIE_CREDS]


def test_a_visit_renews_an_old_sign_in(signed_in_cookies):
    payload = auth.decrypt_payload(signed_in_cookies[auth.COOKIE_SESSION])
    client = TestClient(api_index.app)
    client.cookies.set(auth.COOKIE_SESSION, token_from_the_past(payload, hours=13))
    client.cookies.set(auth.COOKIE_CREDS, signed_in_cookies[auth.COOKIE_CREDS])
    res = client.get("/api/auth/status")
    assert res.json()["authenticated"] is True
    assert res.json()["remembered_username"] == UID
    assert {auth.COOKIE_SESSION, auth.COOKIE_CREDS} <= cookie_headers(res).keys()


def test_a_recent_sign_in_is_left_alone(signed_in_cookies):
    client = TestClient(api_index.app, cookies=signed_in_cookies)
    assert cookie_headers(client.get("/api/auth/status")) == {}


def test_a_visit_does_not_extend_a_sign_in_that_should_end():
    client = TestClient(api_index.app)
    session = {"cookies": {"PHPSESSID": "a"}, "username": UID, "remember": False}
    client.cookies.set(auth.COOKIE_SESSION, token_from_the_past(session, hours=20))
    res = client.get("/api/auth/status")
    assert res.json()["authenticated"] is True
    assert cookie_headers(res) == {}


def test_sign_out_removes_every_cookie(signed_in_cookies):
    client = TestClient(api_index.app, cookies=signed_in_cookies)
    cookies = cookie_headers(client.post("/api/auth/logout"))
    assert all("Max-Age=0" in cookies[name] for name in signed_in_cookies)


def test_remembered_details_need_only_the_captcha(monkeypatch, signed_in_cookies):
    seen = {}

    async def fake_login(**kwargs):
        seen.update(kwargs)
        return {"PHPSESSID": "fresh"}

    monkeypatch.setattr(auth, "perform_klerp_login", fake_login)
    client = TestClient(api_index.app, cookies=signed_in_cookies)
    client.cookies.set(auth.COOKIE_PREAUTH, auth.encrypt_payload({"csrf": "c", "cookies": {}}))
    res = client.post("/api/auth/login", json={"use_remembered": True, "captcha": "abcd"})
    assert res.status_code == 200
    assert (seen["username"], seen["captcha"], seen["auto_solve"]) == (UID, "abcd", False)


def test_an_expired_captcha_is_explained():
    client = TestClient(api_index.app)
    res = client.post("/api/auth/login", json={"username": UID, "password": "x", "captcha": "abcd"})
    assert res.status_code == 400
    assert "expired" in res.json()["detail"]


# --- Signing in again when the ERP ends the session --------------------------------------


@pytest.mark.anyio
async def test_parallel_requests_sign_in_once_and_all_finish(monkeypatch, signed_in_cookies):
    logins = 0

    async def fake_login(**kwargs):
        nonlocal logins
        logins += 1
        await asyncio.sleep(0.02)
        return {"PHPSESSID": "fresh"}

    async def erp(request: httpx.Request) -> httpx.Response:
        page = request.url.params["r"]
        # Some answers arrive after another request has already renewed the session.
        await asyncio.sleep(0.05 if page in ("b", "d") else 0.001)
        if "PHPSESSID=fresh" in request.headers.get("cookie", ""):
            return httpx.Response(200, text=f"<p>page {page}</p>")
        return httpx.Response(200, text=LOGIN_HTML)

    monkeypatch.setattr(auth, "perform_klerp_login", fake_login)
    use_fake_erp(monkeypatch, erp)
    client = make_client(signed_in_cookies)
    pages = await asyncio.gather(*[client.get(f"index.php?r={p}") for p in "abcde"])
    await client.close()

    assert [p.text for p in pages] == [f"<p>page {p}</p>" for p in "abcde"]
    assert logins == 1
    assert client.relogged is True


@pytest.mark.anyio
async def test_a_form_is_sent_again_with_a_new_token(monkeypatch, signed_in_cookies):
    sent = []

    async def fake_login(**kwargs):
        return {"PHPSESSID": "fresh"}

    def erp(request: httpx.Request) -> httpx.Response:
        if "PHPSESSID=fresh" not in request.headers.get("cookie", ""):
            return httpx.Response(200, text=LOGIN_HTML)
        if request.method == "GET":
            return httpx.Response(200, text='<input name="_csrf" value="new">')
        sent.append(request.content.decode())
        return httpx.Response(200, text="<p>rows</p>")

    monkeypatch.setattr(auth, "perform_klerp_login", fake_login)
    use_fake_erp(monkeypatch, erp)
    client = make_client(signed_in_cookies)
    res = await client.post("index.php?r=list", data={"_csrf": "old", "year": "29"})
    await client.close()
    assert res.text == "<p>rows</p>"
    assert sent == ["_csrf=new&year=29"]


@pytest.mark.anyio
async def test_a_dropped_connection_is_tried_again(monkeypatch, signed_in_cookies):
    calls = 0

    def erp(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        if calls == 1:
            raise httpx.RemoteProtocolError("Server disconnected without sending a response.")
        return httpx.Response(200, text="<p>ok</p>")

    use_fake_erp(monkeypatch, erp)
    client = make_client(signed_in_cookies)
    assert (await client.get("index.php?r=a")).text == "<p>ok</p>"
    await client.close()


@pytest.mark.anyio
async def test_one_broken_page_does_not_mark_the_erp_as_down(monkeypatch, signed_in_cookies):
    use_fake_erp(monkeypatch, lambda request: httpx.Response(500, text="error"))
    client = make_client(signed_in_cookies)
    for _ in range(4):
        with pytest.raises(auth.KlerpUnavailableError) as err:
            await client.get("index.php?r=a")
        assert err.value.upstream_status == 500
    await client.close()
    assert auth.is_circuit_open()[0] is False


@pytest.mark.anyio
async def test_no_remembered_details_means_sign_in_again(monkeypatch, signed_in_cookies):
    use_fake_erp(monkeypatch, lambda request: httpx.Response(200, text=LOGIN_HTML))
    client = make_client({auth.COOKIE_SESSION: signed_in_cookies[auth.COOKIE_SESSION]})
    with pytest.raises(HTTPException) as err:
        await client.get("index.php?r=a")
    await client.close()
    assert err.value.status_code == 401


def test_the_renewed_sign_in_is_saved_even_when_the_page_fails(monkeypatch, signed_in_cookies):
    async def fake_login(**kwargs):
        return {"PHPSESSID": "fresh"}

    def erp(request: httpx.Request) -> httpx.Response:
        fresh = "PHPSESSID=fresh" in request.headers.get("cookie", "")
        return httpx.Response(500 if fresh else 200, text="error" if fresh else LOGIN_HTML)

    monkeypatch.setattr(auth, "perform_klerp_login", fake_login)
    use_fake_erp(monkeypatch, erp)
    res = TestClient(api_index.app, cookies=signed_in_cookies).get("/api/cgpa?refresh=true")
    assert res.status_code == 502
    assert res.json()["error_code"] == "KLERP_PAGE_ERROR"
    saved = cookie_headers(res)[auth.COOKIE_SESSION].split("=", 1)[1].split(";")[0].strip('"')
    assert auth.decrypt_payload(saved)["cookies"] == {"PHPSESSID": "fresh"}


def test_a_changed_password_stops_the_automatic_sign_in(monkeypatch, signed_in_cookies):
    async def fake_login(**kwargs):
        raise HTTPException(status_code=401, detail=auth.WRONG_CREDENTIALS)

    monkeypatch.setattr(auth, "perform_klerp_login", fake_login)
    use_fake_erp(monkeypatch, lambda request: httpx.Response(200, text=LOGIN_HTML))
    res = TestClient(api_index.app, cookies=signed_in_cookies).get("/api/cgpa?refresh=true")
    assert res.status_code == 401
    assert "Max-Age=0" in cookie_headers(res)[auth.COOKIE_CREDS]


@pytest.mark.parametrize(
    "url",
    [
        "https://example.com/steal",
        "https://newerp.kluniversity.in.example.com/",
        "https://newerp.kluniversity.in@example.com/",
        "http://127.0.0.1:8000/",
    ],
)
def test_the_erp_session_is_never_sent_to_another_site(monkeypatch, signed_in_cookies, url):
    called = []

    def erp(request: httpx.Request) -> httpx.Response:
        called.append(str(request.url))
        return httpx.Response(200, text="")

    use_fake_erp(monkeypatch, erp)
    res = TestClient(api_index.app, cookies=signed_in_cookies).get(
        "/api/courses/handout", params={"url": url, "refresh": "true"}
    )
    assert res.status_code == 400
    assert called == []
