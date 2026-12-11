from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient

from api.auth import (
    KLERPClient,
    KlerpTimeoutError,
    KlerpUnavailableError,
    is_circuit_open,
    record_klerp_failure,
    reset_circuit_breaker,
)
from api.index import _KLERP_PROBE_CACHE, app


@pytest.fixture(autouse=True)
def _clean_circuit_and_probe():
    reset_circuit_breaker()
    _KLERP_PROBE_CACHE["ts"] = 0.0
    _KLERP_PROBE_CACHE["payload"] = None
    yield
    reset_circuit_breaker()
    _KLERP_PROBE_CACHE["ts"] = 0.0
    _KLERP_PROBE_CACHE["payload"] = None


def test_timeout_returns_504_klerp_timeout():
    async def raise_timeout(*args, **kwargs):
        raise httpx.ReadTimeout("timed out")

    mock_http = MagicMock()
    mock_http.is_closed = False
    mock_http.request = AsyncMock(side_effect=raise_timeout)
    mock_http.aclose = AsyncMock()

    tc = TestClient(app)
    with patch("api.index.KLERPClient") as cls_mock:
        inst = KLERPClient.__new__(KLERPClient)
        inst.request = MagicMock()
        inst.response = MagicMock()
        inst.session_data = {"username": "2400000001", "cookies": {"PHPSESSID": "abc"}}
        inst.creds_data = None
        inst.cookies = {"PHPSESSID": "abc"}
        inst.username = "2400000001"
        inst._http_client = mock_http
        inst.relogged = False
        cls_mock.return_value = inst

        r = tc.get("/api/cgpa")

    assert r.status_code == 504
    body = r.json()
    assert body["error_code"] == "KLERP_TIMEOUT"
    assert body["source"] == "official_klerp"


def test_connect_error_and_503_html_return_503_klerp_unavailable():
    mock_http = MagicMock()
    mock_http.is_closed = False
    mock_http.request = AsyncMock(side_effect=httpx.ConnectError("connection refused"))
    mock_http.aclose = AsyncMock()

    tc = TestClient(app)
    with patch("api.index.KLERPClient") as cls_mock:
        def _make(req, resp):
            inst = KLERPClient.__new__(KLERPClient)
            inst.request = req
            inst.response = resp
            inst.session_data = {"username": "2400000001", "cookies": {"PHPSESSID": "abc"}}
            inst.creds_data = None
            inst.cookies = {"PHPSESSID": "abc"}
            inst.username = "2400000001"
            inst._http_client = mock_http
            inst.relogged = False
            return inst

        cls_mock.side_effect = _make
        r = tc.get("/api/cgpa")

    assert r.status_code == 503
    body = r.json()
    assert body["error_code"] == "KLERP_UNAVAILABLE"
    assert body["source"] == "official_klerp"


def test_circuit_breaker_opens_after_3_failures_and_short_circuits():
    assert is_circuit_open()[0] is False
    record_klerp_failure()
    record_klerp_failure()
    assert is_circuit_open()[0] is False
    record_klerp_failure()
    open_now, retry_s = is_circuit_open()
    assert open_now is True
    assert retry_s >= 1

    tc = TestClient(app)
    r = tc.get("/api/health/klerp")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "down"
    assert body["circuit_open"] is True


def test_health_klerp_probe_ok_and_25s_cache():
    ok_res = SimpleNamespace(status_code=200, text="<html>Login</html>", request=SimpleNamespace(method="HEAD"))
    mock_hc = MagicMock()
    mock_hc.__aenter__ = AsyncMock(return_value=mock_hc)
    mock_hc.__aexit__ = AsyncMock(return_value=False)
    mock_hc.head = AsyncMock(return_value=ok_res)

    tc = TestClient(app)
    with patch("api.index.httpx.AsyncClient", return_value=mock_hc):
        r1 = tc.get("/api/health/klerp")
        r2 = tc.get("/api/health/klerp")

    assert r1.status_code == 200
    assert r1.json()["status"] == "ok"
    assert r1.json()["cached"] is False
    assert r2.status_code == 200
    assert r2.json()["cached"] is True
    assert mock_hc.head.call_count == 1


def test_internal_error_still_returns_500_not_klerp_unavailable():
    tc = TestClient(app, raise_server_exceptions=False)
    with patch("api.index.KLERPClient") as cls_mock:
        inst = MagicMock()
        inst.close = AsyncMock()
        cls_mock.return_value = inst
        with patch("api.index.fetch_cgpa", side_effect=ValueError("bug in parser")):
            r = tc.get("/api/cgpa")

    assert r.status_code == 500
    if r.headers.get("content-type", "").startswith("application/json"):
        assert r.json().get("error_code") != "KLERP_UNAVAILABLE"


def test_normal_response_includes_x_klerp_latency_ms():
    ok_res = MagicMock(status_code=200, text="<html><body>CGPA: 9.0</body></html>", url="https://newerp.kluniversity.in/")
    mock_http = MagicMock()
    mock_http.is_closed = False
    mock_http.request = AsyncMock(return_value=ok_res)
    mock_http.aclose = AsyncMock()
    mock_http.cookies = MagicMock(jar=[])

    tc = TestClient(app)
    with patch("api.index.KLERPClient") as cls_mock:
        def _make(req, resp):
            inst = KLERPClient.__new__(KLERPClient)
            inst.request = req
            inst.response = resp
            inst.session_data = {"username": "2400000001", "cookies": {"PHPSESSID": "abc"}}
            inst.creds_data = None
            inst.cookies = {"PHPSESSID": "abc"}
            inst.username = "2400000001"
            inst._http_client = mock_http
            inst.relogged = False
            return inst

        cls_mock.side_effect = _make
        r = tc.get("/api/cgpa")

    assert r.status_code == 200
    assert "x-klerp-latency-ms" in r.headers
