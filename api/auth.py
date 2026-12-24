from __future__ import annotations

import asyncio
import base64
import contextvars
import io
import json
import os
import time
from typing import Any, Optional
from urllib.parse import urljoin

from pathlib import Path

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

def get_terminal_erp_creds() -> Optional[dict[str, str]]:
    """Load ERP student credentials stored by C:\\Education\\vs\\terminal in ~/.kl_erp/config.json."""
    cfg_path = Path.home() / ".kl_erp" / "config.json"
    if cfg_path.exists():
        try:
            with open(cfg_path, "r", encoding="utf-8") as f:
                data = json.load(f)
                u = data.get("username")
                p = data.get("password")
                if u and p:
                    return {"username": str(u).strip(), "password": str(p)}
        except Exception:
            pass
    return None

import httpx
from bs4 import BeautifulSoup
from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, Response
from pydantic import BaseModel

try:
    from PIL import Image
except ImportError:  # pragma: no cover
    Image = None  # type: ignore

try:
    import ddddocr
    _OCR_ENGINE = ddddocr.DdddOcr(show_ad=False)
except Exception:  # pragma: no cover - optional in lightweight test environments
    _OCR_ENGINE = None

KLERP_BASE_URL = os.getenv("KLERP_BASE_URL", "https://newerp.kluniversity.in").rstrip("/")
LOGIN_URL = f"{KLERP_BASE_URL}/index.php?r=site%2Flogin"
CAPTCHA_FALLBACK_URL = f"{KLERP_BASE_URL}/index.php?r=site%2Fcaptcha"

COOKIE_PREAUTH = "klerp_preauth"
COOKIE_SESSION = "klerp_session"
COOKIE_CREDS = "klerp_creds"

# Process-stable fallback for local dev only; set EASYKLERP_SECRET_KEY in Vercel env vars
_ENV_KEY = os.getenv("EASYKLERP_SECRET_KEY", "").strip()
_FERNET = Fernet(_ENV_KEY.encode("utf-8")) if _ENV_KEY else Fernet(Fernet.generate_key())

DEFAULT_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/130.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-IN,en;q=0.9",
}

router = APIRouter(prefix="/api/auth", tags=["auth"])

# Per-request KLERP round-trip latency tracking for X-KLERP-Latency-Ms header
KLERP_LATENCY_MS_VAR: contextvars.ContextVar[Optional[int]] = contextvars.ContextVar(
    "klerp_latency_ms", default=None
)

# Explicit tight timeouts well inside Vercel serverless execution limits
KLERP_TIMEOUT = httpx.Timeout(12.0, connect=5.0, read=12.0, write=5.0, pool=5.0)

# Lightweight per-instance circuit breaker (3 failures in 15s -> open for 15s)
_CB_FAILURE_TIMESTAMPS: list[float] = []
_CB_OPEN_UNTIL: float = 0.0
_CB_THRESHOLD = 3
_CB_WINDOW_S = 15.0
_CB_OPEN_DURATION_S = 15.0


class KlerpTimeoutError(Exception):
    def __init__(self, message: str, latency_ms: int = 0, retry_after_s: int = 5):
        super().__init__(message)
        self.message = message
        self.latency_ms = latency_ms
        self.retry_after_s = retry_after_s


class KlerpUnavailableError(Exception):
    def __init__(
        self,
        message: str,
        upstream_status: Optional[int] = None,
        latency_ms: int = 0,
        circuit_open: bool = False,
        retry_after_s: int = 10,
    ):
        super().__init__(message)
        self.message = message
        self.upstream_status = upstream_status
        self.latency_ms = latency_ms
        self.circuit_open = circuit_open
        self.retry_after_s = retry_after_s


def is_circuit_open() -> tuple[bool, int]:
    global _CB_OPEN_UNTIL
    now = time.time()
    if _CB_OPEN_UNTIL > now:
        return True, max(1, int(_CB_OPEN_UNTIL - now))
    return False, 0


