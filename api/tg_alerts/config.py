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

    def missing(self) -> list[str]:
        """The variables that are not set. Alerts work only with all of them."""
        needed = {
            "TELEGRAM_BOT_TOKEN": self.bot_token,
            "TELEGRAM_BOT_USERNAME": self.bot_username,
            "TELEGRAM_WEBHOOK_SECRET": self.webhook_secret,
            "TELEGRAM_KEY_PEPPER": self.key_pepper,
            "UPSTASH_REDIS_REST_URL": self.redis_url,
            "UPSTASH_REDIS_REST_TOKEN": self.redis_token,
            "CRON_SECRET": self.cron_secret,
        }
        return [name for name, value in needed.items() if not value]

    def is_configured(self) -> bool:
        return not self.missing()


def _env(*names: str) -> str:
    """The first of these variables that is set."""
    return next((value for name in names if (value := os.getenv(name, "").strip())), "")


def load_config() -> TgConfig:
    vercel_address = _env("VERCEL_PROJECT_PRODUCTION_URL")
    return TgConfig(
        bot_token=_env("TELEGRAM_BOT_TOKEN"),
        bot_username=_env("TELEGRAM_BOT_USERNAME").lstrip("@"),
        webhook_secret=_env("TELEGRAM_WEBHOOK_SECRET"),
        key_pepper=_env("TELEGRAM_KEY_PEPPER"),
        redis_url=_env("UPSTASH_REDIS_REST_URL", "KV_REST_API_URL").rstrip("/"),
        redis_token=_env("UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_TOKEN"),
        cron_secret=_env("CRON_SECRET"),
        app_base_url=(_env("APP_BASE_URL") or (f"https://{vercel_address}" if vercel_address else "")).rstrip("/"),
    )
