from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
from typing import Any, Optional
from urllib.parse import urlparse

from cryptography.fernet import InvalidToken
from fastapi import HTTPException
from lxml import html as lxml_html

from api.auth import _FERNET, is_login_page, page_error
from api.faculty_map import batch_write_faculty_map, normalize_section_token
from api.scrapers import KLERP_BASE_URL, clean_text, get_page

PENDING_FEEDBACK_PATH = "index.php?r=feedback%2Ffeedbackstudentresultinfo%2Fcreatestudentfeedback"
SUBMITTED_FEEDBACK_PATH = "index.php?r=feedback%2Ffeedbackstudentresultinfo%2Findexindi"
FORM_TOKEN_TTL_S = 1800  # 30 minutes
SUBMIT_TOKEN_TTL_S = 900  # 15 minutes

_FEEDBACK_PATH_ALLOWED_RE = re.compile(r"^index\.php\?r=feedback(%2F|/)", re.IGNORECASE)
_QUESTION_NUMBER_RE = re.compile(r"^\s*(\d+)\s*[.):\-]?\s+(.*\S)\s*$")
_RADIO_GROUP_INDEX_RE = re.compile(r"\[(\d+)\]")


def _item_hmac_secret() -> bytes:
    secret = os.getenv("EASYKLERP_SECRET_KEY", "").strip()
    if secret:
        return secret.encode("utf-8")
    signing_key = getattr(_FERNET, "_signing_key", None)
    if signing_key:
        return bytes(signing_key)
    fernets = getattr(_FERNET, "_fernets", None)
    if fernets and getattr(fernets[0], "_signing_key", None):
        return bytes(fernets[0]._signing_key)
    return b"easyklerp-feedback-fallback"


def _make_item_id(uid: str, rel_path: str) -> str:
    """Deterministic opaque ID per (student, feedback row), identical across refetches."""
    return hmac.new(_item_hmac_secret(), f"{uid}:{rel_path}".encode("utf-8"), hashlib.sha256).hexdigest()[:12]


def _normalize_feedback_path(raw: str) -> str:
    """Strictly validate and normalize a relative KL ERP feedback path (zero SSRF)."""
    text = (raw or "").strip()
    if not text or text.startswith("#") or text.lower().startswith("javascript:"):
        return ""
    if text.startswith("http://") or text.startswith("https://"):
        parsed = urlparse(text)
        if parsed.netloc.lower() != "newerp.kluniversity.in":
            return ""
        rel = parsed.path.lstrip("/")
        text = f"{rel}?{parsed.query}" if parsed.query else rel
    else:
        text = text.lstrip("/")
    if not _FEEDBACK_PATH_ALLOWED_RE.match(text):
        return ""
    return text


def seal_token(payload: dict[str, Any]) -> str:
    """Encrypt and HMAC-sign an internal feedback token with built-in timestamp."""
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    return _FERNET.encrypt(raw).decode("ascii")


def open_token(token: str, *, expected_kind: str, expected_uid: str, max_age_s: int) -> dict[str, Any]:
    """Verify, decrypt, check expiry, kind, and student binding of a feedback token."""
    raw_token = (token or "").strip()
    if not raw_token:
        raise HTTPException(status_code=400, detail="Missing feedback token.")
    try:
        raw = _FERNET.decrypt(raw_token.encode("ascii"), ttl=max_age_s)
        data = json.loads(raw.decode("utf-8"))
    except (InvalidToken, ValueError, TypeError, UnicodeError):
        raise HTTPException(status_code=400, detail="This feedback link expired or is invalid. Refresh and try again.")
    if not isinstance(data, dict):
        raise HTTPException(status_code=400, detail="Invalid feedback token payload.")
    if data.get("kind") != expected_kind:
        raise HTTPException(status_code=400, detail="Invalid feedback token type.")
    token_uid = str(data.get("uid") or "")
    if not expected_uid or not hmac.compare_digest(token_uid, str(expected_uid)):
        raise HTTPException(status_code=403, detail="This feedback token belongs to a different session.")
    return data