def record_klerp_failure() -> None:
    global _CB_OPEN_UNTIL
    now = time.time()
    _CB_FAILURE_TIMESTAMPS[:] = [ts for ts in _CB_FAILURE_TIMESTAMPS if now - ts <= _CB_WINDOW_S]
    _CB_FAILURE_TIMESTAMPS.append(now)
    if len(_CB_FAILURE_TIMESTAMPS) >= _CB_THRESHOLD:
        _CB_OPEN_UNTIL = now + _CB_OPEN_DURATION_S


def record_klerp_success() -> None:
    global _CB_OPEN_UNTIL
    _CB_FAILURE_TIMESTAMPS.clear()
    _CB_OPEN_UNTIL = 0.0


def reset_circuit_breaker() -> None:
    record_klerp_success()


def is_klerp_gateway_error(status_code: int, body_text: str = "") -> bool:
    if status_code in (500, 502, 503, 504):
        return True
    if status_code >= 400 and body_text:
        low = body_text.lower()
        return any(
            marker in low
            for marker in ("service unavailable", "bad gateway", "under maintenance", "502 bad gateway", "503 service")
        )
    return False


def _is_secure_cookie(request: Optional[Request] = None) -> bool:
    if os.getenv("VERCEL") or os.getenv("EASYKLERP_SECURE_COOKIES") == "1":
        return True
    if request is not None:
        proto = request.headers.get("x-forwarded-proto", request.url.scheme)
        return proto == "https"
    return False


def encrypt_payload(payload: dict[str, Any]) -> str:
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    return _FERNET.encrypt(raw).decode("utf-8")


def decrypt_payload(token: Optional[str]) -> Optional[dict[str, Any]]:
    if not token:
        return None
    try:
        raw = _FERNET.decrypt(token.encode("utf-8"))
        return json.loads(raw.decode("utf-8"))
    except (InvalidToken, ValueError, TypeError):
        return None


def composite_captcha_white_bg(png_bytes: bytes) -> bytes:
    """KLERP serves transparent-background palette PNG captchas; composite onto white RGB."""
    if Image is None:
        return png_bytes
    try:
        with Image.open(io.BytesIO(png_bytes)) as img:
            rgba = img.convert("RGBA")
            white_bg = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
            composited = Image.alpha_composite(white_bg, rgba).convert("RGB")
            buf = io.BytesIO()
            composited.save(buf, format="PNG")
            return buf.getvalue()
    except Exception:
        return png_bytes


def solve_captcha_bytes(png_bytes: bytes) -> str:
    if _OCR_ENGINE is None:
        raise RuntimeError("ddddocr engine is not installed in this runtime")
    cleaned = composite_captcha_white_bg(png_bytes)
    text = _OCR_ENGINE.classification(cleaned)
    return (text or "").strip().lower()


def extract_cookies_dict(client: httpx.AsyncClient) -> dict[str, str]:
    out: dict[str, str] = {}
    try:
        for c in client.cookies.jar:
            out[c.name] = c.value
    except Exception:
        try:
            for k, v in client.cookies.items():
                out[k] = v
        except Exception:
            pass
    return out


def is_login_page(html: str, final_url: str = "") -> bool:
    if "site%2Flogin" in final_url or "site/login" in final_url:
        return True
    markers = (
        'id="loginFormUserNameID"',
        'name="LoginForm[username]"',
        "loginFormCaptcha-image",
    )
    return any(m in html for m in markers)


def extract_login_form_meta(html: str) -> tuple[str, str]:
    soup = BeautifulSoup(html, "html.parser")
    csrf_input = soup.find("input", {"name": "_csrf"})
    csrf = csrf_input["value"] if csrf_input and csrf_input.has_attr("value") else ""
    img = soup.find("img", {"id": "loginFormCaptcha-image"})
    captcha_src = img["src"] if img and img.has_attr("src") else "/index.php?r=site%2Fcaptcha"
    return csrf, urljoin(f"{KLERP_BASE_URL}/", captcha_src)


