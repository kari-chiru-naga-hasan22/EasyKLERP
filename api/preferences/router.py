from __future__ import annotations

from typing import Annotated, Literal, Optional, Union
from urllib.parse import urlparse

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator

from api.auth import COOKIE_CREDS, COOKIE_SESSION, decrypt_payload
from api.preferences.store import get_avatar_pref, set_avatar_pref

router = APIRouter(prefix="/api/preferences", tags=["preferences"])

_PREFS_HEADERS = {
    "Cache-Control": "private, no-store",
    "Vary": "Cookie",
}

_ALLOWED_IMAGE_HOSTS = ("s4.anilist.co", "anilist.co")


def _validate_anilist_https_url(value: str) -> str:
    url = (value or "").strip()
    if not url:
        raise ValueError("Image URL is required.")
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https":
        raise ValueError("Image URL must use https://.")
    if not (host in _ALLOWED_IMAGE_HOSTS or host.endswith(".anilist.co")):
        raise ValueError("Image URL must be hosted on AniList.")
    if len(url) > 512:
        raise ValueError("Image URL is too long.")
    return url


class PhotoAvatarPref(BaseModel):
    type: Literal["photo"]


class AniListAvatarPref(BaseModel):
    type: Literal["anilist"]
    id: int = Field(gt=0)
    name: str = Field(min_length=1, max_length=120)
    imageUrl: str
    fallbackImageUrl: Optional[str] = None
    animeTitle: Optional[str] = Field(default=None, max_length=160)

    @field_validator("imageUrl")
    @classmethod
    def check_image_url(cls, v: str) -> str:
        return _validate_anilist_https_url(v)

    @field_validator("fallbackImageUrl")
    @classmethod
    def check_fallback_url(cls, v: Optional[str]) -> Optional[str]:
        if v is None or v.strip() == "":
            return None
        return _validate_anilist_https_url(v)


AvatarPrefPayload = Annotated[
    Union[PhotoAvatarPref, AniListAvatarPref],
    Field(discriminator="type"),
]


def _require_student_uid(request: Request) -> str:
    session = decrypt_payload(request.cookies.get(COOKIE_SESSION))
    creds = decrypt_payload(request.cookies.get(COOKIE_CREDS))
    active = session or creds
    uid = str((active or {}).get("username") or "").strip()
    if not uid:
        raise HTTPException(status_code=401, detail="Authentication required.")
    return uid


@router.get("/avatar")
async def get_avatar_preference(request: Request):
    uid = _require_student_uid(request)
    avatar, synced = await get_avatar_pref(uid)
    return JSONResponse(
        content={"avatar": avatar, "synced": synced},
        headers=_PREFS_HEADERS,
    )


@router.put("/avatar")
async def put_avatar_preference(payload: AvatarPrefPayload, request: Request):
    uid = _require_student_uid(request)
    data = payload.model_dump(exclude_none=True)
    synced = await set_avatar_pref(uid, data)
    return JSONResponse(
        content={"avatar": data, "synced": synced},
        headers=_PREFS_HEADERS,
    )
