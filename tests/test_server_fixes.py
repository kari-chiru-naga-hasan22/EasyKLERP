"""One test for each mistake that was found in the server, so none of them comes back."""
from __future__ import annotations

import asyncio
from datetime import date
from types import SimpleNamespace
from typing import Any, Callable
from unittest.mock import patch

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

import api.index as api_index
from api import cache
from api.auth import KlerpUnavailableError
from api.scrapers import attendance, cgpa, counselling, courses, exams, fees, hallticket, library, profile, timetable
from api.term_detector import get_previous_term_label, match_dropdown_options


def table(headers: list[str], *rows: list[str]) -> str:
    head = "".join(f"<th>{h}</th>" for h in headers)
    body = "".join("<tr>" + "".join(f"<td>{c}</td>" for c in row) + "</tr>" for row in rows)
    return f"<table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table>"


def select(name: str, **options: str) -> str:
    return f'<select name="{name}">' + "".join(f'<option value="{v}">{k}</option>' for k, v in options.items()) + "</select>"


class FakeErp:
    """Pages by a part of their address. A page can be HTML, bytes, an error status or an exception."""

    username = "2400000001"

    def __init__(self, get: dict[str, Any] | None = None, post: dict[str, Any] | None = None) -> None:
        self.pages = {"get": get or {}, "post": post or {}}
        self.calls: list[tuple[str, str]] = []

    def _answer(self, method: str, url: str, data: Any = None) -> SimpleNamespace:
        self.calls.append((method, url))
        page: Any = next((p for part, p in self.pages[method].items() if part in url), 404)
        if callable(page) and not isinstance(page, type):
            page = page(data)
        if isinstance(page, BaseException):
            raise page
        if isinstance(page, int):
            return SimpleNamespace(status_code=page, text="", content=b"", headers={})
        content = page if isinstance(page, bytes) else page.encode()
        return SimpleNamespace(status_code=200, text=content.decode("latin-1"), content=content, headers={})

    async def get(self, url: str, **_: Any) -> SimpleNamespace:
        return self._answer("get", url)

    async def post(self, url: str, data: Any = None, **_: Any) -> SimpleNamespace:
        return self._answer("post", url, data)


def run(coroutine):
    return asyncio.run(coroutine)


# --- Attendance


@pytest.mark.parametrize(("part", "whole", "percent"), [(55, 100, 55), (29, 50, 58), (8401, 10000, 85), (0, 0, 0)])
def test_percentages_are_rounded_up_without_decimal_errors(part, whole, percent):
    assert attendance.percent_rounded_up(part, whole) == percent


def test_a_subject_without_counted_classes_is_neither_safe_nor_in_danger():
    part = {"ltps": "L", "conducted": 0, "attended": 0, "tcbr": 0}
    assert attendance.calculate_subject_mode_metrics([part], "official")["status"] == "none"


def test_a_page_without_the_attendance_table_is_an_error_and_not_an_empty_term():
    form = select("DynamicModel[academicyear]", **{"2026-2027": "29"}) + select("DynamicModel[semesterid]", **{"Even Sem": "2"})
    erp = FakeErp({"searchgetinput": form}, {"courselist": "<p>Something went wrong</p>"})
    with pytest.raises(KlerpUnavailableError):
        run(attendance.fetch_attendance(erp, "29", "2"))

    erp.pages["post"]["courselist"] = table(["#", "Coursecode", "Total Conducted"])
    answer = run(attendance.fetch_attendance(erp, "29", "2"))
    assert answer["subjects"] == [] and answer["term"] == {"year_id": "29", "sem_id": "2"}


# --- Terms


def test_the_year_list_of_the_erp_is_not_sorted():
    years = [{"id": "32", "label": "2027-2028"}, {"id": "31", "label": "2008-2009"}, {"id": "19", "label": "2025-2026"}]
    term = {"academic_year": "2026-2027", "semester": "Even Sem", "study_year": 3, "semester_number": 6}
    found = match_dropdown_options(years, [{"id": "2", "label": "Even Sem"}], term)
    assert found["academic_year_label"] == "2025-2026"


def test_the_term_before_the_first_of_a_year_is_in_the_year_before():
    assert get_previous_term_label("ug_sem_y3_y4", "Odd Sem", "2026-2027") == ("Even Sem", "2025-2026")
    assert get_previous_term_label("ug_trim_y2", "Trimester-4", "2026-2027") == ("Trimester-3", "2025-2026")
    assert get_previous_term_label("ug_sem_y3_y4", "Even Sem", "2026-2027") == ("Odd Sem", "2026-2027")


# --- Start-up