async def perform_klerp_login(
    username: str,
    password: str,
    captcha: Optional[str] = None,
    preauth: Optional[dict[str, Any]] = None,
    auto_solve: bool = False,
    max_retries: int = 10,
) -> dict[str, str]:
    """Authenticate against KLERP and return fresh cookies dict."""
    open_now, retry_after = is_circuit_open()
    if open_now:
        raise KlerpUnavailableError(
            "Official KL ERP (newerp.kluniversity.in) is currently down or not responding.",
            circuit_open=True,
            retry_after_s=retry_after,
        )

    attempts = max_retries if auto_solve else 1
    last_error = "Unable to authenticate with KLERP."

    for attempt in range(1, attempts + 1):
        t0 = time.perf_counter()
        try:
            async with httpx.AsyncClient(
                headers=DEFAULT_HEADERS, follow_redirects=True, timeout=KLERP_TIMEOUT
            ) as client:
                if preauth and attempt == 1 and not auto_solve:
                    for k, v in preauth.get("cookies", {}).items():
                        client.cookies.set(k, v)
                    csrf = preauth.get("csrf", "")
                    solved_captcha = (captcha or "").strip().lower()
                else:
                    login_page = await client.get(LOGIN_URL)
                    if is_klerp_gateway_error(login_page.status_code, login_page.text):
                        record_klerp_failure()
                        raise KlerpUnavailableError(
                            "Official KL ERP (newerp.kluniversity.in) is currently down or not responding.",
                            upstream_status=login_page.status_code,
                            latency_ms=int((time.perf_counter() - t0) * 1000),
                        )
                    csrf, captcha_url = extract_login_form_meta(login_page.text)
                    captcha_res = await client.get(captcha_url)
                    if auto_solve:
                        solved_captcha = solve_captcha_bytes(captcha_res.content)
                    else:
                        solved_captcha = (captcha or "").strip().lower()

                payload = {
                    "_csrf": csrf,
                    "LoginForm[username]": username.strip(),
                    "LoginForm[password]": password,
                    "LoginForm[captcha]": solved_captcha,
                    "LoginForm[qr_code]": "",
                }
                res = await client.post(
                    LOGIN_URL,
                    data=payload,
                    headers={"Referer": "https://newerp.kluniversity.in/index.php"},
                )
                latency_ms = int((time.perf_counter() - t0) * 1000)
                if is_klerp_gateway_error(res.status_code, res.text):
                    record_klerp_failure()
                    raise KlerpUnavailableError(
                        "Official KL ERP (newerp.kluniversity.in) is currently down or not responding.",
                        upstream_status=res.status_code,
                        latency_ms=latency_ms,
                    )
                record_klerp_success()
                KLERP_LATENCY_MS_VAR.set(latency_ms)
                body_lower = res.text.lower()

                if not is_login_page(res.text, str(res.url)):
                    cookies = extract_cookies_dict(client)
                    if "PHPSESSID" not in cookies:
                        raise KlerpUnavailableError(
                            "Official KL ERP login succeeded but session cookie was missing.",
                            upstream_status=res.status_code,
                            latency_ms=latency_ms,
                        )
                    return cookies

                if (
                    "incorrect username or password" in body_lower
                    or "invalid username" in body_lower
                    or "wrong password" in body_lower
                ):
                    raise HTTPException(status_code=401, detail="Incorrect ERP username or password.")

                if "verification code is incorrect" in body_lower or "captcha" in body_lower:
                    last_error = "Captcha verification failed. Please retry."
                    continue

                last_error = "KLERP rejected the login attempt."
        except httpx.TimeoutException:
            latency_ms = int((time.perf_counter() - t0) * 1000)
            record_klerp_failure()
            raise KlerpTimeoutError(
                "Official KL ERP (newerp.kluniversity.in) is taking too long to respond.",
                latency_ms=latency_ms,
            )
        except httpx.RequestError:
            latency_ms = int((time.perf_counter() - t0) * 1000)
            record_klerp_failure()
            raise KlerpUnavailableError(
                "Official KL ERP (newerp.kluniversity.in) is currently down or not responding.",
                latency_ms=latency_ms,
            )

    raise HTTPException(status_code=401, detail=last_error)


_USER_RELOGIN_LOCKS: dict[str, asyncio.Lock] = {}
_USER_LAST_COOKIES: dict[str, tuple[float, dict[str, str]]] = {}


