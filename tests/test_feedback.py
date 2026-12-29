from __future__ import annotations

import asyncio
import json

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

import api.index as api_index
from api.feedback import (
    FORM_TOKEN_TTL_S,
    SUBMIT_TOKEN_TTL_S,
    fetch_feedback_form,
    fetch_pending_feedback,
    merge_submitted_into_pending,
    open_token,
    parse_feedback_form_html,
    parse_pending_feedback_html,
    parse_submitted_feedback_page,
    seal_token,
    submit_feedback_form,
)


PENDING_HTML = """
<html><body>
  <table>
    <thead>
      <tr>
        <th>#</th><th>Course Code</th><th>Course Desc</th><th>Main Section</th>
        <th>Associative Sectionno</th><th>Course Component</th><th>Academic Year</th>
        <th>Semester</th><th>Offering Year</th><th>Click</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>1</td><td>24EC07HF</td><td>RF ANALOG LAYOUT DESIGN</td><td>S-51</td><td>MA</td>
        <td>L</td><td>2026-2027</td><td>Even Sem</td><td>3</td>
        <td><a class="crudjax2" value="/index.php?r=feedback%2Ffeedbackstudentresultinfo%2Fstudentfeedback&amp;id=tokL">Prof A</a></td>
      </tr>
      <tr>
        <td>2</td><td>24EC07HF</td><td>RF ANALOG LAYOUT DESIGN</td><td>S-51</td><td>A</td>
        <td>P</td><td>2026-2027</td><td>Even Sem</td><td>3</td>
        <td><a class="crudjax2" href="/index.php?r=feedback%2Ffeedbackstudentresultinfo%2Fstudentfeedback&amp;id=tokP">Prof A</a></td>
      </tr>
    </tbody>
  </table>
</body></html>
"""

MODAL_FORM_HTML = """
<form id="studentfeedbackform" action="/index.php?r=feedback%2Ffeedbackstudentresultinfo%2Fsavestudentfeedback" method="POST">
  <input type="hidden" name="_csrf" value="fake-csrf-123">
  <div class="form-group field-feedbackstudentresultinfo-0-fsri_student_profile_id required">
    <input type="hidden" name="FeedbackStudentResultInfo[0][fsri_student_profile_id]" value="999">
  </div>1 How well is the teacher able to explain the concept?
  <div class="form-group field-feedbackstudentresultinfo-0-fsri_student_questionaire_info_id required">
    <input type="hidden" name="FeedbackStudentResultInfo[0][fsri_student_questionaire_info_id]" value="110847">
  </div>
  <div class="form-group field-dynamicmodel-0-fsri_student_questionaire_answer_option required">
    <input type="hidden" name="DynamicModel[0][fsri_student_questionaire_answer_option]" value="">
    <div id="dynamicmodel-0-fsri_student_questionaire_answer_option" role="radiogroup">
      <label><input type="radio" name="DynamicModel[0][fsri_student_questionaire_answer_option]" value="110847:::1"> Excellent</label>
      <label><input type="radio" name="DynamicModel[0][fsri_student_questionaire_answer_option]" value="110847:::2"> Very Good</label>
    </div>
  </div>
  <div class="form-group field-feedbackstudentresultinfo-1-fsri_student_profile_id required">
    <input type="hidden" name="FeedbackStudentResultInfo[1][fsri_student_profile_id]" value="999">
  </div>2 Syllabus coverage pace?
  <div class="form-group field-feedbackstudentresultinfo-1-fsri_student_questionaire_info_id required">
    <input type="hidden" name="FeedbackStudentResultInfo[1][fsri_student_questionaire_info_id]" value="110848">
  </div>
  <div class="form-group field-dynamicmodel-1-fsri_student_questionaire_answer_option required">
    <input type="hidden" name="DynamicModel[1][fsri_student_questionaire_answer_option]" value="">
    <div id="dynamicmodel-1-fsri_student_questionaire_answer_option" role="radiogroup">
      <label><input type="radio" name="DynamicModel[1][fsri_student_questionaire_answer_option]" value="110848:::1"> 100% Matching</label>
      <label><input type="radio" name="DynamicModel[1][fsri_student_questionaire_answer_option]" value="110848:::2"> Almost matching</label>
    </div>
  </div>
  <button type="submit" class="btn btn-success">Save</button>
</form>
"""


class _FakeResp:
    def __init__(self, text: str, status_code: int = 200, url: str = "https://newerp.kluniversity.in/index.php"):
        self.text = text
        self.status_code = status_code
        self.url = url


class _FakeClient:
    def __init__(self, username: str = "2400000001", get_html: str = "", post_resp: _FakeResp | None = None):
        self.username = username
        self.get_html = get_html
        self.post_resp = post_resp or _FakeResp("Saved successfully", 200)
        self.last_post = None
        self.last_get_headers = None

    async def get(self, url: str, headers=None):
        self.last_get_headers = headers
        return _FakeResp(self.get_html, 200, f"https://newerp.kluniversity.in/{url}")

    async def post(self, url: str, data=None, headers=None):
        self.last_post = {"url": url, "data": data, "headers": headers}
        return self.post_resp