OPTIONS = {
    "academic_years": [{"id": "19", "label": "2025-2026"}, {"id": "29", "label": "2026-2027"}],
    "semesters": [{"id": "1", "label": "Odd Sem"}, {"id": "2", "label": "Even Sem"}],
}


def start(cookies: dict[str, str], today: date, load_attendance: Callable, load_timetable: Callable) -> dict[str, Any]:
    cache.clear_all_cache()

    async def _profile(_client):
        return {"name": "A", "university_id": "2400000001", "admission_date": "19-08-2024"}

    with (
        patch.object(api_index, "fetch_profile_summary_fast", _profile),
        patch.object(api_index, "fetch_attendance", load_attendance),
        patch.object(api_index, "fetch_timetable", load_timetable),
        patch("api.term_detector.ist_today", return_value=today),
    ):
        answer = TestClient(api_index.app, cookies=cookies).get("/api/bootstrap")
    assert answer.status_code == 200, answer.text
    return answer.json()


def test_start_up_loads_the_running_term_only_once(signed_in_cookies):
    calls: list[str] = []
    subject = {"course_code": "A", "course_name": "A", "components": [], "modes": {}}

    async def _attendance(_client, year_id="29", sem_id="2"):
        calls.append("attendance")
        return {"subjects": [subject], "options": OPTIONS, "term": {"year_id": year_id, "sem_id": sem_id}}

    async def _timetable(_client, year_id="29", sem_id="2"):
        calls.append("timetable")
        return {"weekly": {}, "today_day": "", "today": [], "term": {"year_id": year_id, "sem_id": sem_id}}

    answer = start(signed_in_cookies, date(2027, 1, 5), _attendance, _timetable)
    assert sorted(calls) == ["attendance", "timetable"]
    assert answer["defaults"]["active_calendar"]["classworkStart"] == "2026-12-22"


def test_a_missing_timetable_is_reported_and_tried_again_next_time(signed_in_cookies):
    subject = {"course_code": "A", "course_name": "A", "components": [], "modes": {}}

    async def _attendance(_client, year_id="", sem_id=""):
        return {"subjects": [subject], "options": OPTIONS}

    async def _timetable(_client, year_id="", sem_id=""):
        raise KlerpUnavailableError("broken", upstream_status=500)

    answer = start(signed_in_cookies, date(2027, 1, 5), _attendance, _timetable)
    assert answer["partial"] is True
    assert cache.get_cached("2400000001:bootstrap") is None


def test_dates_of_one_academic_year_are_not_used_for_another():
    found = api_index._describe_term(
        {"academic_years": [{"id": "19", "label": "2025-2026"}], "semesters": OPTIONS["semesters"]},
        {"academic_year": "2025-2026", "semester": "Even Sem", "study_year": 2, "semester_number": 4, "track_id": "ug_sem_y3_y4"},
    )
    assert found["academic_year_id"] == "19" and found["active_calendar"] is None


# --- Saved answers


def test_an_answer_with_a_missing_part_is_not_saved():
    cache.clear_all_cache()
    client = SimpleNamespace(username="u", relogged=False)
    answers = iter([{"rows": [], "partial": True}, {"rows": [1], "partial": False}, {"rows": [2]}])

    async def _load():
        return next(answers)

    async def _three():
        return [await api_index._saved_or_new(client, "x", 60, False, _load) for _ in range(3)]

    assert [a["rows"] for a in run(_three())] == [[], [1], [1]]


def test_the_cache_makes_room_by_dropping_the_oldest(monkeypatch):
    cache.clear_all_cache()
    monkeypatch.setattr(cache, "_MAX_ENTRIES", 2)
    for name in ("a", "b", "c"):
        cache.set_cached(name, name)
    assert [cache.get_cached(n) for n in ("a", "b", "c")] == [None, "b", "c"]


# --- Courses and marks


def test_internal_marks_tell_not_posted_absent_and_zero_apart():
    head = ["#", "Max marks", "Weight", "Total marks"]
    assert courses.parse_internal_detail_page("<p>No results found.</p>")["posted"] is False
    absent = courses.parse_internal_detail_page(table(head, ["1", "50", "10", "A"]))
    assert (absent["posted"], absent["absent"], absent["total_marks"]) == (True, True, 0.0)


def test_a_missing_weight_gets_what_is_left_of_the_internal_marks():
    def part(name: str, weight: float, posted: bool = True) -> dict[str, Any]:
        return {"name": name, "max_marks": 50.0, "weight": weight, "total_marks": 25.0, "weighted_marks": 0.0, "co_breakdown": [], "posted": posted}

    parts = [part("Sem In 1", 20.0), part("Sem In 2", 0.0), part("Lab", 0.0)]
    courses.resolve_component_marks(parts, {})
    assert [p["weight"] for p in parts] == [20.0, 20.0, 20.0]
    assert sum(p["weighted_marks"] for p in parts) == 30.0


