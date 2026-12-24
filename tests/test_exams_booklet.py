import base64
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
from fastapi.testclient import TestClient

from api.index import app


def _make_mock_client(get_side_effect):
    client = MagicMock()
    client.get = AsyncMock(side_effect=get_side_effect)
    client.close = AsyncMock()
    return client


def test_booklet_valid_standard_and_urlsafe_b64():
    target_url = "/index.php?r=studentinfo/studentendexamresult/view&id=123+45"
    std_b64 = base64.b64encode(target_url.encode("utf-8")).decode("ascii")
    urlsafe_no_pad = base64.urlsafe_b64encode(target_url.encode("utf-8")).decode("ascii").rstrip("=")

    html = "<html><body><div>Course: 24CS01</div></body></html>"
    fake_res = MagicMock(status_code=200, text=html, content=b"", headers={})

    tc = TestClient(app)
    for b64_val in (std_b64, urlsafe_no_pad):
        with patch("api.index.KLERPClient", return_value=_make_mock_client([fake_res])):
            r = tc.get("/api/exams/booklet", params={"b64": b64_val})
        assert r.status_code == 200
        assert r.headers.get("cache-control") == "private, no-store"


def test_booklet_malformed_b64_returns_400():
    tc = TestClient(app)
    r = tc.get("/api/exams/booklet", params={"b64": "%%%invalid-base64%%%"})
    assert r.status_code == 400


def test_booklet_ssrf_external_url_returns_400():
    evil_b64 = base64.urlsafe_b64encode(b"https://evil.example.com/steal").decode("ascii").rstrip("=")
    tc = TestClient(app)
    r = tc.get("/api/exams/booklet", params={"b64": evil_b64})
    assert r.status_code == 400


def test_booklet_timeout_is_reported_as_a_timeout():
    target_b64 = base64.urlsafe_b64encode(b"/index.php?r=test/booklet").decode("ascii").rstrip("=")
    tc = TestClient(app)
    with patch(
        "api.index.KLERPClient",
        return_value=_make_mock_client(httpx.ReadTimeout("KLERP timed out")),
    ):
        r = tc.get("/api/exams/booklet", params={"b64": target_b64})
    assert r.status_code == 504
    assert r.json()["error_code"] == "KLERP_TIMEOUT"
