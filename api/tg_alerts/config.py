from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class TgConfig:
    bot_token: str = ""
    bot_username: str = ""
    webhook_secret: str = ""
    key_pepper: str = ""
    redis_url: str = ""
    redis_token: str = ""
    cron_secret: str = ""
    app_base_url: str = ""

    def is_redis_configured(self) -> bool:
        return bool(self.redis_url and self.redis_token)

    def is_bot_configured(self) -> bool:
        return bool(self.bot_token and self.bot_username)

    def is_link_configured(self) -> bool:
        return bool(
            self.bot_username
            and self.key_pepper
            and self.is_redis_configured()
        )

    def is_sync_configured(self) -> bool:
        return bool(self.key_pepper and self.is_redis_configured())

    def is_webhook_configured(self) -> bool:
        return bool(
            self.bot_token
            and self.webhook_secret
            and self.is_redis_configured()
        )

    def is_cron_configured(self) -> bool:
        return bool(
            self.bot_token
            and self.cron_secret
            and self.is_redis_configured()
        )

    def is_configured(self) -> bool:
        return bool(
            self.is_link_configured()
            and self.is_webhook_configured()
            and self.is_cron_configured()
        )


def load_config() -> TgConfig:
    redis_url = (
        os.getenv("UPSTASH_REDIS_REST_URL", "").strip()
        or os.getenv("KV_REST_API_URL", "").strip()
    ).rstrip("/")
    redis_token = (
        os.getenv("UPSTASH_REDIS_REST_TOKEN", "").strip()
        or os.getenv("KV_REST_API_TOKEN", "").strip()
    )
    vercel_prod = os.getenv("VERCEL_PROJECT_PRODUCTION_URL", "").strip()
    app_base_url = (
        os.getenv("APP_BASE_URL", "").strip()
        or (f"https://{vercel_prod}" if vercel_prod else "")
    ).rstrip("/")
    return TgConfig(
        bot_token=os.getenv("TELEGRAM_BOT_TOKEN", "").strip(),
        bot_username=os.getenv("TELEGRAM_BOT_USERNAME", "").strip().lstrip("@"),
        webhook_secret=os.getenv("TELEGRAM_WEBHOOK_SECRET", "").strip(),
        key_pepper=os.getenv("TELEGRAM_KEY_PEPPER", "").strip(),
        redis_url=redis_url,
        redis_token=redis_token,
        cron_secret=os.getenv("CRON_SECRET", "").strip(),
        app_base_url=app_base_url,
    )
