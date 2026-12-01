from datetime import date
from unittest.mock import AsyncMock, patch
import pytest
from fastapi.testclient import TestClient

import api.index as api_index


SAMPLE_OPTIONS = {
    "academic_years": [{"id": "29", "label": "2026-2027"}],
    "semesters": [
        {"id": "1", "label": "Odd Sem"},
        {"id": "2", "label": "Even Sem"},
    ],
}

ODD_SUBJECTS = [
    {
        "course_code": "24EC3112",
        "course_name": "DISCRETE TIME SIGNAL PROCESSING",
        "academic_year": "2026-2027",
        "semester": "Odd Sem",
        "components": [
            {
                "course_code": "24EC3112",
                "course_name": "DISCRETE TIME SIGNAL PROCESSING",
                "ltps": "L",
                "weight": 100,
                "section": "S-52",
                "academic_year": "2026-2027",
                "semester": "Odd Sem",
                "conducted": 24,
                "attended": 21,
                "absent": 3,
                "tcbr": 0,
                "fr_date": "N",
                "portal_component_pct": 88.0,
            }
        ],
        "modes": {
            "official": {"percentage": 88, "raw_percentage": 87.5, "status": "safe"},
            "all_tcbr": {"percentage": 88, "raw_percentage": 87.5, "status": "safe"},
            "raw": {"percentage": 88, "raw_percentage": 87.5, "status": "safe"},
        },
    }
]


def test_bootstrap_falls_back_to_odd_sem_when_even_sem_empty():
    async def fake_profile(client):
        return {
            "name": "TEST STUDENT",
            "university_id": "2400040466",
            "admission_date": "19-08-2024",
            "photo_url": "/api/profile/photo",
        }

    async def fake_att(client, year_id="", sem_id=""):
        if sem_id == "1":
            return {"subjects": ODD_SUBJECTS, "options": SAMPLE_OPTIONS}
        return {"subjects": [], "options": SAMPLE_OPTIONS}

    async def fake_tt(client, year_id="", sem_id=""):
        if sem_id == "1":
            return {
                "weekly": {"MON": [{"course_code": "24EC3112", "ltps": "L", "periods": 2}]},
                "today_day": "MON",
                "today": [{"course_code": "24EC3112", "ltps": "L", "periods": 2}],
            }
        return {"weekly": {}, "today_day": "MON", "today": []}

    with patch.object(api_index, "fetch_profile_summary_fast", side_effect=fake_profile), \
         patch.object(api_index, "fetch_attendance", side_effect=fake_att), \
         patch.object(api_index, "fetch_timetable", side_effect=fake_tt), \
         patch("api.term_detector.date") as mock_date:
        mock_date.today.return_value = date(2026, 12, 1)
        mock_date.side_effect = lambda *args, **kw: date(*args, **kw)

        client = TestClient(api_index.app)
        res = client.get("/api/bootstrap?refresh=true")
        assert res.status_code == 200
        data = res.json()

        assert data["defaults"]["semester_id"] == "1"
        assert data["defaults"]["semester_label"] == "Odd Sem"
        assert len(data["attendance"]["subjects"]) == 1
        assert data["fallback_notice"] == "2026-2027 Even Sem has no courses on KLERP yet — showing Odd Sem."


def test_bootstrap_stays_on_even_sem_and_synthesizes_from_timetable():
    async def fake_profile(client):
        return {
            "name": "TEST STUDENT",
            "university_id": "2400040466",
            "admission_date": "19-08-2024",
            "photo_url": "/api/profile/photo",
        }

    async def fake_att(client, year_id="", sem_id=""):
        return {"subjects": [], "options": SAMPLE_OPTIONS}

    async def fake_tt(client, year_id="", sem_id=""):
        if sem_id == "2":
            return {
                "weekly": {
                    "MON": [
                        {"course_code": "24SC2006", "course_name": "OOP", "ltps": "L", "periods": 2},
                        {"course_code": "24SC2006", "course_name": "OOP", "ltps": "P", "periods": 2},
                    ]
                },
                "today_day": "MON",
                "today": [],
            }
        return {"weekly": {}, "today_day": "MON", "today": []}

    with patch.object(api_index, "fetch_profile_summary_fast", side_effect=fake_profile), \
         patch.object(api_index, "fetch_attendance", side_effect=fake_att), \
         patch.object(api_index, "fetch_timetable", side_effect=fake_tt), \
         patch("api.term_detector.date") as mock_date:
        mock_date.today.return_value = date(2026, 12, 1)
        mock_date.side_effect = lambda *args, **kw: date(*args, **kw)

        client = TestClient(api_index.app)
        res = client.get("/api/bootstrap?refresh=true")
        assert res.status_code == 200
        data = res.json()

        assert data["defaults"]["semester_id"] == "2"
        assert data["defaults"]["semester_label"] == "Even Sem"
        assert data["fallback_notice"] is None
        subjects = data["attendance"]["subjects"]
        assert len(subjects) == 1
        assert subjects[0]["course_code"] == "24SC2006"
        assert [c["ltps"] for c in subjects[0]["components"]] == ["L", "P"]
        assert all(c["conducted"] == 0 and c["attended"] == 0 for c in subjects[0]["components"])
