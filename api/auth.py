from __future__ import annotations

import asyncio
import base64
import contextvars
import hashlib
import importlib.util
import io
import json
import logging
import os
import threading
import time
from typing import Any, Optional
from urllib.parse import urljoin, urlparse

from pathlib import Path

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

def _is_hosted() -> bool:
    return bool(os.getenv("VERCEL") or os.getenv("RENDER"))


def get_terminal_erp_creds() -> Optional[dict[str, str]]:
    """Load ERP credentials the companion terminal tool saved on this computer (~/.kl_erp/config.json)."""
    if _is_hosted():
        # A hosted copy serves every student, so it must never sign visitors in as one of them.
        return None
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

from api.http_pool import new_klerp_client
from api.timing import add_klerp_ms, add_parse_ms

try:
    import lxml  # noqa: F401
    _AUTH_HTML_PARSER = "lxml"
except ImportError:
    _AUTH_HTML_PARSER = "html.parser"


def _make_auth_soup(html: str) -> BeautifulSoup:
    return BeautifulSoup(html, _AUTH_HTML_PARSER)

_OCR_ENGINE: Any = None
_OCR_LOCK = threading.Lock()
_OCR_INIT_FAILED = False


def is_ocr_available() -> bool:
    if _OCR_ENGINE is not None:
        return True
    if _OCR_INIT_FAILED:
        return False
    return importlib.util.find_spec("ddddocr") is not None


def _get_ocr_engine() -> Any:
    """Lazy-load ddddocr with single-threaded ONNX Runtime options to stay within 512 MB RAM."""
    global _OCR_ENGINE, _OCR_INIT_FAILED
    if _OCR_ENGINE is not None:
        return _OCR_ENGINE
    if _OCR_INIT_FAILED:
        return None
    with _OCR_LOCK:
        if _OCR_ENGINE is not None:
            return _OCR_ENGINE
        if _OCR_INIT_FAILED:
            return None
        try:
            os.environ.setdefault("ORT_DISABLE_TELEMETRY", "1")
            os.environ.setdefault("OMP_NUM_THREADS", "1")
            os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
            import onnxruntime as ort
            import ddddocr

            orig_session = ort.InferenceSession

            def _low_mem_session(*args: Any, **kwargs: Any) -> Any:
                opts = kwargs.get("sess_options") or ort.SessionOptions()
                opts.intra_op_num_threads = 1
                opts.inter_op_num_threads = 1
                kwargs["sess_options"] = opts
                return orig_session(*args, **kwargs)

            ort.InferenceSession = _low_mem_session  # type: ignore[misc]
            try:
                _OCR_ENGINE = ddddocr.DdddOcr(show_ad=False)
            finally:
                ort.InferenceSession = orig_session  # type: ignore[misc]
            return _OCR_ENGINE
        except Exception as exc:  # pragma: no cover - optional in lightweight test environments
            logger.warning("onnx_init_failed reason=%s", type(exc).__name__)
            _OCR_INIT_FAILED = True
            return None

KLERP_BASE_URL = os.getenv("KLERP_BASE_URL", "https://newerp.kluniversity.in").rstrip("/")
LOGIN_URL = f"{KLERP_BASE_URL}/index.php?r=site%2Flogin"
CAPTCHA_FALLBACK_URL = f"{KLERP_BASE_URL}/index.php?r=site%2Fcaptcha"

COOKIE_PREAUTH = "klerp_preauth"
COOKIE_SESSION = "klerp_session"
COOKIE_CREDS = "klerp_creds"

logger = logging.getLogger(__name__)

# "Keep me signed in" lasts this long after the last visit, and every visit starts it again.
REMEMBER_MAX_AGE = 60 * 60 * 24 * 180
RENEW_COOKIES_AFTER_S = 60 * 60 * 12

SESSION_ENDED = "Your ERP session ended. Sign in again to continue."
WRONG_CREDENTIALS = "Incorrect ERP username or password."
CAPTCHA_NEEDED = "Type the characters shown in the picture to sign in."
CAPTCHA_WRONG = "Those characters didn't match the picture. Try the new one."
CAPTCHA_NOT_READ = "The captcha could not be filled in for you. Type the characters in the picture."
SIGN_IN_REFUSED = "The ERP did not accept the sign-in. Check your ID and password, then type the characters in the picture."

