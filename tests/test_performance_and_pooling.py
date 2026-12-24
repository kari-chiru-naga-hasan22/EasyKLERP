import asyncio
from unittest.mock import AsyncMock, patch
import pytest
from starlette.requests import Request
from starlette.responses import Response

from api.auth import KLERPClient, _USER_LAST_COOKIES, _USER_RELOGIN_LOCKS
from api.scrapers import extract_grid_page_urls, fetch_paginated_grid

SAMPLE_GRIDVIEW_PAGE1 = """
<div id="grid">
  <div class="summary">Showing <b>1-20</b> of <b>47</b> items.</div>
  <table class="table">
    <thead><tr><th>#</th><th>Code</th><th>Name</th></tr></thead>
    <tbody>
      <tr><td>1</td><td>24EC2229F</td><td>WSN</td></tr>
    </tbody>
  </table>
  <ul class="pagination">
    <li class="prev disabled"><span>&laquo;</span></li>
    <li class="active"><a href="/index.php?r=test&page=1" data-page="0">1</a></li>
    <li><a href="/index.php?r=test&page=2" data-page="1">2</a></li>
    <li><a href="/index.php?r=test&page=3" data-page="2">3</a></li>
    <li class="next"><a href="/index.php?r=test&page=2" data-page="1">&raquo;</a></li>
    <li class="last"><a href="/index.php?r=test&page=3" data-page="2">Last</a></li>
  </ul>
</div>
"""

SAMPLE_GRIDVIEW_NONSTANDARD = """
<div id="grid">
  <table class="table">
    <tbody><tr><td>Row</td></tr></tbody>
  </table>
  <ul class="pagination">
    <li class="next"><a href="/index.php?r=test&seq=next">&raquo;</a></li>
  </ul>
</div>
"""


def test_extract_grid_page_urls_calculates_pages():
    urls = extract_grid_page_urls(SAMPLE_GRIDVIEW_PAGE1, max_pages=10)
    assert len(urls) == 2
    assert "page=2" in urls[0]
    assert "page=3" in urls[1]


def test_extract_grid_page_urls_returns_empty_when_nonstandard():
    urls = extract_grid_page_urls(SAMPLE_GRIDVIEW_NONSTANDARD)
    assert urls == []


@pytest.mark.anyio
async def test_fetch_paginated_grid_parallel():
    # Mock client with parallel calls
    class DummyClient:
        def __init__(self):
            self.calls = []

        async def get(self, url: str):
            self.calls.append(url)
            mock_res = AsyncMock()
            mock_res.status_code = 200
            p_num = "2" if "page=2" in url else "3"
            mock_res.text = f"<html><body>Page {p_num}</body></html>"
            return mock_res

    client = DummyClient()
    pages = await fetch_paginated_grid(client, SAMPLE_GRIDVIEW_PAGE1, max_pages=5)
    assert len(pages) == 3
    assert pages[0] == SAMPLE_GRIDVIEW_PAGE1
    assert "Page 2" in pages[1]
    assert "Page 3" in pages[2]
    assert len(client.calls) == 2


@pytest.mark.anyio
async def test_klerp_client_relogin_deduplication(signed_in_cookies):
    # Verify that concurrent relogin calls for the same user only trigger perform_klerp_login once
    cookie = "; ".join(f"{k}={v}" for k, v in signed_in_cookies.items()).encode()
    scope = {"type": "http", "path": "/", "headers": [(b"cookie", cookie)], "scheme": "http", "server": ("testserver", 80)}
    req = Request(scope)
    res = Response()
    client = KLERPClient(req, res)
    client.creds_data = {"username": "test_student", "password": "secure_password"}
    client.username = "test_student"

    # Reset tracking
    _USER_LAST_COOKIES.clear()
    _USER_RELOGIN_LOCKS.clear()

    login_call_count = 0

    async def mock_perform_login(*args, **kwargs):
        nonlocal login_call_count
        login_call_count += 1
        await asyncio.sleep(0.05)
        return {"PHPSESSID": f"token_{login_call_count}"}

    with patch("api.auth.perform_klerp_login", side_effect=mock_perform_login):
        # Fire 5 concurrent relogins
        await asyncio.gather(
            client._relogin(),
            client._relogin(),
            client._relogin(),
            client._relogin(),
            client._relogin(),
        )

    # All 5 calls completed, but perform_klerp_login was only called once due to the lock
    assert login_call_count == 1
    assert client.cookies.get("PHPSESSID") == "token_1"
    assert client.relogged is True
