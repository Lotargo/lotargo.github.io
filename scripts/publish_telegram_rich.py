#!/usr/bin/env python3
"""Send a standalone Rich HTML post from the repository's dispatch workflow."""

import hashlib
import json
import os
import subprocess

from scripts.publish_telegram import TelegramPublishError, normalize_chat_id, telegram_request_json


def main() -> None:
    body = os.environ["POST_HTML"]
    post_id = os.environ["POST_ID"]
    if not body.strip() or post_id != hashlib.sha256(body.encode("utf-8")).hexdigest():
        raise SystemExit("HTML does not match the approved post ID")

    runs = json.loads(subprocess.check_output(
        [
            "gh", "run", "list", "--workflow", "publish-telegram-rich.yml",
            "--branch", "main", "--event", "workflow_dispatch", "--limit", "100",
            "--json", "databaseId,displayTitle,conclusion,url",
        ],
        encoding="utf-8",
        timeout=30,
    ))
    current = int(os.environ["GITHUB_RUN_ID"])
    for run in runs:
        if (
            run["databaseId"] < current
            and run["displayTitle"] == f"Telegram Rich Message {post_id}"
            and run["conclusion"] not in {"cancelled", "skipped"}
        ):
            raise SystemExit(f"This HTML already has a send attempt. Inspect {run['url']}")

    token = os.environ["TELEGRAM_BOT_TOKEN"]
    chat_id = normalize_chat_id(os.environ["TELEGRAM_RU_CHAT_ID"])
    if not token or not chat_id:
        raise SystemExit("Telegram integration settings are missing")
    bot = telegram_request_json(token, "getMe", {})
    chat = telegram_request_json(token, "getChat", {"chat_id": chat_id})
    if bot.get("username") != "lotargo_github_io_bot" or chat.get("username") != "lotargo_blog":
        raise SystemExit("Telegram credentials or channel do not match the blog integration")
    try:
        message = telegram_request_json(
            token, "sendRichMessage", {"chat_id": chat_id, "rich_message": {"html": body}}
        )
    except TelegramPublishError as exc:
        detail = " ".join(str(exc).replace(token, "[redacted]").splitlines())
        raise SystemExit(f"Telegram send failed: {detail}") from None
    print(f"Published https://t.me/lotargo_blog/{message['message_id']}")


if __name__ == "__main__":
    main()