_PLACEHOLDER_KEYS = {"replace-with-your-fernet-key"}


def _fernet_from_secret(secret: str) -> Fernet:
    """Use a real Fernet key as it is, and turn any other secret text into one."""
    try:
        return Fernet(secret.encode("utf-8"))
    except (ValueError, TypeError):
        digest = hashlib.sha256(secret.encode("utf-8")).digest()
        return Fernet(base64.urlsafe_b64encode(digest))


def _read_or_create_local_key(key_path: Path) -> Optional[Fernet]:
    """Keep one key per computer, so restarting the server doesn't sign anyone out."""
    for _ in range(3):
        try:
            return Fernet(key_path.read_text(encoding="utf-8").strip().encode("utf-8"))
        except FileNotFoundError:
            pass
        except OSError:
            return None
        except ValueError:
            # Another server process may be writing it right now; replace it only if it stays broken.
            time.sleep(0.05)
            try:
                return Fernet(key_path.read_text(encoding="utf-8").strip().encode("utf-8"))
            except (OSError, ValueError):
                try:
                    key_path.unlink()
                except OSError:
                    return None
        try:
            key_path.parent.mkdir(parents=True, exist_ok=True)
            with open(key_path, "x", encoding="utf-8") as fh:
                fh.write(Fernet.generate_key().decode("ascii"))
            os.chmod(key_path, 0o600)
        except FileExistsError:
            continue
        except OSError:
            return None
    return None


def _load_session_cipher() -> tuple[Fernet, str]:
    """
    Return the cipher for the sign-in cookies and where its key came from:
    "env" (EASYKLERP_SECRET_KEY), "file" (saved on this computer) or "temporary".
    With a temporary key everyone is signed out whenever the server restarts.
    """
    secret = os.getenv("EASYKLERP_SECRET_KEY", "").strip()
    if secret and secret not in _PLACEHOLDER_KEYS:
        return _fernet_from_secret(secret), "env"
    if not _is_hosted():
        saved = _read_or_create_local_key(Path.home() / ".easyklerp" / "secret.key")
        if saved:
            return saved, "file"
    logger.warning(
        "EASYKLERP_SECRET_KEY is not set, so students are signed out whenever the server restarts. "
        "Set it to keep them signed in."
    )
    return Fernet(Fernet.generate_key()), "temporary"


_FERNET, SESSION_KEY_SOURCE = _load_session_cipher()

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


def page_error(detail: str = "The ERP could not open this page. Try again in a moment.") -> KlerpUnavailableError:
    """One ERP page failed while the ERP itself is up, so the app must not say that the ERP is down."""
    return KlerpUnavailableError(detail, upstream_status=500)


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
    """True when the whole ERP is down. A 500 only means that one page failed, so it doesn't count."""
    if status_code in (502, 503, 504):
        return True
    if status_code >= 400 and body_text:
        low = body_text.lower()
        return any(
            marker in low
            for marker in ("service unavailable", "bad gateway", "under maintenance", "502 bad gateway", "503 service")
        )
    return False


def _is_secure_cookie(request: Optional[Request] = None) -> bool:
    if _is_hosted() or os.getenv("EASYKLERP_SECURE_COOKIES") == "1":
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


def _token_age_s(token: Optional[str]) -> float:
    if not token:
        return 0.0
    try:
        return max(0.0, time.time() - _FERNET.extract_timestamp(token.encode("utf-8")))
    except (InvalidToken, ValueError, TypeError):
        return 0.0


def _queue_cookie(request: Request, name: str, value: Optional[str], max_age: Optional[int] = None) -> None:
    """
    Remember a cookie change for this request. The API middleware adds it to whatever response is sent,
    so a fresh sign-in is also saved when the endpoint returns a file or an error.
    A value of None deletes the cookie.
    """
    queued = getattr(request.state, "queued_cookies", None)
    if queued is None:
        queued = {}
        request.state.queued_cookies = queued
    queued[name] = (value, max_age)


def apply_queued_cookies(request: Request, response: Response) -> None:
    queued = getattr(request.state, "queued_cookies", None) or {}
    for name, (value, max_age) in queued.items():
        options = {"httponly": True, "samesite": "lax", "secure": _is_secure_cookie(request)}
        if value is None:
            response.delete_cookie(name, **options)
        else:
            # Without max_age the browser drops the cookie when it closes.
            response.set_cookie(key=name, value=value, max_age=max_age, **options)


