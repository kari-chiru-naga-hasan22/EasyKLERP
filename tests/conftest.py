"""Shared test setup: no real accounts, no files in the developer's home folder, no network."""
import os

from cryptography.fernet import Fernet

# Set before api.auth is imported, so the tests never create or read a key on this computer.
os.environ.setdefault("EASYKLERP_SECRET_KEY", Fernet.generate_key().decode())

import pytest

import api.auth as auth

TEST_UID = "2400000001"


@pytest.fixture(autouse=True)
def _no_saved_terminal_login(monkeypatch):
    """A login saved on the developer's computer must not decide whether a test passes."""
    monkeypatch.setattr(auth, "get_terminal_erp_creds", lambda: None)
    auth._USER_LAST_COOKIES.clear()
    auth._USER_RELOGIN_LOCKS.clear()
    auth.reset_circuit_breaker()


@pytest.fixture
def signed_in_cookies():
    """Cookies of a made-up student who is signed in and asked to stay signed in."""
    return {
        auth.COOKIE_SESSION: auth.encrypt_payload(
            {"cookies": {"PHPSESSID": "old"}, "username": TEST_UID, "remember": True}
        ),
        auth.COOKIE_CREDS: auth.encrypt_payload({"username": TEST_UID, "password": "not-a-real-password"}),
    }