def _infer_component_from_question(question_text: str) -> str:
    low = (question_text or "").lower()
    if any(k in low for k in ("skill", "skilling", "hands on", "hands-on", "teaching assistant")):
        return "S"
    if any(k in low for k in ("experiment", "laboratory", "lab ", "practical")):
        return "P"
    if "tutorial" in low:
        return "T"
    return "L"


def _norm_faculty(name: str) -> str:
    return re.sub(r"\s+", " ", (name or "").strip()).lower()


def parse_submitted_feedback_page(html_text: str, academic_year: str = "", semester: str = "") -> list[dict[str, str]]:
    """
    Parse page 1 of KL ERP's newest-first Student Feedback table (indexindi) using lxml.html.
    NEVER paginates historical rows. Returns deduplicated list of submitted records for the
    target academic_year/semester: [{course_code, faculty_norm, inferred_component}].
    """
    if not html_text:
        return []
    doc = lxml_html.fromstring(html_text)
    seen: set[tuple[str, str, str]] = set()
    out: list[dict[str, str]] = []

    target_year = clean_text(academic_year).lower()
    target_sem = clean_text(semester).lower()

    for table in doc.xpath("//table"):
        headers = [clean_text(th.text_content()).lower() for th in table.xpath(".//thead//tr[1]//th")]
        if not any("course code" in h for h in headers) or not any("question" in h for h in headers):
            continue

        def _col(substrings: tuple[str, ...], fallback: int) -> int:
            for idx, h in enumerate(headers):
                if any(s in h for s in substrings):
                    return idx
            return fallback

        year_idx = _col(("academic year",), 2)
        sem_idx = _col(("semester",), 4)
        q_idx = _col(("question",), 6)
        code_idx = _col(("course code",), 8)
        fac_idx = _col(("faculty",), 9)

        trs = table.xpath(".//tbody//tr") or table.xpath(".//tr[td]")
        for tr in trs:
            tds = tr.xpath("./td")
            if len(tds) <= max(code_idx, q_idx, fac_idx):
                continue
            row_year = clean_text(tds[year_idx].text_content()).lower() if year_idx < len(tds) else ""
            row_sem = clean_text(tds[sem_idx].text_content()).lower() if sem_idx < len(tds) else ""
            if target_year and row_year and row_year != target_year:
                continue
            if target_sem and row_sem and row_sem != target_sem:
                continue
            code = clean_text(tds[code_idx].text_content()).upper()
            if not code:
                continue
            fac_norm = _norm_faculty(tds[fac_idx].text_content())
            inferred_comp = _infer_component_from_question(tds[q_idx].text_content())
            key = (code, fac_norm, inferred_comp)
            if key not in seen:
                seen.add(key)
                out.append({"course_code": code, "faculty_norm": fac_norm, "component": inferred_comp})
        if out:
            break

    return out


def merge_submitted_into_pending(
    pending_payload: dict[str, Any],
    submitted_records: list[dict[str, str]],
) -> dict[str, Any]:
    """
    Mark matching components in pending_payload as submitted=True and form_token=None.
    Computes accurate submitted_count, total_count, and total_pending.
    """
    courses = pending_payload.get("courses") or []
    submitted_by_exact = {(r["course_code"], r["faculty_norm"], r["component"]) for r in submitted_records}
    submitted_by_course_fac = {(r["course_code"], r["faculty_norm"]) for r in submitted_records}

    # Count how many components share (course_code, faculty_norm)
    pair_counts: dict[tuple[str, str], int] = {}
    for course in courses:
        code = (course.get("course_code") or "").upper()
        for comp in course.get("components") or []:
            pair = (code, _norm_faculty(comp.get("faculty_name") or ""))
            pair_counts[pair] = pair_counts.get(pair, 0) + 1

    total_count = 0
    submitted_count = 0
    for course in courses:
        code = (course.get("course_code") or "").upper()
        for comp in course.get("components") or []:
            total_count += 1
            c_name = (comp.get("component") or "").upper()
            fac_norm = _norm_faculty(comp.get("faculty_name") or "")
            pair = (code, fac_norm)
            is_sub = bool(comp.get("submitted")) or (code, fac_norm, c_name) in submitted_by_exact
            if not is_sub and pair_counts.get(pair, 0) == 1 and pair in submitted_by_course_fac:
                is_sub = True
            comp["submitted"] = is_sub
            if is_sub:
                comp["form_token"] = None
                submitted_count += 1

    return {
        "courses": courses,
        "total_count": total_count,
        "submitted_count": submitted_count,
        "total_pending": max(0, total_count - submitted_count),
    }