def save_session(
    request: Request,
    username: str,
    cookies: dict[str, str],
    remember: bool,
    password: Optional[str] = None,
) -> None:
    """Keep the student signed in: until the browser closes, or for months when they asked us to remember them."""
    max_age = REMEMBER_MAX_AGE if remember else None
    session = {"cookies": cookies, "username": username, "remember": remember}
    _queue_cookie(request, COOKIE_SESSION, encrypt_payload(session), max_age)
    if remember and password:
        creds = {"username": username, "password": password}
        _queue_cookie(request, COOKIE_CREDS, encrypt_payload(creds), REMEMBER_MAX_AGE)


def forget_session(request: Request) -> None:
    for name in (COOKIE_PREAUTH, COOKIE_SESSION, COOKIE_CREDS):
        _queue_cookie(request, name, None)


def renew_session_if_due(
    request: Request,
    session: Optional[dict[str, Any]],
    creds: Optional[dict[str, Any]],
) -> None:
    """Start the "keep me signed in" period again on a visit, at most twice a day."""
    if not session or not session.get("cookies"):
        return
    remember = bool(session.get("remember", creds is not None))
    if not remember or _token_age_s(request.cookies.get(COOKIE_SESSION)) < RENEW_COOKIES_AFTER_S:
        return
    save_session(
        request,
        username=session.get("username") or (creds or {}).get("username") or "",
        cookies=session["cookies"],
        remember=True,
        password=(creds or {}).get("password"),
    )


def is_trusted_klerp_url(url: str) -> bool:
    """Only KL University pages may be opened with a student's ERP session."""
    try:
        parsed = urlparse(url)
        host = (parsed.hostname or "").lower()
    except ValueError:
        return False
    if parsed.scheme not in ("http", "https") or parsed.username or parsed.password:
        return False
    own_host = (urlparse(KLERP_BASE_URL).hostname or "").lower()
    return host == own_host or host == "kluniversity.in" or host.endswith(".kluniversity.in")


def _is_file(res: httpx.Response) -> bool:
    """PDFs and pictures: there is no page text in them worth decoding."""
    ctype = res.headers.get("content-type", "")
    return any(kind in ctype for kind in ("application/pdf", "image/", "octet-stream"))


def composite_captcha_white_bg(png_bytes: bytes) -> bytes:
    """KLERP serves transparent-background palette PNG captchas; composite onto white RGB."""
    try:
        from PIL import Image
    except ImportError:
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
    engine = _get_ocr_engine()
    if engine is None:
        raise RuntimeError("ddddocr engine is not installed in this runtime")
    cleaned = composite_captcha_white_bg(png_bytes)
    text = engine.classification(cleaned)
    return (text or "").strip().lower()


def _cookie_header(cookies: dict[str, str]) -> dict[str, str]:
    """Encode cookies as an explicit HTTP Cookie header (zero shared-pool persistence)."""
    if not cookies:
        return {}
    return {"Cookie": "; ".join(f"{k}={v}" for k, v in cookies.items() if k)}


def extract_response_cookies(res: httpx.Response) -> dict[str, str]:
    """Read Set-Cookie values strictly from this response and its redirects (never from a shared pool)."""
    out: dict[str, str] = {}
    for hist in getattr(res, "history", ()) or ():
        try:
            for c in hist.cookies.jar:
                out[c.name] = c.value
        except Exception:
            for k, v in getattr(hist, "cookies", {}).items():
                out[k] = v
    try:
        for c in res.cookies.jar:
            out[c.name] = c.value
    except Exception:
        for k, v in getattr(res, "cookies", {}).items():
            out[k] = v
    return out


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
    soup = _make_auth_soup(html)
    csrf_input = soup.find("input", {"name": "_csrf"})
    csrf = csrf_input["value"] if csrf_input and csrf_input.has_attr("value") else ""
    img = soup.find("img", {"id": "loginFormCaptcha-image"})
    captcha_src = img["src"] if img and img.has_attr("src") else "/index.php?r=site%2Fcaptcha"
    return csrf, urljoin(f"{KLERP_BASE_URL}/", captcha_src)