def test_pending_parsing_supports_value_and_href_and_hides_raw_urls():
    parsed = parse_pending_feedback_html(PENDING_HTML, uid="2400000001")
    assert parsed["total_pending"] == 2
    assert len(parsed["courses"]) == 1
    course = parsed["courses"][0]
    assert course["course_code"] == "24EC07HF"
    assert [c["component"] for c in course["components"]] == ["L", "P"]
    assert all(len(c["item_id"]) == 12 for c in course["components"])

    # Deterministic item_id stays identical across refetches even though form_token changes
    parsed_again = parse_pending_feedback_html(PENDING_HTML, uid="2400000001")
    assert [c["item_id"] for c in parsed_again["courses"][0]["components"]] == [
        c["item_id"] for c in course["components"]
    ]
    assert parsed_again["courses"][0]["components"][0]["form_token"] != course["components"][0]["form_token"]

    serialized = json.dumps(parsed)
    assert "studentfeedback" not in serialized
    assert "tokL" not in serialized
    assert "tokP" not in serialized


def test_pending_empty_state():
    empty_html = '<div class="empty">No results found.</div>'
    assert parse_pending_feedback_html(empty_html, uid="2400000001") == {"courses": [], "total_pending": 0}


def test_dynamic_form_extraction_and_token_security():
    form = parse_feedback_form_html(MODAL_FORM_HTML, uid="2400000001", meta={"course_code": "24EC07HF", "component": "L"})
    assert len(form["questions"]) == 2
    assert form["questions"][0]["number"] == 1
    assert "explain the concept" in form["questions"][0]["text"]
    assert form["questions"][0]["options"][0] == {"value": "110847:::1", "label": "Excellent"}

    serialized = json.dumps(form)
    assert "fake-csrf-123" not in serialized
    assert "savestudentfeedback" not in serialized

    # Wrong user session rejected
    with pytest.raises(HTTPException) as exc:
        open_token(form["submit_token"], expected_kind="submit", expected_uid="2400009999", max_age_s=SUBMIT_TOKEN_TTL_S)
    assert exc.value.status_code == 403

    # Tampered token rejected
    with pytest.raises(HTTPException) as exc2:
        open_token(form["submit_token"][:-4] + "XXXX", expected_kind="submit", expected_uid="2400000001", max_age_s=SUBMIT_TOKEN_TTL_S)
    assert exc2.value.status_code == 400

    # Wrong token kind rejected
    with pytest.raises(HTTPException) as exc3:
        open_token(form["submit_token"], expected_kind="form", expected_uid="2400000001", max_age_s=FORM_TOKEN_TTL_S)
    assert exc3.value.status_code == 400


def test_mocked_submit_success_validation_and_session_expiry():
    form = parse_feedback_form_html(MODAL_FORM_HTML, uid="2400000001", meta={"course_code": "24EC07HF", "component": "L"})
    answers = {
        "DynamicModel[0][fsri_student_questionaire_answer_option]": "110847:::1",
        "DynamicModel[1][fsri_student_questionaire_answer_option]": "110848:::2",
    }

    client = _FakeClient(post_resp=_FakeResp("ok", 200))
    client.cookies = {}
    res = asyncio.run(submit_feedback_form(client, form["submit_token"], answers))
    assert res == {"submitted": True}
    assert isinstance(client.last_post["data"], dict)
    posted = client.last_post["data"]
    assert posted["_csrf"] == "fake-csrf-123"
    assert posted["DynamicModel[0][fsri_student_questionaire_answer_option]"] == "110847:::1"
    assert posted["DynamicModel[1][fsri_student_questionaire_answer_option]"] == "110848:::2"
    assert "X-CSRF-Token" not in client.last_post["headers"]
    assert client.last_post["headers"]["Referer"].endswith("createstudentfeedback")

    # csrf_cookie unconditionally overwrites a stale _csrf cookie on the jar
    form_with_cookie = parse_feedback_form_html(
        MODAL_FORM_HTML,
        uid="2400000001",
        meta={"course_code": "24EC07HF", "component": "L"},
        csrf_cookie="cookie-csrf-xyz",
    )
    cookie_client = _FakeClient(post_resp=_FakeResp("ok", 200))
    cookie_client.cookies = {"_csrf": "stale-old-cookie"}
    asyncio.run(submit_feedback_form(cookie_client, form_with_cookie["submit_token"], answers))
    assert cookie_client.cookies["_csrf"] == "cookie-csrf-xyz"

    # Silent re-render with form still intact -> 400 (never false-positive success)
    rerender_client = _FakeClient(post_resp=_FakeResp('<form id="studentfeedbackform"></form>', 200))
    with pytest.raises(HTTPException) as exc_rr:
        asyncio.run(submit_feedback_form(rerender_client, form["submit_token"], answers))
    assert exc_rr.value.status_code == 400

    # Missing required answer -> 400
    with pytest.raises(HTTPException) as exc_missing:
        asyncio.run(submit_feedback_form(client, form["submit_token"], {"DynamicModel[0][fsri_student_questionaire_answer_option]": "110847:::1"}))
    assert exc_missing.value.status_code == 400

    # Invalid option value -> 400
    with pytest.raises(HTTPException) as exc_bad:
        asyncio.run(
            submit_feedback_form(
                client,
                form["submit_token"],
                {
                    "DynamicModel[0][fsri_student_questionaire_answer_option]": "999:::1",
                    "DynamicModel[1][fsri_student_questionaire_answer_option]": "110848:::2",
                },
            )
        )
    assert exc_bad.value.status_code == 400

    # KL ERP login redirect (expired session) -> 401
    expired_client = _FakeClient(post_resp=_FakeResp('<form action="/site/login"><input name="LoginForm[username]"></form>', 200))
    with pytest.raises(HTTPException) as exc_exp:
        asyncio.run(submit_feedback_form(expired_client, form["submit_token"], answers))
    assert exc_exp.value.status_code == 401

    # KL ERP validation error -> 400
    err_client = _FakeClient(post_resp=_FakeResp('<div class="has-error">Cannot be blank</div>', 200))
    with pytest.raises(HTTPException) as exc_err:
        asyncio.run(submit_feedback_form(err_client, form["submit_token"], answers))
    assert exc_err.value.status_code == 400


