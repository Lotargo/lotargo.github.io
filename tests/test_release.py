
import json
import unittest
from copy import deepcopy
from pathlib import Path
from unittest.mock import patch

from scripts import blog_mcp  # Loads the compatibility script path used by the workflows.
from scripts import telegram_delivery

from lotargo.release import direct_request, exact_release_status
from lotargo.workspace import OperationError, read_workspace


ROOT = Path(__file__).resolve().parents[1]
COMMIT = "a" * 40


class Store:
    def __init__(self):
        self.publications = {"format_version": 1, "posts": {}}
        self.ledger = {"format_version": 1, "deliveries": {}}
        self.writes = 0

    def read(self):
        return deepcopy(self.publications), deepcopy(self.ledger)

    def save(self, ledger, publications=None):
        self.writes += 1
        self.ledger = deepcopy(ledger)
        if publications is not None:
            self.publications = deepcopy(publications)


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        self.workspace = read_workspace(ROOT)
        self.destination = telegram_delivery.destination(self.workspace)
        self.request = direct_request(self.destination, COMMIT, action="publish", body="<b>Approved</b>")

    def test_delivery_checks_recipient_before_sending_and_persists_idempotency(self):
        store = Store()
        api = telegram_delivery.Telegram("test-token", "-1001")
        bot = {"username": self.workspace.telegram_bot}
        chat = {"type": "channel", "id": -1001, "username": "lotargo_blog"}
        with patch.object(telegram_delivery, "telegram_request_json", side_effect=[bot, {**chat, "username": "other"}]) as call:
            with self.assertRaises(OperationError) as error:
                telegram_delivery.deliver(self.workspace, self.request, None, store, api)
            self.assertEqual(error.exception.diagnostic["code"], "TELEGRAM_DESTINATION_MISMATCH")
            self.assertEqual([args.args[1] for args in call.call_args_list], ["getMe", "getChat"])
            self.assertEqual(store.writes, 0)
        message = {"message_id": 321, "chat": chat}
        with patch.object(
            telegram_delivery, "telegram_request_json", side_effect=[bot, chat, message, bot, chat],
        ) as call:
            first = telegram_delivery.deliver(self.workspace, self.request, None, store, api)
            repeat = telegram_delivery.deliver(self.workspace, self.request, None, store, api)
        self.assertEqual(first["state"], "published")
        self.assertEqual(repeat["state"], "skipped")
        self.assertEqual(first["message_id"], repeat["message_id"])
        self.assertEqual(first["post_url"], "https://t.me/lotargo_blog/321")
        self.assertEqual(sum(call.args[1] == "sendRichMessage" for call in call.call_args_list), 1)
        self.assertEqual(store.writes, 2)

    def test_ambiguous_request_is_not_sent_again(self):
        store = Store()
        api = telegram_delivery.Telegram("test-token", "-1001")
        chat = {"type": "channel", "id": -1001, "username": "lotargo_blog"}
        with patch.object(api, "verified_chat", return_value=chat), patch.object(
            api, "send", side_effect=TimeoutError,
        ) as send:
            first = telegram_delivery.deliver(self.workspace, self.request, None, store, api)
            second = telegram_delivery.deliver(self.workspace, self.request, None, store, api)
        self.assertEqual(first["state"], "delivery_unknown")
        self.assertEqual(second["state"], "delivery_unknown")
        send.assert_called_once()
        self.assertEqual(store.ledger["deliveries"][first["key"]]["status"], "delivery_unknown")

    def test_successful_import_alone_does_not_confirm_pages(self):
        run = {"databaseId": 15, "headSha": COMMIT, "status": "in_progress", "url": "https://example.test/15"}
        with patch("lotargo.release.gh", side_effect=["[]", json.dumps([run])]):
            pending = exact_release_status(self.workspace, COMMIT)
        self.assertEqual(pending["phase"], "import")
        self.assertEqual(pending["status"], "in_progress")
        finished = {**run, "status": "completed", "conclusion": "success"}
        with patch("lotargo.release.gh", side_effect=["[]", json.dumps([finished])]):
            self.assertEqual(exact_release_status(self.workspace, COMMIT)["status"], "unknown")

    def test_pages_status_uses_provenance_from_the_release_report(self):
        installed = "b" * 40
        deployed = "c" * 40
        report = {"run_id": 15, "repository": self.workspace.repository, "branch": "main", "status": "success",
                  "source_commit": COMMIT, "install_commit": installed, "built_commit": deployed}
        candidates = [
            {"databaseId": 16, "attempt": 1, "headSha": "d" * 40, "event": "push", "status": "completed",
             "conclusion": "success", "url": "https://example.test/16"},
            {"databaseId": 15, "attempt": 1, "headSha": deployed, "event": "workflow_run", "status": "completed",
             "conclusion": "success", "url": "https://example.test/15"},
        ]

        def github(workspace, *args):
            if args[:2] == ("run", "list"):
                return json.dumps(candidates)
            folder = Path(args[args.index("--dir") + 1])
            selected = report if args[2] == "15" else {**report, "run_id": 16, "source_commit": "d" * 40,
                                                       "install_commit": None, "built_commit": "d" * 40}
            (folder / "release.json").write_text(json.dumps(selected), encoding="utf-8")
            return ""

        with patch("lotargo.release.gh", side_effect=github):
            result = exact_release_status(self.workspace, COMMIT)
            unknown = exact_release_status(self.workspace, "e" * 40)
        self.assertEqual((result["source_commit"], result["install_commit"], result["built_commit"]),
                         (COMMIT, installed, deployed))
        self.assertEqual(result["run_id"], 15)
        self.assertEqual(unknown["status"], "unknown")