def sign_in_errors(html: str) -> tuple[str, str]:
    """
    The errors the ERP shows on its sign-in page: the one below the captcha, and any other.
    Only visible text counts, because the page's script always contains the captcha error.
    """
    captcha_error, other_errors = "", []
    for block in _make_auth_soup(html).select(".help-block, .error-summary"):
        text = " ".join(block.get_text(" ").split())
        if not text:
            continue
        if block.find_parent(class_="field-loginFormCaptcha") or "verification code" in text.lower():
            captcha_error = text
        else:
            other_errors.append(text)
    return captcha_error, " ".join(other_errors)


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

    if auto_solve and not is_ocr_available():
        raise HTTPException(status_code=401, detail=CAPTCHA_NEEDED)

    attempts = max_retries if auto_solve else 1
    last_error = SIGN_IN_REFUSED

    for attempt in range(1, attempts + 1):
        t0 = time.perf_counter()
        try:
            async with new_klerp_client(headers=DEFAULT_HEADERS, timeout=KLERP_TIMEOUT) as client:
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
                    tp0 = time.perf_counter()
                    csrf, captcha_url = await asyncio.to_thread(extract_login_form_meta, login_page.text)
                    add_parse_ms((time.perf_counter() - tp0) * 1000)
                    if not csrf:
                        logger.warning("auto_captcha_attempt_failed attempt=%d reason=csrf_mismatch", attempt)
                    captcha_res = await client.get(captcha_url)
                    if auto_solve:
                        tp1 = time.perf_counter()
                        try:
                            solved_captcha = await asyncio.to_thread(solve_captcha_bytes, captcha_res.content)
                        except Exception as exc:
                            logger.warning(
                                "auto_captcha_attempt_failed attempt=%d reason=onnx_error exc=%s",
                                attempt,
                                type(exc).__name__,
                            )
                            last_error = CAPTCHA_NOT_READ
                            continue
                        finally:
                            add_parse_ms((time.perf_counter() - tp1) * 1000)
                        if not solved_captcha:
                            logger.warning("auto_captcha_attempt_failed attempt=%d reason=empty_captcha", attempt)
                            last_error = CAPTCHA_NOT_READ
                            continue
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
                add_klerp_ms(latency_ms)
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

                tp2 = time.perf_counter()
                captcha_error, other_error = await asyncio.to_thread(sign_in_errors, res.text)
                add_parse_ms((time.perf_counter() - tp2) * 1000)
                if (
                    "incorrect username or password" in body_lower
                    or "invalid username" in body_lower
                    or "wrong password" in body_lower
                    or "password" in other_error.lower()
                ):
                    raise HTTPException(status_code=401, detail=WRONG_CREDENTIALS)
                if other_error and not captcha_error:
                    raise HTTPException(status_code=401, detail=f"The ERP says: {other_error[:200]}")

                if captcha_error:
                    if auto_solve:
                        logger.warning(
                            "auto_captcha_attempt_failed attempt=%d reason=klerp_rejected_captcha", attempt
                        )
                    last_error = CAPTCHA_NOT_READ if auto_solve else CAPTCHA_WRONG
                else:
                    if auto_solve:
                        logger.warning("auto_captcha_attempt_failed attempt=%d reason=sign_in_refused", attempt)
                    last_error = SIGN_IN_REFUSED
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
_SHARED_RELOGIN_S = 15.0

ERP_DOWN = "Official KL ERP (newerp.kluniversity.in) is currently down or not responding."
ERP_SLOW = "Official KL ERP (newerp.kluniversity.in) is taking too long to respond."