class KLERPClient:
    """Stateless async KLERP proxy with transparent ddddocr auto-relogin and connection pooling."""

    def __init__(self, request: Request, response: Response):
        self.request = request
        self.response = response
        self.session_data = decrypt_payload(request.cookies.get(COOKIE_SESSION))
        self.creds_data = decrypt_payload(request.cookies.get(COOKIE_CREDS))
        self.relogged = False
        self.username = (self.session_data or {}).get("username") or (self.creds_data or {}).get("username") or "student"

        if not self.session_data and not self.creds_data:
            # Check terminal ERP credentials if available locally
            terminal_creds = get_terminal_erp_creds()
            if terminal_creds:
                self.creds_data = terminal_creds
                sess_path = Path.home() / ".kl_erp" / "session.json"
                cached_cookies = {}
                if sess_path.exists():
                    try:
                        with open(sess_path, "r", encoding="utf-8") as f:
                            cached_cookies = json.load(f).get("cookies", {})
                    except Exception:
                        pass
                self.session_data = {"username": terminal_creds["username"], "cookies": cached_cookies}

        if not self.session_data and not self.creds_data:
            raise HTTPException(status_code=401, detail="Not authenticated with KLERP.")

        self.cookies: dict[str, str] = dict((self.session_data or {}).get("cookies", {}))
        self._http_client: Optional[httpx.AsyncClient] = None

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc_val, exc_tb):
        await self.close()

    async def get_http_client(self) -> httpx.AsyncClient:
        if self._http_client is None or self._http_client.is_closed:
            self._http_client = httpx.AsyncClient(
                headers=dict(DEFAULT_HEADERS),
                cookies=self.cookies,
                follow_redirects=True,
                timeout=KLERP_TIMEOUT,
                limits=httpx.Limits(max_connections=20, max_keepalive_connections=12),
            )
        return self._http_client

    async def close(self) -> None:
        if self._http_client and not self._http_client.is_closed:
            await self._http_client.aclose()
            self._http_client = None

    async def _relogin(self) -> None:
        await self.close()
        if not self.creds_data:
            raise HTTPException(
                status_code=401,
                detail="KLERP session expired. Please sign in again.",
            )
        uname = self.creds_data.get("username", "") or self.username
        if uname not in _USER_RELOGIN_LOCKS:
            _USER_RELOGIN_LOCKS[uname] = asyncio.Lock()
        lock = _USER_RELOGIN_LOCKS[uname]

        async with lock:
            cached = _USER_LAST_COOKIES.get(uname)
            if cached and (time.time() - cached[0] < 15.0) and cached[1]:
                self.cookies = dict(cached[1])
                self.relogged = True
                return

            fresh_cookies = await perform_klerp_login(
                username=self.creds_data["username"],
                password=self.creds_data["password"],
                auto_solve=True,
                max_retries=6,
            )
            self.cookies = fresh_cookies
            self.relogged = True
            _USER_LAST_COOKIES[uname] = (time.time(), fresh_cookies)

            token = encrypt_payload({"cookies": fresh_cookies, "username": self.creds_data["username"]})
            self.response.set_cookie(
                key=COOKIE_SESSION,
                value=token,
                max_age=60 * 60 * 24 * 7,
                httponly=True,
                samesite="lax",
                secure=_is_secure_cookie(self.request),
            )
            # Sync with terminal session file if available
            try:
                sess_path = Path.home() / ".kl_erp" / "session.json"
                sess_path.parent.mkdir(parents=True, exist_ok=True)
                with open(sess_path, "w", encoding="utf-8") as f:
                    json.dump({"cookies": fresh_cookies, "timestamp": time.time()}, f, indent=2)
            except Exception:
                pass

    def _build_url(self, path_or_url: str) -> str:
        if path_or_url.startswith("http://") or path_or_url.startswith("https://"):
            return path_or_url
        return urljoin(f"{KLERP_BASE_URL}/", path_or_url.lstrip("/"))

    async def request_raw(
        self,
        method: str,
        path_or_url: str,
        *,
        params: Optional[dict[str, Any]] = None,
        data: Optional[dict[str, Any]] = None,
        headers: Optional[dict[str, str]] = None,
        retry_on_expiry: bool = True,
    ) -> httpx.Response:
        open_now, retry_after = is_circuit_open()
        if open_now:
            raise KlerpUnavailableError(
                "Official KL ERP (newerp.kluniversity.in) is currently down or not responding.",
                circuit_open=True,
                retry_after_s=retry_after,
            )

        if not self.cookies and self.creds_data:
            await self._relogin()

        url = self._build_url(path_or_url)
        client = await self.get_http_client()
        t0 = time.perf_counter()
        try:
            res = await client.request(method, url, params=params, data=data, headers=headers)
        except (httpx.RemoteProtocolError, httpx.ReadError) as exc:
            # At most 1 quick retry for transient dropped sockets on idempotent GET calls
            if method.upper() == "GET":
                await asyncio.sleep(0.3)
                await self.close()
                client = await self.get_http_client()
                try:
                    res = await client.request(method, url, params=params, data=data, headers=headers)
                except httpx.TimeoutException:
                    latency_ms = int((time.perf_counter() - t0) * 1000)
                    record_klerp_failure()
                    raise KlerpTimeoutError(
                        "Official KL ERP (newerp.kluniversity.in) is taking too long to respond.",
                        latency_ms=latency_ms,
                    )
                except httpx.RequestError:
                    latency_ms = int((time.perf_counter() - t0) * 1000)
                    record_klerp_failure()
                    raise KlerpUnavailableError(
                        "Official KL ERP (newerp.kluniversity.in) is currently down or not responding.",
                        latency_ms=latency_ms,
                    )
            else:
                latency_ms = int((time.perf_counter() - t0) * 1000)
                record_klerp_failure()
                raise KlerpUnavailableError(
                    f"Official KL ERP (newerp.kluniversity.in) dropped the connection: {exc}",
                    latency_ms=latency_ms,
                )
        except httpx.TimeoutException:
            latency_ms = int((time.perf_counter() - t0) * 1000)
            record_klerp_failure()
            raise KlerpTimeoutError(
                "Official KL ERP (newerp.kluniversity.in) is taking too long to respond.",
                latency_ms=latency_ms,
            )
        except httpx.RequestError:
            latency_ms = int((time.perf_counter() - t0) * 1000)
            record_klerp_failure()
            raise KlerpUnavailableError(
                "Official KL ERP (newerp.kluniversity.in) is currently down or not responding.",
                latency_ms=latency_ms,
            )

        latency_ms = int((time.perf_counter() - t0) * 1000)
        if is_klerp_gateway_error(res.status_code, res.text):
            record_klerp_failure()
            raise KlerpUnavailableError(
                "Official KL ERP (newerp.kluniversity.in) is currently down or not responding.",
                upstream_status=res.status_code,
                latency_ms=latency_ms,
            )

        record_klerp_success()
        KLERP_LATENCY_MS_VAR.set(latency_ms)
        resp_obj = getattr(self, "response", None)
        if resp_obj is not None and hasattr(resp_obj, "headers"):
            resp_obj.headers["X-KLERP-Latency-Ms"] = str(latency_ms)

        for k, v in extract_cookies_dict(client).items():
            self.cookies[k] = v

        if retry_on_expiry and is_login_page(res.text, str(res.url)):
            await self._relogin()
            return await self.request_raw(
                method,
                path_or_url,
                params=params,
                data=data,
                headers=headers,
                retry_on_expiry=False,
            )

        return res

    async def get(
        self,
        path_or_url: str,
        *,
        params: Optional[dict[str, Any]] = None,
        headers: Optional[dict[str, str]] = None,
    ) -> httpx.Response:
        return await self.request_raw("GET", path_or_url, params=params, headers=headers)

    async def post(
        self,
        path_or_url: str,
        *,
        data: Optional[dict[str, Any]] = None,
        params: Optional[dict[str, Any]] = None,
        headers: Optional[dict[str, str]] = None,
    ) -> httpx.Response:
        return await self.request_raw("POST", path_or_url, params=params, data=data, headers=headers)


