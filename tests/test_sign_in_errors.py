"""Which error of the ERP's sign-in page the student gets to see."""
import asyncio

import httpx
import pytest
from fastapi import HTTPException

from api import auth


def login_page(user_error: str = "", captcha_error: str = "") -> str:
    # Like the real page: its script always contains the captcha error
    return f"""<html><body><form id="login-form">
    <input type="hidden" name="_csrf" value="t">
    <div class="form-group field-loginFormPasswordID"><input name="LoginForm[password]">
      <div class="help-block">{user_error}</div></div>
    <div class="form-group field-loginFormCaptcha"><img id="loginFormCaptcha-image" src="/captcha">
      <input name="LoginForm[captcha]"><div class="help-block">{captcha_error}</div></div>
    </form><script>yii.validation.captcha(value, {{"message":"The verification code is incorrect."}});</script>
    </body></html>"""


def refuse(monkeypatch, page: str, auto: bool) -> tuple[str, int]:
    posts = []

    def answer(request: httpx.Request) -> httpx.Response:
        if request.method == "POST":
            posts.append(request)
        return httpx.Response(200, text=page)

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        auth.httpx, "AsyncClient", lambda **kw: real_client(transport=httpx.MockTransport(answer), **kw)
    )
    monkeypatch.setattr(auth, "_OCR_ENGINE", object())
    monkeypatch.setattr(auth, "solve_captcha_bytes", lambda _png: "abcd")
    monkeypatch.setattr(auth, "is_circuit_open", lambda: (False, 0))
    with pytest.raises(HTTPException) as caught:
        asyncio.run(
            auth.perform_klerp_login(
                "2400000001", "placeholder", captcha="abcd", preauth={"csrf": "t"}, auto_solve=auto, max_retries=3
            )
        )
    return caught.value.detail, len(posts)


def test_wrong_captcha_typed_by_the_student(monkeypatch):
    page = login_page(captcha_error="The verification code is incorrect.")
    assert refuse(monkeypatch, page, auto=False) == (auth.CAPTCHA_WRONG, 1)


def test_captcha_that_could_not_be_filled_in(monkeypatch):
    page = login_page(captcha_error="The verification code is incorrect.")
    assert refuse(monkeypatch, page, auto=True) == (auth.CAPTCHA_NOT_READ, 3)


@pytest.mark.parametrize("error", ["Incorrect username or password.", "Password is not valid."])
def test_wrong_password_is_not_called_a_captcha_mistake_or_tried_again(monkeypatch, error):
    assert refuse(monkeypatch, login_page(user_error=error), auto=True) == (auth.WRONG_CREDENTIALS, 1)


def test_other_errors_are_shown_in_the_words_of_the_erp(monkeypatch):
    detail, tries = refuse(monkeypatch, login_page(user_error="Your account is blocked."), auto=True)
    assert "Your account is blocked." in detail
    assert tries == 1


def test_refusal_without_a_reason(monkeypatch):
    assert refuse(monkeypatch, login_page(), auto=False)[0] == auth.SIGN_IN_REFUSED
