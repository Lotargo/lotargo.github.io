import base64
import io
import json
import shutil
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from scripts import blog_mcp, publish_telegram_article, publish_telegram_rich


class BlogPublishingTests(unittest.TestCase):
    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.bundle = self.root / "draft"
        shutil.copytree(blog_mcp.ROOT / "examples/article-bundle", self.bundle)
        self.manifest_path = self.bundle / "article.json"
        self.manifest = json.loads(self.manifest_path.read_text(encoding="utf-8"))
        self.manifest["sources"]["tg-RU"] = "content/telegram.md"
        self.manifest["assets"] = "assets"
        self.manifest["distribution"] = {
            "telegram": {"ru": {"presentation": "rich-html", "cover": "assets/cover.png"}}
        }
        self.manifest_path.write_text(json.dumps(self.manifest), encoding="utf-8")
        (self.bundle / "content/telegram.md").write_text(
            "# Telegram & blog\n\nA **Rich Message**.", encoding="utf-8"
        )
        (self.bundle / "assets").mkdir()
        (self.bundle / "assets/cover.png").write_bytes(b"fixture cover")

    def test_preview_keeps_site_assets_and_matches_archived_telegram_edition(self) -> None:
        (self.bundle / "internal-notes.txt").write_text("private draft notes", encoding="utf-8")
        preview_dir = self.root / "preview"
        preview, data = blog_mcp.prepare_article(str(self.bundle), str(preview_dir))
        self.assertIn("<h1>Telegram &amp; blog</h1>", preview["telegram_html"])
        self.assertIn("<p>A <b>Rich Message</b>.</p>", preview["telegram_html"])
        self.assertIn('src="tg://photo?id=cover"', preview["telegram_html"])
        self.assertIn('<tg-button type="url"', preview["telegram_html"])
        self.assertTrue(Path(preview["local_preview"]).is_file())
        self.assertTrue((preview_dir / "blog/assets/example-article/cover.png").is_file())
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            self.assertIn("content/telegram.md", archive.namelist())
            self.assertNotIn("internal-notes.txt", archive.namelist())
            self.assertEqual(archive.read("assets/cover.png"), b"fixture cover")
        packed = self.root / "packed.zip"
        packed.write_bytes(data)
        with patch("zipfile.time.localtime", return_value=(2030, 1, 1, 0, 0, 0, 1, 1, -1)):
            reopened = blog_mcp.article_preview(str(packed))
        self.assertEqual(reopened["preview_id"], preview["preview_id"])

    def test_article_publish_commits_only_the_validated_bundle(self) -> None:
        preview = blog_mcp.article_preview(str(self.bundle))
        head = {
            "data": {"repository": {
                "ref": {"target": {"oid": "head"}},
                "staged": None,
                "publisher": {"oid": "active"},
            }}
        }
        commit = {"data": {"createCommitOnBranch": {"commit": {"oid": "next", "url": "url"}}}}
        with patch.object(blog_mcp, "github", side_effect=[json.dumps(head), json.dumps(commit)]) as gh:
            publication = blog_mcp.article_publish(str(self.bundle), preview["preview_id"])
        self.assertEqual(publication["state"], "queued")
        for call in gh.call_args_list:
            self.assertEqual(call.args, ("api", "graphql", "--input", "-"))
        request = gh.call_args.kwargs["data"]["variables"]["input"]
        self.assertEqual(request["expectedHeadOid"], "head")
        addition, = request["fileChanges"]["additions"]
        self.assertEqual(addition["path"], ".article-import/example-article/bundle.zip")
        with zipfile.ZipFile(io.BytesIO(base64.b64decode(addition["contents"]))) as archive:
            self.assertIn("article.html", archive.namelist())

        (self.bundle / "assets/cover.png").write_bytes(b"changed")
        with patch.object(blog_mcp, "github") as gh:
            with self.assertRaisesRegex(ValueError, "changed since preview"):
                blog_mcp.article_publish(str(self.bundle), preview["preview_id"])
        gh.assert_not_called()

    def test_rich_article_sends_and_edits_with_multipart_cover(self) -> None:
        preview = self.root / "preview"
        blog_mcp.article_preview(str(self.bundle), str(preview))
        article = publish_telegram_article.load_article(
            preview, preview / "blog/content/example-article.article.json", blog_mcp.SITE
        )
        with patch.object(publish_telegram_article.legacy, "read_telegram_response") as send:
            publish_telegram_article.publish_article("fixture", "-1001", article)
            publish_telegram_article.edit_existing_article(
                "fixture", "-1001", article, {"message_id": 321}
            )
        for call, method in zip(send.call_args_list, ("sendRichMessage", "editMessageText")):
            request, actual_method = call.args
            self.assertEqual(actual_method, method)
            self.assertIn(b'name="rich_message"', request.data)
            self.assertIn(b'"media": "attach://cover"', request.data)
            self.assertIn(b'name="cover"; filename="cover.png"', request.data)
        self.assertIn(b'name="message_id"\r\n\r\n321', send.call_args.args[0].data)

    def test_site_only_article_does_not_send_to_telegram(self) -> None:
        self.manifest["distribution"]["telegram"]["ru"]["enabled"] = False
        self.manifest_path.write_text(json.dumps(self.manifest), encoding="utf-8")
        preview = self.root / "preview"
        info = blog_mcp.article_preview(str(self.bundle), str(preview))
        self.assertIsNone(info["telegram_channel"])
        with patch.object(publish_telegram_article, "publish_article") as send:
            count = publish_telegram_article.publish_articles(
                preview, [preview / "blog/content/example-article.article.json"],
                None, None, blog_mcp.SITE, False, False,
            )
        self.assertEqual(count, 0)
        send.assert_not_called()

    def test_standalone_dispatch_uses_exact_approved_html(self) -> None:
        post = self.root / "post.html"
        post.write_text("<h1>Тезис</h1>", encoding="utf-8")
        preview = blog_mcp.telegram_preview(str(post))
        with patch.object(blog_mcp, "github", return_value="queued") as gh:
            result = blog_mcp.telegram_publish(str(post), preview["preview_id"])
        self.assertEqual(result["channel"], "@lotargo_blog")
        self.assertEqual(
            gh.call_args.kwargs["data"],
            {"post_id": preview["preview_id"], "body": "<h1>Тезис</h1>"},
        )

        with patch.dict("os.environ", {
            "POST_HTML": preview["html"], "POST_ID": preview["preview_id"],
            "GITHUB_RUN_ID": "12",
        }):
            previous = {
                "databaseId": 11, "displayTitle": f"Telegram Rich Message {preview['preview_id']}",
                "conclusion": "success", "url": "https://example.test/11",
            }
            with patch.object(
                publish_telegram_rich.subprocess, "check_output", return_value=json.dumps([previous])
            ), patch.object(publish_telegram_rich, "telegram_request_json") as send:
                with self.assertRaisesRegex(SystemExit, "already has a send attempt"):
                    publish_telegram_rich.main()
            send.assert_not_called()

    def test_standalone_workflow_verifies_destination_before_sending(self) -> None:
        post = self.root / "post.html"
        post.write_text("<h1>Тезис</h1>", encoding="utf-8")
        preview = blog_mcp.telegram_preview(str(post))
        with patch.dict("os.environ", {
            "POST_HTML": preview["html"], "POST_ID": preview["preview_id"],
            "GITHUB_RUN_ID": "12", "TELEGRAM_BOT_TOKEN": "fixture",
            "TELEGRAM_RU_CHAT_ID": "-1001",
        }), patch.object(publish_telegram_rich.subprocess, "check_output", return_value="[]"):
            bot = {"username": "lotargo_github_io_bot"}
            proper_chat = {"username": "lotargo_blog"}
            wrong_chat = {"username": "another_channel"}
            with patch.object(publish_telegram_rich, "telegram_request_json",
                              side_effect=[bot, wrong_chat]) as send:
                with self.assertRaisesRegex(SystemExit, "do not match"):
                    publish_telegram_rich.main()
                self.assertEqual(send.call_count, 2)

            with patch.object(publish_telegram_rich, "telegram_request_json",
                              side_effect=[bot, proper_chat, {"message_id": 321}]) as send:
                publish_telegram_rich.main()
                send.assert_called_with(
                    "fixture", "sendRichMessage",
                    {"chat_id": "-1001", "rich_message": {"html": preview["html"]}},
                )


if __name__ == "__main__":
    unittest.main()
