from __future__ import annotations

import asyncio
import json
import httpx

from api.scrapers import courses as courses_mod


def test_extract_handout_credits_integer_and_decimal_variants():
    html_int = "<table><tr><th><b>Course Credits :</b></th><td><span>4</span></td></tr></table>"
    assert courses_mod.extract_handout_credits(html_int) == (4.0, "ok")

    html_half = "<table><tr><td>Credit</td><td>1.5</td></tr></table>"
    assert courses_mod.extract_handout_credits(html_half) == (1.5, "ok")

    html_zero = "<table><tr><th>Total Credits</th><td>0</td></tr></table>"
    assert courses_mod.extract_handout_credits(html_zero) == (0.0, "ok")

    html_four_col = (
        "<table><tr>"
        "<td>Course Code</td><td>24PH1006</td>"
        "<td>Cr.</td><td>3.5</td>"
        "</tr></table>"
    )
    assert courses_mod.extract_handout_credits(html_four_col) == (3.5, "ok")


def test_extract_handout_credits_ltps_fallback():
    html = (
        "<table>"
        "<tr><th>L-T-P-S</th><td>3-0-2-0</td></tr>"
        "<tr><th>Credits</th><td>-</td></tr>"
        "</table>"
    )
    assert courses_mod.extract_handout_credits(html) == (4.0, "ltps_fallback")


def test_extract_handout_credits_missing_and_login_redirect():
    assert courses_mod.extract_handout_credits("") == (None, "handout_not_uploaded")
    assert courses_mod.extract_handout_credits("<div>Handout not uploaded yet</div>") == (
        None,
        "handout_not_uploaded",
    )
    assert courses_mod.extract_handout_credits('<input name="LoginForm[username]" />') == (
        None,
        "redirect_to_login",
    )
    assert courses_mod.extract_handout_credits("<table><tr><td>Name</td><td>Test</td></tr></table>") == (
        None,
        "parse_miss",
    )


def test_redis_credit_cache_keys_are_zero_pii_and_batch_read_write(monkeypatch):
    seen_commands: list[list] = []
    store: dict[str, str] = {
        "easyklerp:course_credits:v1:29:2:24PH1006": json.dumps({"credits": 3.0}),
    }

    def handler(request: httpx.Request) -> httpx.Response:
        cmds = json.loads(request.content.decode("utf-8"))
        seen_commands.extend(cmds)
        results = []
        for cmd in cmds:
            if cmd[0] == "MGET":
                results.append({"result": [store.get(k) for k in cmd[1:]]})
            elif cmd[0] == "SET":
                store[cmd[1]] = cmd[2]
                results.append({"result": "OK"})
        return httpx.Response(200, json=results)

    mock_client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    monkeypatch.setattr(courses_mod, "get_redis_credentials", lambda: ("https://fake.upstash.io", "tok"))
    monkeypatch.setattr(courses_mod, "get_redis_http", lambda: mock_client)

    async def _run():
        try:
            hits = await courses_mod._batch_read_cached_credits("29", "2", ["24PH1006", "24MT2012"])
            assert hits == {"24PH1006": (3.0, True)}
            await courses_mod._batch_write_cached_credits("29", "2", {"24MT2012": 4.0}, ["24EMPTY"])
            assert json.loads(store["easyklerp:course_credits:v1:29:2:24MT2012"]) == {"credits": 4.0}
            assert json.loads(store["easyklerp:course_credits:v1:29:2:24EMPTY"]) == {"miss": True}
            # Positive TTL = 30 days, negative TTL = 20 min
            set_cmds = [c for c in seen_commands if c[0] == "SET"]
            by_key = {c[1]: c for c in set_cmds}
            assert by_key["easyklerp:course_credits:v1:29:2:24MT2012"][4] == 2_592_000
            assert by_key["easyklerp:course_credits:v1:29:2:24EMPTY"][4] == 1_200
            # Zero PII in keys
            for k in store:
                assert k.startswith("easyklerp:course_credits:v1:")
        finally:
            await mock_client.aclose()

    asyncio.run(_run())