class LoginRequest(BaseModel):
    username: Optional[str] = ""
    password: Optional[str] = ""
    captcha: Optional[str] = None
    auto_solve_captcha: bool = False
    remember_me: bool = True
    use_saved_creds: bool = False


@router.get("/saved-creds")
async def auth_saved_creds():
    """Detect if credentials from C:\\Education\\vs\\terminal (~/.kl_erp/config.json) exist."""
    saved = get_terminal_erp_creds()
    if saved:
        return {"available": True, "username": saved["username"]}
    return {"available": False, "username": None}


@router.get("/init")
async def auth_init(request: Request, response: Response):
    """Fetch fresh KLERP pre-auth PHPSESSID, CSRF token, and base64 captcha image."""
    async with httpx.AsyncClient(
        headers=DEFAULT_HEADERS, follow_redirects=True, timeout=20.0
    ) as client:
        try:
            page = await client.get(LOGIN_URL)
            csrf, captcha_url = extract_login_form_meta(page.text)
            cap_res = await client.get(captcha_url)
        except httpx.HTTPError as exc:
            raise HTTPException(
                status_code=503,
                detail=f"Could not reach KLERP ({KLERP_BASE_URL}): {exc}",
            )

        cleaned_png = composite_captcha_white_bg(cap_res.content)
        b64 = base64.b64encode(cleaned_png).decode("ascii")
        preauth_token = encrypt_payload(
            {
                "csrf": csrf,
                "cookies": extract_cookies_dict(client),
            }
        )

    response.set_cookie(
        key=COOKIE_PREAUTH,
        value=preauth_token,
        max_age=300,
        httponly=True,
        samesite="lax",
        secure=_is_secure_cookie(request),
    )
    return {
        "captcha_image": f"data:image/png;base64,{b64}",
        "ocr_available": _OCR_ENGINE is not None,
    }


