
"""Execute a channel-verified, explicitly approved Telegram request."""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
from pathlib import Path
from urllib.request import Request, urlopen

from delivery_inputs import approved_bundle, installed_article
from publish_telegram import normalize_chat_id, telegram_request_json
from publish_telegram_article import (
    delete_message, edit_existing_article, load_article, publication_action, publish_article, record_article,
)
from site_release import bot_commit, json_file, push_branch, within_branch, write_report

from lotargo.articles import PUBLICATIONS
from lotargo.files import ordinary_path, unique_fields
from lotargo.git_cli import checked, resolve_commit
from lotargo.release import DELIVERY_LEDGER, direct_request, fingerprint, gh
from lotargo.workspace import OperationError, read_workspace


class DeliveryStore:
    def __init__(self, root: Path, branch: str):
        self.root = root
        self.branch = branch

    def refresh(self) -> None:
        checked(self.root, "fetch", "origin", f"refs/heads/{self.branch}", code="GIT_FETCH_FAILED")
        checked(self.root, "merge", "--ff-only", "FETCH_HEAD", code="STALE_DELIVERY_BRANCH")

    def read(self) -> tuple[dict, dict]:
        self.refresh()
        documents = []
        for name, entries in ((PUBLICATIONS, "posts"), (DELIVERY_LEDGER, "deliveries")):
            path = self.root / name
            ordinary_path(path, self.root)
            value = json_file(path) if path.is_file() else {"format_version": 1, entries: {}}
            if value.get("format_version") != 1 or not isinstance(value.get(entries), dict):
                raise ValueError(f"{name} has an invalid format.")
            documents.append(value)
        return tuple(documents)

    def save(self, ledger: dict, publications: dict | None = None) -> None:
        records = {DELIVERY_LEDGER: ledger}
        if publications is not None:
            records[PUBLICATIONS] = publications
        for name, data in records.items():
            path = self.root / name
            ordinary_path(path, self.root)
            write_report(path, data)
        checked(self.root, "add", "--", *records)
        bot_commit(self.root, "Record Telegram delivery state")
        push_branch(self.root, self.branch)


class Telegram:
    def __init__(self, token: str, recipient: str):
        self.token = token
        self.recipient = normalize_chat_id(recipient)

    def verified_chat(self, workspace) -> dict:
        if not self.token or not self.recipient or not workspace.telegram_enabled:
            raise ValueError("Telegram delivery is disabled or its credentials are missing.")
        bot = telegram_request_json(self.token, "getMe", {})
        chat = telegram_request_json(self.token, "getChat", {"chat_id": self.recipient})
        username = chat.get("username")
        if (
            bot.get("username", "").casefold() != workspace.telegram_bot.casefold()
            or chat.get("type") != "channel" or type(chat.get("id")) is not int
            or not isinstance(username, str) or ("@" + username).casefold() != workspace.telegram_channel.casefold()
        ):
            raise OperationError("TELEGRAM_DESTINATION_MISMATCH", "Configured credentials do not match the approved channel.",
                                 exit_code=5)
        return chat

    def send(self, chat: dict, body: str | None, article, action: str, existing: dict | None) -> dict:
        chat_id = str(chat["id"])
        if body is not None:
            return telegram_request_json(self.token, "sendRichMessage", {
                "chat_id": chat_id, "rich_message": {"html": body},
            })
        if action == "edit":
            return edit_existing_article(self.token, chat_id, article, existing)
        return publish_article(self.token, chat_id, article)

    def remove(self, chat: dict, message_id: int) -> None:
        delete_message(self.token, str(chat["id"]), message_id)


