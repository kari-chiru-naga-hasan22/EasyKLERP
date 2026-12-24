"""Long scans travel in parts, because the host refuses answers above 4.5 MB."""
import re
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

import api.index as api_index

SCAN = b"%PDF-1.7 " + bytes(range(256)) * 30000  # 7.7 MB
URL = "/api/exams/booklet/pdf?url=index.php?r=scan"


def erp(ranges: bool, content: bytes = SCAN, status: int = 200):
    calls = []

    async def _get(_self, _url, headers=None, **_):
        calls.append(headers)
        if ranges:
            start, end = map(int, re.match(r"bytes=(\d+)-(\d+)", headers["Range"]).groups())
            if start >= len(content):
                return SimpleNamespace(status_code=416, content=b"", headers={})
            piece = content[start : end + 1]
            return SimpleNamespace(
                status_code=206,
                content=piece,
                headers={"content-range": f"bytes {start}-{start + len(piece) - 1}/{len(content)}"},
            )
        return SimpleNamespace(status_code=status, content=content, headers={})

    return _get, calls


@pytest.fixture(autouse=True)
def nothing_kept():
    api_index._recent_pdfs.clear()


@pytest.mark.parametrize("ranges", [True, False])
def test_the_parts_make_the_whole_file(signed_in_cookies, ranges):
    get, calls = erp(ranges)
    with patch.object(api_index.KLERPClient, "get", get):
        web = TestClient(api_index.app, cookies=signed_in_cookies)
        joined, part = b"", 0
        while not joined or len(joined) < size:
            answer = web.get(f"{URL}&part={part}")
            assert answer.status_code == 200 and len(answer.content) < 4_500_000
            size = int(answer.headers["x-file-size"])
            joined += answer.content
            part += 1
    assert joined == SCAN and part == 3
    # Without part support on the ERP the file is still read from there only once
    assert len(calls) == (3 if ranges else 1)


@pytest.mark.parametrize(("content", "status"), [(b"<html>error</html>", 200), (b"%PDF-1.4", 404)])
def test_anything_but_a_pdf_is_an_error(signed_in_cookies, content, status):
    get, _ = erp(False, content, status)
    with patch.object(api_index.KLERPClient, "get", get):
        answer = TestClient(api_index.app, cookies=signed_in_cookies).get(URL)
    assert answer.status_code >= 500 and "scan of this answer script" in answer.text


def test_one_student_never_gets_the_file_kept_for_another(signed_in_cookies):
    api_index._keep_pdf(("somebody-else", "index.php?r=scan"), b"%PDF someone else")
    get, _ = erp(False, b"%PDF mine")
    with patch.object(api_index.KLERPClient, "get", get):
        answer = TestClient(api_index.app, cookies=signed_in_cookies).get(URL)
    assert answer.content == b"%PDF mine"


def test_the_kept_files_stay_small():
    for n in range(10):
        api_index._keep_pdf(("me", str(n)), b"x" * 15_000_000)
    assert sum(len(c) for _, c in api_index._recent_pdfs.values()) <= api_index._PDF_KEEP_BYTES


def test_question_papers_travel_in_parts_too(signed_in_cookies):
    get, _ = erp(True)
    with patch.object(api_index.KLERPClient, "get", get):
        web = TestClient(api_index.app, cookies=signed_in_cookies)
        answer = web.get("/api/exams/qp/asset?url=index.php?r=paper&part=2")
    assert answer.content == SCAN[2 * api_index.PDF_PART_BYTES :]