def _extract_course_groups(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    grouped: dict[str, dict[str, Any]] = {}
    for row in rows:
        code = row["course_code"]
        if code not in grouped:
            grouped[code] = {
                "course_code": code,
                "course_name": row["course_name"],
                "academic_year": row["academic_year"],
                "semester": row["semester"],
                "components": [],
            }
        grouped[code]["components"].append(
            {
                "item_id": row["item_id"],
                "component": row["component"],
                "section": row["section"],
                "assoc_section": row["assoc_section"],
                "faculty_name": row["faculty_name"],
                "form_token": row["form_token"],
                "submitted": bool(row.get("submitted", False)),
            }
        )
    return list(grouped.values())


def parse_pending_feedback_html(html_text: str, uid: str) -> dict[str, Any]:
    """
    Parse KL ERP Feedback Student Schedule Infos table using lxml.html directly.
    Never exposes raw KL ERP URLs; signs each row path into an opaque form_token
    and emits a deterministic opaque item_id for stable UI state and Save & Next.
    """
    if not html_text:
        return {"courses": [], "total_pending": 0}
    doc = lxml_html.fromstring(html_text)

    empty_nodes = doc.xpath("//*[contains(concat(' ', normalize-space(@class), ' '), ' empty ')]")
    if empty_nodes and "no results" in clean_text(empty_nodes[0].text_content()).lower():
        return {"courses": [], "total_pending": 0}

    rows_out: list[dict[str, Any]] = []
    for table in doc.xpath("//table"):
        headers = [clean_text(th.text_content()).lower() for th in table.xpath(".//thead//th")]
        if not any("course code" in h for h in headers) or not any("component" in h for h in headers):
            continue

        def _col(substrings: tuple[str, ...], fallback: int) -> int:
            for idx, h in enumerate(headers):
                if any(s in h for s in substrings):
                    return idx
            return fallback

        code_idx = _col(("course code",), 1)
        desc_idx = _col(("course desc", "course name"), 2)
        sec_idx = _col(("main section",), 3)
        assoc_idx = _col(("associative",), 4)
        comp_idx = _col(("component",), 5)
        year_idx = _col(("academic year",), 6)
        sem_idx = _col(("semester",), 7)
        click_idx = _col(("click", "faculty"), 9)

        trs = table.xpath(".//tbody//tr") or table.xpath(".//tr[td]")
        for tr in trs:
            tds = tr.xpath("./td")
            if len(tds) <= max(code_idx, comp_idx, click_idx):
                continue
            code = clean_text(tds[code_idx].text_content()).upper()
            if not code or code == "COURSE CODE":
                continue

            anchor_list = tds[click_idx].xpath(".//a")
            if not anchor_list:
                continue
            anchor = anchor_list[0]
            # KL ERP mixes `value="..."` and `href="..."` on <a class="crudjax2">
            raw_url = (anchor.get("value") or anchor.get("href") or "").strip()
            rel_path = _normalize_feedback_path(raw_url)
            if not rel_path:
                continue

            faculty_name = clean_text(anchor.text_content())
            component = clean_text(tds[comp_idx].text_content()).upper()[:16] if comp_idx < len(tds) else ""
            item_id = _make_item_id(uid, rel_path)
            form_token = seal_token(
                {
                    "kind": "form",
                    "uid": uid,
                    "item_id": item_id,
                    "path": rel_path,
                    "course_code": code,
                    "component": component,
                    "faculty_name": faculty_name,
                }
            )
            rows_out.append(
                {
                    "item_id": item_id,
                    "course_code": code,
                    "course_name": clean_text(tds[desc_idx].text_content()) if desc_idx < len(tds) else code,
                    "section": clean_text(tds[sec_idx].text_content()) if sec_idx < len(tds) else "",
                    "assoc_section": clean_text(tds[assoc_idx].text_content()) if assoc_idx < len(tds) else "",
                    "component": component,
                    "academic_year": clean_text(tds[year_idx].text_content()) if year_idx < len(tds) else "",
                    "semester": clean_text(tds[sem_idx].text_content()) if sem_idx < len(tds) else "",
                    "faculty_name": faculty_name,
                    "form_token": form_token,
                }
            )
        if rows_out:
            break

    courses = _extract_course_groups(rows_out)
    total = len(rows_out)
    submitted = sum(1 for r in rows_out if r.get("submitted"))
    return {
        "courses": courses,
        "total_count": total,
        "submitted_count": submitted,
        "total_pending": max(0, total - submitted),
    }


def _extract_question_text(radiogroup_el, fallback_index: int) -> tuple[int, str]:
    """
    KL ERP renders each question as a bare text node directly inside <form>,
    immediately before <div class="form-group field-feedbackstudentresultinfo-{i}-fsri_student_questionaire_info_id">.
    Stops immediately if a prior radiogroup/dynamicmodel container is encountered.
    """
    field_div = radiogroup_el.getparent()
    while field_div is not None and "form-group" not in (field_div.get("class") or ""):
        field_div = field_div.getparent()

    candidates: list[str] = []
    if field_div is not None:
        prev = field_div.getprevious()
        hops = 0
        while prev is not None and hops < 4:
            prev_cls = (prev.get("class") or "").lower()
            prev_id = (prev.get("id") or "").lower()
            if "dynamicmodel-" in prev_cls or "dynamicmodel-" in prev_id or prev.get("role") == "radiogroup":
                break
            tail = clean_text(prev.tail)
            if tail:
                candidates.append(tail)
                break
            if prev.tag in ("p", "b", "strong", "span", "h4", "h5", "div") and "form-group" not in prev_cls:
                txt = clean_text(prev.text_content())
                if txt:
                    candidates.append(txt)
                    break
            prev = prev.getprevious()
            hops += 1

    raw_text = candidates[0] if candidates else f"Question {fallback_index + 1}"
    m = _QUESTION_NUMBER_RE.match(raw_text)
    if m:
        return int(m.group(1)), m.group(2)
    return fallback_index + 1, raw_text


def parse_feedback_form_html(
    html_text: str,
    uid: str,
    meta: Optional[dict[str, Any]] = None,
    csrf_cookie: str = "",
) -> dict[str, Any]:
    """
    Dynamically extract KL ERP feedback <form>, hidden inputs, _csrf, and all
    radio questions using lxml.html directly. Never hardcodes questions.
    """
    if not html_text:
        raise page_error("The ERP returned an empty feedback form.")
    doc = lxml_html.fromstring(html_text)

    forms = doc.xpath("//form[@id='studentfeedbackform']") or doc.xpath(
        "//form[contains(@action, 'savestudentfeedback') or .//input[@type='radio']]"
    )
    if not forms:
        raise page_error("Could not find the feedback form on the ERP page.")
    form = forms[0]

    action = _normalize_feedback_path(form.get("action") or "")
    if not action:
        raise page_error("The feedback form action is missing or not recognized.")

    csrf_nodes = form.xpath(".//input[@type='hidden' and @name='_csrf']")
    csrf = (csrf_nodes[0].get("value") or "").strip() if csrf_nodes else ""
    if not csrf:
        meta_csrf = doc.xpath("//meta[@name='csrf-token']")
        csrf = (meta_csrf[0].get("content") or "").strip() if meta_csrf else ""

    radio_groups = form.xpath(".//div[@role='radiogroup']")
    questions: list[dict[str, Any]] = []
    allowed_options: dict[str, list[str]] = {}
    radio_field_names: set[str] = set()

    for idx, group in enumerate(radio_groups):
        radios = group.xpath(".//input[@type='radio']")
        if not radios:
            continue
        field_name = (radios[0].get("name") or "").strip()
        if not field_name:
            continue
        radio_field_names.add(field_name)

        options: list[dict[str, str]] = []
        valid_values: list[str] = []
        for radio in radios:
            val = (radio.get("value") or "").strip()
            if not val:
                continue
            label_el = radio.getparent()
            label_text = clean_text(label_el.text_content()) if label_el is not None else val
            options.append({"value": val, "label": label_text})
            valid_values.append(val)

        if not options:
            continue

        m_idx = _RADIO_GROUP_INDEX_RE.search(field_name)
        q_idx = int(m_idx.group(1)) if m_idx else idx
        q_num, q_text = _extract_question_text(group, q_idx)
        allowed_options[field_name] = valid_values
        questions.append(
            {
                "index": q_idx,
                "name": field_name,
                "number": q_num,
                "text": q_text,
                "required": True,
                "options": options,
            }
        )

    if not questions:
        raise page_error("No feedback questions were found for this component.")

    hidden_fields: list[list[str]] = []
    for inp in form.xpath(".//input[@type='hidden']"):
        name = (inp.get("name") or "").strip()
        if not name or name == "_csrf" or name in radio_field_names:
            continue
        hidden_fields.append([name, inp.get("value") or ""])

    submit_token = seal_token(
        {
            "kind": "submit",
            "uid": uid,
            "item_id": (meta or {}).get("item_id", ""),
            "action": action,
            "csrf": csrf,
            "csrf_cookie": csrf_cookie,
            "hidden_fields": hidden_fields,
            "allowed_options": allowed_options,
            "referer": (meta or {}).get("path") or PENDING_FEEDBACK_PATH,
        }
    )

    return {
        "submit_token": submit_token,
        "course_code": (meta or {}).get("course_code", ""),
        "component": (meta or {}).get("component", ""),
        "faculty_name": (meta or {}).get("faculty_name", ""),
        "questions": questions,
    }


async def fetch_pending_feedback(client) -> dict[str, Any]:
    from urllib.parse import quote as _quote

    html_text = await get_page(client, PENDING_FEEDBACK_PATH)
    pending = parse_pending_feedback_html(html_text, uid=client.username)
    courses = pending.get("courses") or []
    if not courses:
        return pending

    # Hydrate zero-PII shared Redis faculty map from already-fetched pending rows (fail-open)
    faculty_entries: list[tuple[str, str, str, str, str, str]] = []
    for course in courses:
        y = course.get("academic_year") or ""
        s = course.get("semester") or ""
        code = course.get("course_code") or ""
        for comp in course.get("components") or []:
            main_sec = normalize_section_token(comp.get("section") or "")
            assoc = (comp.get("assoc_section") or "").strip().upper()
            full_sec = f"{main_sec}-{assoc}" if main_sec and assoc else main_sec
            fac = (comp.get("faculty_name") or "").strip()
            c_name = (comp.get("component") or "").strip().upper()
            if y and s and code and c_name and full_sec and fac:
                faculty_entries.append((y, s, code, c_name, full_sec, fac))
    if faculty_entries:
        await batch_write_faculty_map(faculty_entries)

    # Make at most 1 single filtered GET to newest-first `indexindi` (never paginates history!)
    # so submitted items (e.g. 24CC3039) show accurately even on a fresh browser/device.
    sample = courses[0]
    acad_year = sample.get("academic_year") or ""
    semester = sample.get("semester") or ""
    qs_parts = []
    if acad_year:
        qs_parts.append(f"FeedbackStudentResultInfoSearch%5BacademicYear%5D={_quote(acad_year)}")
    if semester:
        qs_parts.append(f"FeedbackStudentResultInfoSearch%5Bsemester%5D={_quote(semester)}")
    submitted_url = f"{SUBMITTED_FEEDBACK_PATH}&{'&'.join(qs_parts)}" if qs_parts else SUBMITTED_FEEDBACK_PATH

    try:
        res = await client.get(submitted_url)
        if getattr(res, "status_code", 200) == 200 and not is_login_page(res.text, str(getattr(res, "url", ""))):
            submitted_records = parse_submitted_feedback_page(res.text, academic_year=acad_year, semester=semester)
            return merge_submitted_into_pending(pending, submitted_records)
    except Exception:
        pass
    return pending


async def fetch_feedback_form(client, form_token: str) -> dict[str, Any]:
    token_data = open_token(
        form_token,
        expected_kind="form",
        expected_uid=client.username,
        max_age_s=FORM_TOKEN_TTL_S,
    )
    rel_path = _normalize_feedback_path(str(token_data.get("path") or ""))
    if not rel_path:
        raise HTTPException(status_code=400, detail="Invalid feedback form path.")
    res = await client.get(
        rel_path,
        headers={
            "X-Requested-With": "XMLHttpRequest",
            "Referer": f"{KLERP_BASE_URL}/{PENDING_FEEDBACK_PATH}",
        },
    )
    if getattr(res, "status_code", 200) != 200:
        raise page_error("The ERP did not return this feedback form. Try again in a moment.")
    if is_login_page(res.text, str(getattr(res, "url", ""))):
        raise HTTPException(status_code=401, detail="Your ERP session ended. Sign in again to continue.")

    # Capture active Yii2 _csrf cookie from response or client jar so POST double-submit always matches
    res_cookies = getattr(res, "cookies", None)
    csrf_cookie = ""
    if res_cookies is not None and hasattr(res_cookies, "get"):
        csrf_cookie = str(res_cookies.get("_csrf") or "")
    if not csrf_cookie:
        client_cookies = getattr(client, "cookies", None)
        if isinstance(client_cookies, dict):
            csrf_cookie = str(client_cookies.get("_csrf") or "")
    return parse_feedback_form_html(res.text, uid=client.username, meta=token_data, csrf_cookie=csrf_cookie)


async def submit_feedback_form(client, submit_token: str, answers: dict[str, str]) -> dict[str, Any]:
    token_data = open_token(
        submit_token,
        expected_kind="submit",
        expected_uid=client.username,
        max_age_s=SUBMIT_TOKEN_TTL_S,
    )
    action = _normalize_feedback_path(str(token_data.get("action") or ""))
    if not action:
        raise HTTPException(status_code=400, detail="Invalid feedback submit target.")

    allowed_options: dict[str, list[str]] = token_data.get("allowed_options") or {}
    if not allowed_options:
        raise HTTPException(status_code=400, detail="Feedback form options are missing.")

    cleaned_answers: dict[str, str] = {}
    for field_name, valid_values in allowed_options.items():
        chosen = str(answers.get(field_name) or "").strip()
        if not chosen:
            raise HTTPException(status_code=400, detail="Please answer every required question before saving.")
        if chosen not in valid_values:
            raise HTTPException(status_code=400, detail="Invalid answer option selected.")
        cleaned_answers[field_name] = chosen

    csrf = str(token_data.get("csrf") or "")
    csrf_cookie = str(token_data.get("csrf_cookie") or "")
    client_cookies = getattr(client, "cookies", None)
    if csrf_cookie and isinstance(client_cookies, dict):
        client_cookies["_csrf"] = csrf_cookie

    # Use a dict so KLERPClient.request_raw's auto-relogin CSRF refresh (`{**data, "_csrf": ...}`) works cleanly
    payload: dict[str, str] = {}
    if csrf:
        payload["_csrf"] = csrf
    for pair in token_data.get("hidden_fields") or []:
        if isinstance(pair, list) and len(pair) == 2:
            payload[str(pair[0])] = str(pair[1])
    payload.update(cleaned_answers)

    # Point Referer to PENDING_FEEDBACK_PATH so Yii2 redirect(referrer) lands on the schedule list,
    # never back on the modal URL. Omit X-CSRF-Token so auto-relogin never sends a stale header.
    headers = {
        "X-Requested-With": "XMLHttpRequest",
        "Referer": f"{KLERP_BASE_URL}/{PENDING_FEEDBACK_PATH}",
    }

    res = await client.post(action, data=payload, headers=headers)
    status_code = int(getattr(res, "status_code", 200))
    body_text = getattr(res, "text", "") or ""
    final_url = str(getattr(res, "url", ""))

    if is_login_page(body_text, final_url):
        raise HTTPException(status_code=401, detail="Your ERP session ended. Sign in again to continue.")
    if status_code >= 400:
        raise page_error("The ERP rejected this feedback submission. Try again in a moment.")

    low = body_text.lower()
    # Reject silent validation re-renders where the ERP returns 200 with the form still intact
    if (
        "has-error" in low
        or "cannot be blank" in low
        or "error saving" in low
        or 'id="studentfeedbackform"' in low
        or "savestudentfeedback" in low
    ):
        raise HTTPException(
            status_code=400,
            detail="The ERP did not accept the feedback answers. Refresh and try again.",
        )

    return {"submitted": True}