# --- CGPA


def test_marks_come_back_in_the_order_they_were_asked_for(signed_in_cookies):
    async def _page(_client, url):
        return None if "broken" in url else f"<table><tr><th>Internal Marks</th><td>{url[-2:]}</td></tr></table>"

    items = [{"detail_url": u} for u in ("index.php?r=a51", "https://evil.test/x", "index.php?r=broken", "index.php?r=a42")]
    with patch.object(api_index, "load_page", _page):
        answer = TestClient(api_index.app, cookies=signed_in_cookies).post("/api/cgpa/marks", json={"items": items})
    marks = answer.json()["marks"]
    assert [m and m["internal_marks"] for m in marks] == [51, None, None, 42]


# --- Lists over several pages


def pager(url: str, last: int) -> str:
    return '<ul class="pagination">' + "".join(
        f'<li><a href="/{url}&page={n}" data-page="{n - 1}">{n}</a></li>' for n in range(1, last + 1)
    ) + "</ul>"


def test_counselling_reads_every_page_and_says_when_one_is_missing():
    head = ["#", "Remarks"]
    url = "index.php?r=studentinfo%2Fstudentcouncellingdairy%2Fcounselling_diary_stuview"
    pages: dict[str, Any] = {
        "page=2": table(head, ["3", "c"]),
        "counselling_diary_stuview": table(head, ["1", "a"], ["2", "b"]) + pager(url, 2),
    }
    answer = run(counselling.fetch_counselling(FakeErp(pages)))
    assert [e["Remarks"] for e in answer["entries"]] == ["a", "b", "c"] and answer["partial"] is False

    pages["page=2"] = 500
    answer = run(counselling.fetch_counselling(FakeErp(pages)))
    assert len(answer["entries"]) == 2 and answer["partial"] is True


# --- Exams


def test_a_part_of_the_exam_section_that_failed_is_named():
    seat = table(["#", "Course Code", "Exam Date", "Room No"], ["1", "24AB1", "02-01-2027", "C1"])
    erp = FakeErp({"stud_my_seating_plan": seat, "view_my_answer_scripts": 500, "takeexam": "<p></p>", "semendresult": 500})
    answer = run(exams.fetch_exams_bundle(erp, "29", "2"))
    assert answer["failed_parts"] == ["answer_scripts", "end_results"]
    assert answer["partial"] is True and len(answer["seating"]) == 1


@pytest.mark.parametrize(
    "page, message",
    [
        ('<h4> Report Status </h4><div class="alert">Result Schedule not Exists</div>', "Result Schedule not Exists"),
        ("<div class='empty'>No results found.</div>", ""),
        ("<h1>Bad Gateway</h1>", None),
    ],
)
def test_no_results_yet_is_told_apart_from_a_broken_page(page, message):
    form = select("dynamicmodel-academicyear", **{"29": "2026-2027"}) + select("dynamicmodel-semester", **{"2": "Even Sem"})

    others = {"examsection": "<p></p>", "studentendexamresult": "<p></p>"}
    erp = FakeErp({"semendresult": form, **others}, post={"semendresult": page})
    answer = run(exams.fetch_exams_bundle(erp, "29", "2"))
    if message is None:
        assert "end_results" in answer["failed_parts"]
    else:
        assert answer["end_results_message"] == message and "end_results" not in answer["failed_parts"]


def test_an_ended_session_is_not_reported_as_an_empty_exam_section():
    erp = FakeErp({"studentendexamresult": HTTPException(401, "Sign in again"), "examsection": "<p></p>"})
    with pytest.raises(HTTPException):
        run(exams.fetch_exams_bundle(erp, "29", "2"))


def test_the_same_exam_in_two_terms_stays_two_scripts():
    head = ["#", "Course Code", "Course Name", "Academic Year", "Semester", "Study Year", "Type", "Exam", "Eval No", "Booklet"]
    row = ["1", "24AB1", "X", "2025-2026", "Odd Sem", "2", "R", "Sem In 1", "1", "-"]
    again = [*row[:3], "2026-2027", *row[4:]]
    assert len(exams._collect_answer_scripts([table(head, row, again), table(head, row)])) == 2


def test_a_question_paper_can_not_run_code_in_the_app():
    paper = exams.parse_qp_paper_html(
        '<table><tr><td>1.A</td><td>Q <img src="/x.png" onerror="steal()"><a href=" javascript:steal()">a</a></td>'
        "<td>5</td><td>CO1</td></tr></table><script>steal()</script>"
    )
    text = paper["raw_html"] + paper["questions"][0]["html_content"]
    assert "steal" not in text and "/api/exams/qp/asset?url=" in text