class KLERPClient:
    """One student's connection to the ERP for one API request, with automatic sign-in renewal."""

    # Raised by one on every renewal, so requests running side by side renew the sign-in only once.
    _generation = 0
    _uses_terminal_creds = False
    _retired_clients: tuple[httpx.AsyncClient, ...] = ()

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
                self._uses_terminal_creds = True
                self.creds_data = terminal_creds
                self.username = terminal_creds["username"]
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
        if not self._uses_terminal_creds:
            renew_session_if_due(request, self.session_data, self.creds_data)
        self._register_for_cleanup()

    def _register_for_cleanup(self) -> None:
        """Let the API middleware close the connections of endpoints that don't do it themselves."""
        open_clients = getattr(self.request.state, "klerp_clients", None)
        if open_clients is None:
            open_clients = []
            self.request.state.klerp_clients = open_clients
        open_clients.append(self)

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc_val, exc_tb):
        await self.close()

    async def get_http_client(self) -> httpx.AsyncClient:
        # Each student request owns an isolated cookie jar over the shared TCP/TLS keep-alive transport.
        if self._http_client is None or self._http_client.is_closed:
            self._http_client = new_klerp_client(
                headers=dict(DEFAULT_HEADERS),
                cookies=dict(self.cookies),
                timeout=KLERP_TIMEOUT,
            )
        return self._http_client

    async def close(self) -> None:
        """Close this student's isolated client (the shared keep-alive transport stays open)."""
        clients = (*self._retired_clients, self._http_client)
        self._retired_clients = ()
        self._http_client = None
        for http_client in clients:
            if http_client is not None and not http_client.is_closed:
                await http_client.aclose()

    def _use_cookies(self, fresh_cookies: dict[str, str]) -> None:
        """Switch to a new ERP session. Requests still running on the old connection may finish first."""
        self.cookies = dict(fresh_cookies)
        self._generation += 1
        self.relogged = True
        if self._http_client is not None:
            self._retired_clients = (*self._retired_clients, self._http_client)
            self._http_client = None

    async def _relogin(self, seen_generation: Optional[int] = None) -> None:
        """
        Sign in again with the remembered details. `seen_generation` is the session the caller's
        failed request used: if another request has renewed it since, there is nothing left to do.
        """
        if not self.creds_data:
            raise HTTPException(status_code=401, detail=SESSION_ENDED)
        uname = self.creds_data.get("username", "") or self.username
        lock = _USER_RELOGIN_LOCKS.setdefault(uname, asyncio.Lock())

        async with lock:
            if seen_generation is not None and seen_generation != self._generation:
                return

            shared = _USER_LAST_COOKIES.get(uname)
            if shared and (time.time() - shared[0] < _SHARED_RELOGIN_S) and shared[1]:
                fresh_cookies = shared[1]
            else:
                try:
                    fresh_cookies = await perform_klerp_login(
                        username=self.creds_data["username"],
                        password=self.creds_data["password"],
                        auto_solve=True,
                        max_retries=6,
                    )
                except HTTPException as exc:
                    if exc.detail == WRONG_CREDENTIALS:
                        # The password was changed on the ERP. Stop trying the old one, or the ERP may lock the account.
                        forget_session(self.request)
                        raise HTTPException(
                            status_code=401,
                            detail="The ERP no longer accepts your saved password. Sign in with your current one.",
                        )
                    raise HTTPException(status_code=401, detail=SESSION_ENDED)
                _USER_LAST_COOKIES[uname] = (time.time(), dict(fresh_cookies))

            self._use_cookies(fresh_cookies)
            if self._uses_terminal_creds:
                self._save_terminal_session()
            else:
                save_session(
                    self.request,
                    self.creds_data["username"],
                    self.cookies,
                    remember=True,
                    password=self.creds_data["password"],
                )

    def _save_terminal_session(self) -> None:
        """Share the renewed session with the terminal tool that owns these credentials."""
        try:
            sess_path = Path.home() / ".kl_erp" / "session.json"
            sess_path.parent.mkdir(parents=True, exist_ok=True)
            with open(sess_path, "w", encoding="utf-8") as f:
                json.dump({"cookies": self.cookies, "timestamp": time.time()}, f, indent=2)
        except OSError:
            pass

    def _build_url(self, path_or_url: str) -> str:
        if path_or_url.startswith("http://") or path_or_url.startswith("https://"):
            if not is_trusted_klerp_url(path_or_url):
                # The student's ERP cookies go along with every request, so never send one anywhere else.
                raise HTTPException(status_code=400, detail="That link is not a KL ERP page.")
            if path_or_url.startswith("http://") and KLERP_BASE_URL.startswith("https://"):
                return "https://" + path_or_url[len("http://"):]
            return path_or_url
        return urljoin(f"{KLERP_BASE_URL}/", path_or_url.lstrip("/"))

    async def _send(
        self,
        method: str,
        url: str,
        *,
        params: Optional[dict[str, Any]] = None,
        data: Optional[dict[str, Any]] = None,
        headers: Optional[dict[str, str]] = None,
    ) -> httpx.Response:
        t0 = time.perf_counter()

        def elapsed_ms() -> int:
            return int((time.perf_counter() - t0) * 1000)

        client = await self.get_http_client()
        retried = False
        while True:
            try:
                res = await client.request(method, url, params=params, data=data, headers=headers)
                break
            except (httpx.RemoteProtocolError, httpx.ReadError):
                # The ERP often drops idle connections. Every request sent from here only reads data
                # (POSTs are search forms), so it is safe to send it once more.
                if retried:
                    record_klerp_failure()
                    raise KlerpUnavailableError(ERP_DOWN, latency_ms=elapsed_ms())
                retried = True
                await asyncio.sleep(0.3)
            except httpx.TimeoutException:
                record_klerp_failure()
                raise KlerpTimeoutError(ERP_SLOW, latency_ms=elapsed_ms())
            except httpx.RequestError:
                record_klerp_failure()
                raise KlerpUnavailableError(ERP_DOWN, latency_ms=elapsed_ms())

        latency_ms = elapsed_ms()
        add_klerp_ms(latency_ms)
        if is_klerp_gateway_error(res.status_code, "" if _is_file(res) else res.text):
            record_klerp_failure()
            raise KlerpUnavailableError(ERP_DOWN, upstream_status=res.status_code, latency_ms=latency_ms)

        # The ERP answered, so it is up. A 500 means this one page failed, which must not block the others.
        record_klerp_success()
        if res.status_code == 500:
            raise page_error()

        KLERP_LATENCY_MS_VAR.set(latency_ms)
        resp_obj = getattr(self, "response", None)
        if resp_obj is not None and hasattr(resp_obj, "headers"):
            resp_obj.headers["X-KLERP-Latency-Ms"] = str(latency_ms)

        if client is self._http_client:
            self.cookies.update(extract_cookies_dict(client))
        return res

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
        url = self._build_url(path_or_url)
        open_now, retry_after = is_circuit_open()
        if open_now:
            raise KlerpUnavailableError(ERP_DOWN, circuit_open=True, retry_after_s=retry_after)

        generation = self._generation
        if not self.cookies and self.creds_data:
            await self._relogin(generation)
            generation = self._generation

        res = await self._send(method, url, params=params, data=data, headers=headers)
        if not retry_on_expiry or _is_file(res) or not is_login_page(res.text, str(res.url)):
            return res

        await self._relogin(generation)
        if data and "_csrf" in data:
            # The form token belongs to the ended session, so take a new one before sending the form again.
            data = {**data, "_csrf": await self._fresh_csrf(headers)}
            if headers and "X-CSRF-Token" in headers:
                headers = {**headers, "X-CSRF-Token": data["_csrf"]}
        res = await self._send(method, url, params=params, data=data, headers=headers)
        if not _is_file(res) and is_login_page(res.text, str(res.url)):
            raise HTTPException(status_code=401, detail=SESSION_ENDED)
        return res

    async def _fresh_csrf(self, headers: Optional[dict[str, str]]) -> str:
        page_url = (headers or {}).get("Referer") or f"{KLERP_BASE_URL}/index.php?r=site%2Findex"
        page = await self._send("GET", self._build_url(page_url))
        soup = _make_auth_soup(page.text)
        field = soup.find("input", {"name": "_csrf"}) or soup.find("meta", {"name": "csrf-token"})
        return (field.get("value") or field.get("content") or "") if field else ""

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
    # Sign in with the details this browser already remembers, so only the captcha has to be typed.
    use_remembered: bool = False
    # Sign in with the details the companion terminal tool saved on this computer.
    use_saved_creds: bool = False