def deliver(workspace, request: dict, article, store, api, *, legacy_attempt=None) -> dict:
    chat = api.verified_chat(workspace)
    publications, ledger = store.read()
    records = ledger["deliveries"]
    body = request.get("body")
    slug = article.slug if article else None
    content_hash = article.source_hash if article else request["post_id"]
    entity = f"article:{slug}" if article else f"rich:{request['post_id']}"
    channel_id = chat["id"]
    key = fingerprint([channel_id, entity, content_hash])
    previous = records.get(key)
    if previous and previous["status"] == "confirmed":
        return {**previous, "state": "skipped", "key": key}
    if any(item.get("status") in ("pending", "delivery_unknown") and
           (item.get("channel_id"), item.get("entity")) == (channel_id, entity) for item in records.values()):
        return {"state": "delivery_unknown", "key": key, "entity": entity}
    if body is not None and legacy_attempt is not None and legacy_attempt(request["post_id"]):
        return {"state": "delivery_unknown", "key": key, "entity": entity, "reason": "legacy_attempt"}

    existing = publications["posts"].get(slug) if article else None
    requested = request["action"]
    action = requested
    if existing is not None and existing.get("channel_id") != channel_id:
        raise OperationError("TELEGRAM_DESTINATION_MISMATCH", "The recorded message belongs to another channel.", exit_code=5)
    if existing and existing.get("source_hash") == content_hash:
        return {"state": "skipped", "key": key, "message_id": existing["message_id"], "post_url": existing.get("post_url")}
    if requested == "upsert":
        action = publication_action(existing, article, False)
        if action == "replace":
            raise ValueError("A format change requires an explicit replacement preview.")
    if action == "publish" and existing is not None:
        raise ValueError("This article already has a Telegram message. Preview an edit or replacement.")
    if requested in ("edit", "replace"):
        if not existing or existing.get("message_id") != request.get("message_id"):
            raise ValueError("PREVIEW_STALE: The recorded Telegram message changed.")
        if requested == "edit" and publication_action(existing, article, False) != "edit":
            raise ValueError("A format change requires an explicit replacement preview.")

    record = {
        "status": "pending", "channel_id": channel_id, "entity": entity, "source_hash": content_hash,
        "source_commit": request["source_commit"], "action": action,
    }
    records[key] = record
    # The remote state reserves the request before the first potentially irreversible API call.
    store.save(ledger)
    try:
        message = api.send(chat, body, article, action, existing)
        message_id = message.get("message_id")
        if type(message_id) is not int or message_id <= 0 or message.get("chat", {}).get("id") != channel_id:
            raise ValueError("Telegram did not confirm the message in the approved channel.")
    except (OSError, RuntimeError, ValueError, AttributeError):
        record["status"] = "delivery_unknown"
        try:
            store.save(ledger)
        except (OSError, OperationError):
            pass  # The remote reservation still prevents a repeated send.
        return {"state": "delivery_unknown", "key": key, "entity": entity}

    post_url = f"https://t.me/{chat['username']}/{message_id}"
    record.update(status="confirmed", message_id=message_id, post_url=post_url)
    if article:
        record_article(publications, article, message, action)
    if action == "replace":
        record.update(previous_message_id=existing["message_id"], cleanup="pending")
    try:
        store.save(ledger, publications if article else None)
    except (OSError, OperationError):
        return {"state": "delivery_unknown", "key": key, "entity": entity}
    if action == "replace":
        try:
            api.remove(chat, existing["message_id"])
            record["cleanup"] = "confirmed"
        except (OSError, RuntimeError):
            record["cleanup"] = "delivery_unknown"
        try:
            store.save(ledger)
        except (OSError, OperationError):
            record["cleanup"] = "delivery_unknown"
    return {**record, "state": "published", "key": key}


def destination(workspace) -> dict:
    return {"repository": workspace.repository, "branch": workspace.publish_branch,
            "site_url": workspace.base_url, "channel": workspace.telegram_channel}


def current_page_release(workspace) -> dict:
    request = Request(f"{workspace.base_url}/assets/data/page-release.json", headers={"Cache-Control": "no-cache"})
    with urlopen(request, timeout=15) as result:
        if result.geturl() != request.full_url:
            raise ValueError("The Pages release receipt redirected to another URL.")
        return json.loads(result.read(65_536), object_pairs_hook=unique_fields)


def previous_rich_attempt(workspace, post_id: str) -> bool:
    data = json.loads(gh(
        workspace, "run", "list", "--repo", workspace.repository, "--event", "workflow_dispatch",
        "--limit", "100", "--json", "displayTitle,conclusion",
    ))
    return any(item["displayTitle"] == f"Telegram Rich Message {post_id}" and
               item["conclusion"] not in ("cancelled", "skipped") for item in data)


