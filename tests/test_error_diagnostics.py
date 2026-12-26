from __future__ import annotations

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from api.admin.auth import ADMIN_COOKIE_NAME, create_admin_token
from api.analytics.store import (
    ERRORS_RECENT_KEY,
    ist_day_str,
    scrub_error_message,
    set_analytics_store_override,
)
from api.index import app
from api.scrapers import ensure_authenticated_html
from api.scrapers.attendance import parse_attendance_table
from api.scrapers.cgpa import parse_cgpa_pages
from api.scrapers.exams import (
    parse_answer_scripts_table,
    parse_end_results_table,
    parse_seating_table,
)
from api.scrapers.fees import parse_dues_summary, parse_fee_structure
from api.scrapers.hallticket import parse_hallticket_response
from api.scrapers.library import parse_library_fines, parse_library_html, parse_nodue_html
from api.scrapers.profile import parse_profile_summary
from api.scrapers.timetable import parse_timetable_html
from tests.test_admin_analytics import FakeUpstashPipelineStore


@pytest.fixture()
def fake_diag_store():
    store = FakeUpstashPipelineStore()
    set_analytics_store_override(store)
    yield store
    set_analytics_store_override(None)


@pytest.fixture()
def admin_env(monkeypatch):
    monkeypatch.setenv("ADMIN_SECRET", "super-secret-admin-pass-12345")
    monkeypatch.setenv("EASYKLERP_SECRET_KEY", "test-fernet-base-secret-key")


def test_ensure_authenticated_html_raises_401_on_mid_session_logout():
    login_html = """
    <html><body>
      <form><input id="loginFormUserNameID" name="LoginForm[username]" /></form>
    </body></html>
    """
    with pytest.raises(HTTPException) as exc_info:
        ensure_authenticated_html(login_html, "https://newerp.kluniversity.in/index.php")
    assert exc_info.value.status_code == 401


def test_all_parsers_survive_empty_short_rows_and_malformed_numbers():
    bad_htmls = [
        "",
        "<html><body></body></html>",
        "<table><tr><td>NA</td></tr><tr><td>-</td><td></td></tr></table>",
    ]
    for html in bad_htmls:
        assert isinstance(parse_attendance_table(html), dict)
        assert isinstance(parse_timetable_html(html), dict)
        assert isinstance(parse_cgpa_pages([html]), dict)
        assert isinstance(parse_end_results_table(html), list)
        assert isinstance(parse_seating_table(html), list)
        assert isinstance(parse_answer_scripts_table(html), list)
        assert isinstance(parse_fee_structure(html), list)
        assert isinstance(parse_dues_summary(html), dict)
        assert isinstance(parse_library_html(html), dict)
        assert isinstance(parse_library_fines(html), float)
        assert isinstance(parse_nodue_html(html), list)
        assert isinstance(parse_hallticket_response(200, html), dict)
        assert isinstance(parse_profile_summary(html, "2400040466"), dict)


def test_scrub_error_message_removes_pii_and_truncates():
    raw = "Failed for 2400040466 user@kluniversity.in at /api/exams?token=secret123 " + ("x" * 200)
    scrubbed = scrub_error_message(raw)
    assert "2400040466" not in scrubbed
    assert "[id]" in scrubbed
    assert "user@kluniversity.in" not in scrubbed
    assert "[email]" in scrubbed
    assert "token=secret123" not in scrubbed
    assert len(scrubbed) <= 160


def test_5xx_diagnostics_captures_unhandled_500_excludes_503_504_and_clears(
    admin_env, fake_diag_store
):
    from unittest.mock import AsyncMock, patch

    from api.auth import KlerpTimeoutError, KlerpUnavailableError

    today = ist_day_str()
    client = TestClient(app, raise_server_exceptions=False)

    # 1) Unhandled 500 with PII in message -> captured & scrubbed
    with (
        patch("api.index.KLERPClient"),
        patch("api.index.get_cached", return_value=None),
        patch(
            "api.index.fetch_attendance",
            new=AsyncMock(side_effect=AttributeError("NoneType fail for 2400040466 test@kl.in")),
        ),
    ):
        r500 = client.get("/api/attendance?year_id=29&sem_id=1&student=2400040466")
    assert r500.status_code == 500

    # 2) 503 and 504 must NOT appear in recentErrors
    with (
        patch("api.index.KLERPClient"),
        patch("api.index.get_cached", return_value=None),
        patch(
            "api.index.fetch_attendance",
            new=AsyncMock(side_effect=KlerpTimeoutError("timeout", latency_ms=12000)),
        ),
    ):
        assert client.get("/api/attendance?year_id=29&sem_id=1").status_code == 504

    with (
        patch("api.index.KLERPClient"),
        patch("api.index.get_cached", return_value=None),
        patch(
            "api.index.fetch_attendance",
            new=AsyncMock(side_effect=KlerpUnavailableError("down", upstream_status=503)),
        ),
    ):
        assert client.get("/api/attendance?year_id=29&sem_id=1").status_code == 503

    # Verify Redis contents have zero PII and only the 500
    raw_list = fake_diag_store.lists.get(ERRORS_RECENT_KEY, [])
    assert len(raw_list) == 1
    assert "2400040466" not in raw_list[0]
    assert "test@kl.in" not in raw_list[0]
    assert "year_id=29" not in raw_list[0]
    assert fake_diag_store.hashes[f"analytics:errors:routes:day:{today}"]["/api/attendance"] == 1

    # DELETE /api/admin/errors requires admin auth
    assert client.delete("/api/admin/errors").status_code == 401

    # Admin stats returns recentErrors + errorRoutes
    token, _ = create_admin_token()
    client.cookies.set(ADMIN_COOKIE_NAME, token, path="/api")
    stats = client.get("/api/admin/stats?days=7").json()
    assert len(stats["recentErrors"]) == 1
    assert stats["recentErrors"][0]["exc"] == "AttributeError"
    assert stats["errorRoutes"] == [{"path": "/api/attendance", "count": 1}]

    # Admin can clear recent errors
    r_del = client.delete("/api/admin/errors")
    assert r_del.status_code == 200
    assert r_del.json() == {"cleared": True}
    assert client.get("/api/admin/stats?days=7").json()["recentErrors"] == []