@router.get("/saved-creds")
async def auth_saved_creds():
    """Tell the sign-in page whether the companion terminal tool saved a login on this computer."""
    saved = get_terminal_erp_creds()
    if saved:
        return {"available": True, "username": saved["username"]}
    return {"available": False, "username": None}


PREAUTH_MAX_AGE = 60 * 15


@router.get("/init")
async def auth_init(request: Request):
    """Fetch fresh KLERP pre-auth PHPSESSID, CSRF token, and base64 captcha image."""
    t0 = time.perf_counter()
    async with new_klerp_client(headers=DEFAULT_HEADERS, timeout=KLERP_TIMEOUT) as client:
        try:
            page = await client.get(LOGIN_URL)
            csrf, captcha_url = await asyncio.to_thread(extract_login_form_meta, page.text)
            cap_res = await client.get(captcha_url)
            add_klerp_ms((time.perf_counter() - t0) * 1000)
        except httpx.TimeoutException:
            raise KlerpTimeoutError(ERP_SLOW, latency_ms=int((time.perf_counter() - t0) * 1000))
        except httpx.HTTPError:
            raise KlerpUnavailableError(ERP_DOWN, latency_ms=int((time.perf_counter() - t0) * 1000))

        if page.status_code >= 400 or cap_res.status_code >= 400 or not csrf:
            raise KlerpUnavailableError(ERP_DOWN, upstream_status=page.status_code)

        cleaned_png = await asyncio.to_thread(composite_captcha_white_bg, cap_res.content)
        b64 = base64.b64encode(cleaned_png).decode("ascii")
        preauth_token = encrypt_payload(
            {
                "csrf": csrf,
                "cookies": extract_cookies_dict(client),
            }
        )

    _queue_cookie(request, COOKIE_PREAUTH, preauth_token, PREAUTH_MAX_AGE)
    return {
        "captcha_image": f"data:image/png;base64,{b64}",
        "ocr_available": is_ocr_available(),
    }