@pytest.mark.parametrize(("kind", "body", "status"), [
    ("text/html", b"<script>steal()</script>", 404),
    ("image/svg+xml", b"<svg/>", 404),
    ("image/png", b"png", 200),
    ("application/octet-stream", b"%PDF-1.4", 200),
])
def test_only_pictures_and_pdfs_are_passed_on(signed_in_cookies, kind, body, status):
    async def _get(_self, _url, **_):
        return SimpleNamespace(status_code=200, content=body, headers={"content-type": kind})

    with patch.object(api_index.KLERPClient, "get", _get):
        answer = TestClient(api_index.app, cookies=signed_in_cookies).get("/api/exams/qp/asset?url=index.php?r=x")
    assert answer.status_code == status


# --- Hall ticket

TICKET_FORM = select("DynamicModel[study_year]", **{"year - 3 - Even Sem": "825641-34-29-2-3-1591"})


@pytest.mark.parametrize(("page", "published", "words"), [
    ("Schedule to Download the Halltickets closed", False, "closed hall ticket downloads"),
    ("No Schedules exist . Contact Exam Section", False, "not yet published"),
    (b"%PDF-1.4 ticket", True, "ready"),
    (KlerpUnavailableError("error page", upstream_status=500), False, "not yet published"),
])
def test_what_the_erp_says_about_the_hall_ticket(page, published, words):
    answer = run(hallticket.fetch_hallticket(FakeErp({"hallticket": TICKET_FORM}, {"hallticket": page}), "29", "2"))
    assert answer["published"] is published and words in answer["message"]
    assert answer["terms"][0]["study_year"] == "3"


def test_the_hall_ticket_file_is_a_pdf_or_nothing(signed_in_cookies):
    async def _file(_client, year_id, sem_id, regularity):
        return b"%PDF-1.4" if (year_id, sem_id, regularity) == ("29", "2", "Regular") else None

    with patch.object(api_index, "fetch_hallticket_file", _file):
        client = TestClient(api_index.app, cookies=signed_in_cookies)
        found = client.get("/api/hallticket/file?year_id=29&sem_id=2")
        assert found.headers["content-type"] == "application/pdf"
        assert client.get("/api/hallticket/file?year_id=29&sem_id=1").status_code == 404


# --- Library, fees, timetable and profile


def test_returned_books_are_not_counted_as_borrowed():
    page = table(["Title", "Issue Date", "Due Date", "Return Date"], ["Old", "01-08-2026", "15-08-2026", "10-08-2026"], ["New", "20-12-2026", "31-12-2099", ""])
    books = library.parse_library_html(page)
    assert [b["title"] for b in books["issued_books"]] == ["New"]
    assert [(b["title"], b["status"]) for b in books["history"]] == [("Old", "Returned")]


def test_a_fee_page_that_did_not_load_is_not_shown_as_no_fees():
    paid = table(["#", "Amount"], ["1", "500"])
    answer = run(fees.fetch_fees_overview(FakeErp({fees.MY_PAYMENTS_URL: paid})))
    assert len(answer["payments"]) == 1 and answer["partial"] is True


def test_periods_without_a_known_time_get_none():
    cells = "".join(f"<td>{'24AB1-L-S1-R1' if p == 15 else '-'}</td>" for p in range(1, 25))
    page = "<table><tr><th>Day</th>" + "".join(f"<th>{p}</th>" for p in range(1, 25)) + f"</tr><tr><td>Mon</td>{cells}</tr><tr><td>Tue</td></tr></table>"
    # Strictly bounded to canonical P1–P11; periods > 11 are cleanly ignored
    assert timetable.parse_timetable_html(page)["weekly"]["MON"] == []


def test_signing_out_forgets_the_photo(signed_in_cookies):
    profile.set_user_photo("2400000001", "image/png", b"x")
    TestClient(api_index.app, cookies=signed_in_cookies).post("/api/auth/logout")
    assert profile.get_user_photo("2400000001") is None


def test_only_published_grades_count_and_the_newest_attempt_wins():
    def result(term: int, grade: str, points: int, code: str = "A") -> dict[str, Any]:
        return {"course_code": code, "grade": grade, "grade_points": points, "credits": 3.0, "term_sort_key": term}

    failed_then_passed = [result(1, "F", 0), result(3, "A", 8)]
    still_waiting = [result(1, "B", 6, "B"), result(4, "NA", 0, "B"), result(4, "", 0, "C")]
    latest = cgpa._latest_attempts([*failed_then_passed, *still_waiting])
    assert {c["course_code"]: c["grade"] for c in latest} == {"A": "A", "B": "B"}
    assert cgpa._weighted_average(latest) == (7.0, 6.0)