@router.post("/login")
async def auth_login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
):
    from api.admin.auth import has_valid_admin_session
    from api.analytics.store import record_login_failure, record_login_success

    is_admin = has_valid_admin_session(request)
    username = (payload.username or "").strip()
    password = payload.password or ""

    if payload.use_saved_creds or (not username and not password):
        saved = get_terminal_erp_creds()
        if not saved:
            raise HTTPException(status_code=400, detail="No saved Terminal ERP credentials found.")
        username = saved["username"]
        password = saved["password"]
        auto_solve = True
    else:
        auto_solve = payload.auto_solve_captcha

    preauth = decrypt_payload(request.cookies.get(COOKIE_PREAUTH))
    try:
        cookies = await perform_klerp_login(
            username=username,
            password=password,
            captcha=payload.captcha,
            preauth=preauth,
            auto_solve=auto_solve,
            max_retries=6,
        )
    except HTTPException:
        if not is_admin:
            await record_login_failure()
        raise

    if not is_admin:
        background_tasks.add_task(record_login_success, username)

    secure = _is_secure_cookie(request)
    session_token = encrypt_payload({"cookies": cookies, "username": username})
    response.set_cookie(
        key=COOKIE_SESSION,
        value=session_token,
        max_age=60 * 60 * 24 * 7,
        httponly=True,
        samesite="lax",
        secure=secure,
    )
    response.delete_cookie(COOKIE_PREAUTH)

    if payload.remember_me:
        creds_token = encrypt_payload(
            {"username": username, "password": password}
        )
        response.set_cookie(
            key=COOKIE_CREDS,
            value=creds_token,
            max_age=60 * 60 * 24 * 30,
            httponly=True,
            samesite="lax",
            secure=secure,
        )
    else:
        response.delete_cookie(COOKIE_CREDS)

    return {
        "authenticated": True,
        "username": username,
        "auto_relogin_enabled": payload.remember_me,
    }


@router.post("/logout")
async def auth_logout(request: Request, response: Response):
    from api.cache import invalidate_user_cache
    session_data = decrypt_payload(request.cookies.get(COOKIE_SESSION))
    if session_data and session_data.get("username"):
        invalidate_user_cache(session_data["username"])
    response.delete_cookie(COOKIE_PREAUTH)
    response.delete_cookie(COOKIE_SESSION)
    response.delete_cookie(COOKIE_CREDS)
    return {"authenticated": False}


@router.get("/status")
async def auth_status(request: Request):
    session = decrypt_payload(request.cookies.get(COOKIE_SESSION))
    creds = decrypt_payload(request.cookies.get(COOKIE_CREDS))
    active = session or creds
    return {
        "authenticated": bool(active),
        "username": (active or {}).get("username"),
        "auto_relogin_enabled": bool(creds),
    }