@router.post("/login")
async def auth_login(payload: LoginRequest, request: Request, background_tasks: BackgroundTasks):
    from api.admin.auth import has_valid_admin_session
    from api.analytics.store import record_login_failure, record_login_success

    is_admin = has_valid_admin_session(request)
    username = (payload.username or "").strip()
    password = payload.password or ""
    auto_solve = payload.auto_solve_captcha
    remember = payload.remember_me

    if payload.use_remembered:
        remembered = decrypt_payload(request.cookies.get(COOKIE_CREDS))
        if not remembered:
            raise HTTPException(status_code=400, detail="Enter your ERP ID and password to sign in.")
        username, password, remember = remembered["username"], remembered["password"], True
    elif payload.use_saved_creds:
        saved = get_terminal_erp_creds()
        if not saved:
            raise HTTPException(status_code=400, detail="No saved Terminal ERP credentials found.")
        username, password, auto_solve = saved["username"], saved["password"], True

    if not username or not password:
        raise HTTPException(status_code=400, detail="Enter your ERP ID and password to sign in.")

    preauth = None
    if not auto_solve:
        if not (payload.captcha or "").strip():
            raise HTTPException(status_code=400, detail=CAPTCHA_NEEDED)
        preauth = decrypt_payload(request.cookies.get(COOKIE_PREAUTH))
        if not preauth or _token_age_s(request.cookies.get(COOKIE_PREAUTH)) > PREAUTH_MAX_AGE:
            raise HTTPException(status_code=400, detail="That picture has expired. Type the characters in the new one.")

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

    forget_session(request)
    save_session(request, username, cookies, remember=remember, password=password)
    return {
        "authenticated": True,
        "username": username,
        "auto_relogin_enabled": remember and is_ocr_available(),
    }


@router.post("/logout")
async def auth_logout(request: Request):
    from api.cache import invalidate_user_cache
    from api.scrapers.profile import forget_user_photo

    for name in (COOKIE_SESSION, COOKIE_CREDS):
        username = (decrypt_payload(request.cookies.get(name)) or {}).get("username")
        if username:
            invalidate_user_cache(username)
            forget_user_photo(username)
            _USER_LAST_COOKIES.pop(username, None)
    forget_session(request)
    return {"authenticated": False}


@router.get("/status")
async def auth_status(request: Request):
    session = decrypt_payload(request.cookies.get(COOKIE_SESSION))
    creds = decrypt_payload(request.cookies.get(COOKIE_CREDS))
    renew_session_if_due(request, session, creds)
    return {
        "authenticated": bool(session or creds),
        "username": (session or creds or {}).get("username"),
        "remembered_username": (creds or {}).get("username"),
        "auto_relogin_enabled": bool(creds) and is_ocr_available(),
    }
