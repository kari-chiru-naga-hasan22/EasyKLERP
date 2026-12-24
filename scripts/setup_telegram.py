"""
Connects the Telegram bot to the deployed site. Needed once, and again when the address of the site
or TELEGRAM_WEBHOOK_SECRET changes. Reads the variables of .env.example from .env or the environment:

    python scripts/setup_telegram.py
"""
import sys
from pathlib import Path

import httpx
from dotenv import load_dotenv

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
load_dotenv()

from api.tg_alerts.client import TELEGRAM_API_URL  # noqa: E402
from api.tg_alerts.config import load_config  # noqa: E402

COMMANDS = {
    "tomorrow": "Tomorrow's classes and which you can skip",
    "status": "Your attendance in every subject",
    "mute": "Pause the evening message",
    "unmute": "Turn the evening message on again",
    "stop": "Disconnect and delete your data",
}


def main() -> None:
    config = load_config()
    if config.missing():
        sys.exit("Not set yet: " + ", ".join(config.missing()))
    if not config.app_base_url.startswith("https://"):
        sys.exit("APP_BASE_URL must be the https:// address of the deployed site.")

    calls = {
        "setWebhook": {
            "url": f"{config.app_base_url}/api/telegram/webhook",
            "secret_token": config.webhook_secret,
            "allowed_updates": ["message", "callback_query"],
        },
        "setMyCommands": {"commands": [{"command": c, "description": d} for c, d in COMMANDS.items()]},
    }
    for method, payload in calls.items():
        answer = httpx.post(f"{TELEGRAM_API_URL}/bot{config.bot_token}/{method}", json=payload, timeout=15).json()
        if not answer.get("ok"):
            sys.exit(f"Telegram refused {method}: {answer.get('description')}")
    print(f"@{config.bot_username} now answers through {config.app_base_url}")


if __name__ == "__main__":
    main()
