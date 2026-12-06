import io
from PIL import Image
from fastapi.testclient import TestClient
from api.index import app
from api.scrapers.calendar import derive_semester_boundaries, generate_fixed_indian_holidays
from api.scrapers.profile import set_user_photo


def test_zero_maintenance_calendar_future_years():
    b = derive_semester_boundaries("2028-2029", "Odd Sem")
    assert b["academic_year"] == "2028-2029"
    assert b["semester_start"] == "2028-07-15"
    assert b["teaching_weeks"] == 16
    hol_dates = [h["date"] for h in generate_fixed_indian_holidays(2028, 2029)]
    assert hol_dates == [
        "2028-08-15",
        "2028-10-02",
        "2028-12-25",
        "2029-01-01",
        "2029-01-26",
    ]


def test_profile_photo_compression_under_50kb(monkeypatch):
    import api.index as idx_mod

    # Create a large 1200x1200 uncompressed PNG (>50 kB)
    img = Image.new("RGB", (1200, 1200), color=(42, 120, 88))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    big_bytes = buf.getvalue()

    set_user_photo("2400040466", "image/png", big_bytes)

    class FakeClient:
        def __init__(self, request, response):
            self.username = "2400040466"

    monkeypatch.setattr(idx_mod, "KLERPClient", FakeClient)
    client = TestClient(app)
    res = client.get("/api/photo?uid=2400040466&v=1")
    assert res.status_code == 200
    assert len(res.content) < 50_000
    assert res.headers["cache-control"] == "private, no-store, no-cache, must-revalidate"
    assert "Cookie" in res.headers["vary"]
