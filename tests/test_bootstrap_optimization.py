import base64
import pytest
from starlette.testclient import TestClient

from api.index import app
from api.scrapers.profile import (
    get_user_photo,
    parse_profile_summary,
    set_user_photo,
)


def test_profile_photo_decoupling():
    # Simulate KLERP profile HTML containing inline Base64 photo
    fake_png_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15c4"
    b64_str = base64.b64encode(fake_png_bytes).decode("ascii")
    html = f"""
    <html>
      <body>
        <div class="fs-5 fw-medium">
          <div>KARI CHIRU NAGA HASAN</div>
          <div>University ID: 2400040466</div>
        </div>
        <img src="data:image/png;base64,{b64_str}" />
        <table>
          <tr><td>Admission Date</td><td>01-07-2024</td></tr>
          <tr><td>Program</td><td>B.Tech ECE</td></tr>
        </table>
      </body>
    </html>
    """

    summary = parse_profile_summary(html, client_username="2400040466")
    # Verify photo_url is normalized to the binary proxy route, not the raw 1MB string
    assert summary["photo_url"] == "/api/profile/photo"
    assert summary["name"] == "KARI CHIRU NAGA HASAN"
    assert summary["university_id"] == "2400040466"

    # Verify cached photo bytes in memory
    photo = get_user_photo("2400040466")
    assert photo is not None
    mime, data = photo
    assert mime == "image/png"
    assert data == fake_png_bytes


def test_profile_photo_endpoint(monkeypatch):
    from api.scrapers.profile import get_user_photo
    import api.index as idx_mod

    fake_jpeg_a = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x01\x00`\x00`\x00\x00A"
    set_user_photo("2400040466", "image/jpeg", fake_jpeg_a)

    # Must NEVER leak User A's photo to User B via global "latest"
    assert get_user_photo("2400099999") is None
    assert get_user_photo("") is None

    class FakeClient:
        def __init__(self, request, response):
            self.username = "2400040466"

    monkeypatch.setattr(idx_mod, "KLERPClient", FakeClient)

    client = TestClient(app)
    for path in ("/api/profile/photo?uid=2400040466&v=1", "/api/photo?uid=2400040466&v=1"):
        res = client.get(path)
        assert res.status_code == 200
        assert res.headers["content-type"] == "image/jpeg"
        assert res.headers["cache-control"] == "private, no-store, no-cache, must-revalidate"
        assert res.headers["pragma"] == "no-cache"
        assert res.headers["expires"] == "0"
        assert "Cookie" in res.headers["vary"]
        assert res.content == fake_jpeg_a

    # Mismatched uid must be rejected with 403
    mismatch = client.get("/api/profile/photo?uid=2400099999&v=1")
    assert mismatch.status_code == 403


def test_server_timing_and_gzip_headers():
    client = TestClient(app)
    res = client.get("/api/health")
    assert res.status_code == 200
    assert "Server-Timing" in res.headers
    assert "app;dur=" in res.headers["Server-Timing"]