def test_submit_route_enforces_same_origin():
    tc = TestClient(api_index.app)
    resp = tc.post(
        "/api/feedback/submit",
        headers={"Origin": "https://evil.example.com"},
        json={"submit_token": "abc", "answers": {}},
    )
    assert resp.status_code == 403


def test_parse_submitted_indexindi_and_merge_with_pending():
    submitted_html = """
    <html><body>
      <table>
        <thead>
          <tr>
            <th>#</th><th>Fsriid</th><th>Academic Year</th><th>Offering Year</th>
            <th>Semester</th><th>Extension Name</th><th>Question</th>
            <th>Answer Option</th><th>Course Code</th><th>Faculty Name</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>1</td><td>19718188</td><td>2026-2027</td><td>3</td><td>Even Sem</td>
            <td>Normal</td><td>Overall rating of your skill teacher.</td><td>1</td>
            <td>24CC3039</td><td>Shameem Syed</td>
          </tr>
          <tr>
            <td>2</td><td>18200596</td><td>2026-2027</td><td>3</td><td>Odd Sem</td>
            <td>Normal</td><td>Overall rating of your skill teacher.</td><td>1</td>
            <td>24CC3026</td><td>Old Faculty</td>
          </tr>
        </tbody>
      </table>
    </body></html>
    """
    pending_html = """
    <html><body>
      <table>
        <thead>
          <tr>
            <th>#</th><th>Course Code</th><th>Course Desc</th><th>Main Section</th>
            <th>Associative Sectionno</th><th>Course Component</th><th>Academic Year</th>
            <th>Semester</th><th>Offering Year</th><th>Click</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>1</td><td>24CC3039</td><td>IIOT</td><td>S-51</td><td>MA</td>
            <td>S</td><td>2026-2027</td><td>Even Sem</td><td>3</td>
            <td><a class="crudjax2" value="/index.php?r=feedback%2Ffeedbackstudentresultinfo%2Fstudentfeedback&amp;id=tokS">Shameem Syed</a></td>
          </tr>
          <tr>
            <td>2</td><td>24EC07HF</td><td>RF ANALOG</td><td>S-51</td><td>MA</td>
            <td>L</td><td>2026-2027</td><td>Even Sem</td><td>3</td>
            <td><a class="crudjax2" value="/index.php?r=feedback%2Ffeedbackstudentresultinfo%2Fstudentfeedback&amp;id=tokL">Prof B</a></td>
          </tr>
        </tbody>
      </table>
    </body></html>
    """
    pending = parse_pending_feedback_html(pending_html, uid="2400000001")
    submitted = parse_submitted_feedback_page(submitted_html, academic_year="2026-2027", semester="Even Sem")
    assert len(submitted) == 1
    assert submitted[0]["course_code"] == "24CC3039"
    assert submitted[0]["component"] == "S"

    merged = merge_submitted_into_pending(pending, submitted)
    assert merged["total_count"] == 2
    assert merged["submitted_count"] == 1
    assert merged["total_pending"] == 1
    c_24cc = merged["courses"][0]["components"][0]
    assert c_24cc["submitted"] is True
    assert c_24cc["form_token"] is None
    c_24ec = merged["courses"][1]["components"][0]
    assert c_24ec["submitted"] is False
    assert c_24ec["form_token"] is not None