def execute(root: Path, request: dict | None, imported: dict | None, built_commit: str | None, api) -> dict:
    workspace = read_workspace(root)
    store = DeliveryStore(root, workspace.publish_branch)
    store.refresh()
    tip = resolve_commit(root, "HEAD")
    results = []
    with tempfile.TemporaryDirectory(prefix="telegram-delivery-") as directory:
        work = Path(directory).resolve()
        if request is not None:
            if request.get("destination") != destination(workspace):
                raise ValueError("PREVIEW_STALE: The approved destination changed.")
            revision = request["source_commit"]
            within_branch(root, revision, tip)
            article = None
            if request["kind"] == "rich":
                expected = direct_request(destination(workspace), revision, action=request["action"], body=request["body"])
            elif request["kind"] == "article":
                deployed = current_page_release(workspace)
                if (deployed.get("built_commit"), deployed.get("repository"), deployed.get("branch")) != (
                    revision, workspace.repository, workspace.publish_branch,
                ):
                    raise ValueError("Telegram delivery requires the approved commit to be live on Pages.")
                preview, prior = installed_article(root, revision, request["slug"], work, output=work / "preview")
                if preview["telegram_channel"] != workspace.telegram_channel:
                    raise ValueError("Telegram delivery is disabled for this article.")
                expected = direct_request(
                    destination(workspace), revision, action=request["action"], article=preview,
                    message_id=prior.get("message_id") if request["action"] in ("edit", "replace") else None,
                )
                slug = request["slug"]
                article = load_article(work / "preview",
                                       work / "preview/blog/content" / f"{slug}.article.json", workspace.base_url)
            else:
                raise ValueError("Unknown Telegram request kind.")
            if request != expected:
                raise ValueError("PREVIEW_STALE: The source or Telegram preview changed.")
            results.append(deliver(workspace, request, article, store, api,
                                   legacy_attempt=lambda post_id: previous_rich_attempt(workspace, post_id)))
        else:
            if (
                imported.get("install_commit") != built_commit or imported.get("version") != 1
                or imported.get("repository") != workspace.repository or imported.get("branch") != workspace.publish_branch
            ):
                raise ValueError("The import report is not for the deployed commit.")
            within_branch(root, built_commit, tip)
            for item in imported["requests"]:
                approved = item["request"]
                if approved["telegram_channel"] is None:
                    continue
                if approved["telegram_channel"] != workspace.telegram_channel or approved["telegram_action"] != "upsert":
                    raise ValueError("PREVIEW_STALE: The queued Telegram destination or action changed.")
                slug = approved["slug"]
                within_branch(root, item["source_commit"], built_commit)
                per_article = work / slug
                per_article.mkdir()
                approved_bundle(root, approved, item["source_commit"], per_article)
                preview, _ = installed_article(root, built_commit, slug, per_article, output=per_article / "preview")
                if preview["preview_id"] != approved["preview_id"]:
                    raise ValueError("PREVIEW_STALE: The deployed article differs from the approved request.")
                article = load_article(per_article / "preview",
                                       per_article / "preview/blog/content" / f"{slug}.article.json", workspace.base_url)
                results.append(deliver(workspace, {"action": "upsert", "source_commit": built_commit}, article, store, api))
    return {"deliveries": results}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--import-report", type=Path)
    parser.add_argument("--built-commit")
    args = parser.parse_args()
    token = os.environ.get("TELEGRAM_BOT_TOKEN", "")
    try:
        request = None if args.import_report else json.loads(os.environ["LOTARGO_TELEGRAM_REQUEST"], object_pairs_hook=unique_fields)
        imported = json_file(args.import_report) if args.import_report else None
        result = execute(
            Path.cwd().resolve(), request, imported, args.built_commit,
            Telegram(token, os.environ.get("TELEGRAM_RU_CHAT_ID", "")),
        )
    except (OSError, KeyError, TypeError, OperationError, RuntimeError, ValueError) as exc:
        detail = exc.diagnostic["message"] if isinstance(exc, OperationError) else str(exc)
        print(detail.replace(token, "[redacted]") if token else detail, file=sys.stderr)
        return exc.exit_code if isinstance(exc, OperationError) else 5
    print(json.dumps(result, ensure_ascii=True))
    return 6 if any(item["state"] == "delivery_unknown" or item.get("cleanup") == "delivery_unknown"
                    for item in result["deliveries"]) else 0


if __name__ == "__main__":
    raise SystemExit(main())
