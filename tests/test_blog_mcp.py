import asyncio
import base64
import hashlib
import io
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from types import SimpleNamespace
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
            with zipfile.ZipFile(packed, "w", compression=zipfile.ZIP_STORED) as transport:
                for name in reversed(archive.namelist()):
                    entry = zipfile.ZipInfo(name, (2031, 4, 5, 6, 7, 8))
                    transport.writestr(entry, archive.read(name))
        with patch("zipfile.time.localtime", return_value=(2030, 1, 1, 0, 0, 0, 1, 1, -1)):
            reopened, rebuilt = blog_mcp.prepare_article(str(packed))
        self.assertEqual(reopened["preview_id"], preview["preview_id"])
        self.assertEqual(rebuilt, data)
        self.assertEqual(preview["archive_sha256"], hashlib.sha256(data).hexdigest())
        self.assertNotEqual(preview["preview_id"], preview["archive_sha256"])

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
        query_variables = gh.call_args_list[0].kwargs["data"]["variables"]
        self.assertEqual(
            (query_variables["owner"], query_variables["name"]), ("Lotargo", "lotargo.github.io"),
        )
        request = gh.call_args.kwargs["data"]["variables"]["input"]
        self.assertEqual(request["expectedHeadOid"], "head")
        self.assertEqual(
            request["branch"],
            {"repositoryNameWithOwner": preview["repository"], "branchName": preview["branch"]},
        )
        addition, metadata = request["fileChanges"]["additions"]
        self.assertEqual(metadata["path"], ".article-import/example-article/request.json")
        self.assertEqual(json.loads(base64.b64decode(metadata["contents"])), blog_mcp.bundle_request(preview))
        self.assertEqual(addition["path"], ".article-import/example-article/bundle.zip")
        data = base64.b64decode(addition["contents"])
        self.assertEqual(hashlib.sha256(data).hexdigest(), preview["archive_sha256"])
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            self.assertIn("article.html", archive.namelist())

    def assert_preview_stale(self, preview_id: str) -> None:
        with patch.object(blog_mcp, "github") as gh:
            with self.assertRaisesRegex(ValueError, "PREVIEW_STALE"):
                blog_mcp.article_publish(str(self.bundle), preview_id)
        gh.assert_not_called()

    def test_article_approval_is_bound_to_content_and_destinations(self) -> None:
        preview = blog_mcp.article_preview(str(self.bundle))
        approved = preview["preview_id"]
        self.assert_preview_stale(preview["archive_sha256"])

        for name in ("content/ru.md", "content/telegram.md", "assets/cover.png"):
            with self.subTest(file=name):
                path = self.bundle / name
                original = path.read_bytes()
                try:
                    path.write_bytes(original + b"\nChanged")
                    self.assert_preview_stale(approved)
                finally:
                    path.write_bytes(original)

        for key, value in {
            "REPOSITORY": "example/portfolio",
            "BRANCH": "preview",
            "SITE": "https://example.test/portfolio",
            "CHANNEL": "@preview_fixture",
        }.items():
            with self.subTest(destination=key), patch.object(blog_mcp, key, value):
                self.assert_preview_stale(approved)

    def test_changed_legacy_html_invalidates_approval(self) -> None:
        _, data = blog_mcp.prepare_article(str(self.bundle))
        html_path = self.bundle / "article.html"
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            html_path.write_bytes(archive.read("article.html"))
        self.manifest.pop("render")
        self.manifest_path.write_text(json.dumps(self.manifest), encoding="utf-8")
        approved = blog_mcp.article_preview(str(self.bundle))["preview_id"]

        html_path.write_bytes(html_path.read_bytes() + b"\n<!-- changed -->")

        self.assert_preview_stale(approved)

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
            json.loads(gh.call_args.kwargs["data"]["request"]),
            preview["request"],
        )
        self.assertEqual(preview["request"]["body"], "<h1>Тезис</h1>")
        self.assertEqual(preview["request"]["destination"]["channel"], "@lotargo_blog")
        self.assertEqual(result["post_id"], preview["post_id"])
        with patch.object(blog_mcp, "CHANNEL", "@another_destination"), patch.object(blog_mcp, "github") as gh:
            with self.assertRaisesRegex(ValueError, "PREVIEW_STALE"):
                blog_mcp.telegram_publish(str(post), preview["preview_id"])
            gh.assert_not_called()

        environment = SimpleNamespace(environ={
            "POST_HTML": preview["html"], "POST_ID": preview["post_id"],
            "GITHUB_RUN_ID": "12",
        })
        with patch.object(publish_telegram_rich, "os", environment):
            previous = {
                "databaseId": 11, "displayTitle": f"Telegram Rich Message {preview['post_id']}",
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
        environment = SimpleNamespace(environ={
            "POST_HTML": preview["html"], "POST_ID": preview["post_id"],
            "GITHUB_RUN_ID": "12", "TELEGRAM_BOT_TOKEN": "fixture",
            "TELEGRAM_RU_CHAT_ID": "-1001",
        })
        with patch.object(publish_telegram_rich, "os", environment), patch.object(
            publish_telegram_rich.subprocess, "check_output", return_value="[]",
        ):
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


class BlogMcpTransportTests(unittest.IsolatedAsyncioTestCase):
    async def test_cli_and_mcp_share_the_article_approval(self) -> None:
        try:
            from mcp import ClientSession, StdioServerParameters
            from mcp.client.stdio import stdio_client
        except ModuleNotFoundError as exc:
            if exc.name != "mcp":
                raise
            self.skipTest("Install requirements-blog-mcp.txt to test the MCP transport")

        entry = str(blog_mcp.ROOT / "scripts/blog_mcp.py")
        bundle = str(blog_mcp.ROOT / "examples/article-bundle")
        report = await asyncio.to_thread(
            subprocess.run,
            [sys.executable, "-B", entry, "article-preview", bundle],
            check=True, capture_output=True, encoding="utf-8", timeout=20,
        )
        cli_preview = json.loads(report.stdout)
        with tempfile.TemporaryDirectory() as isolated:
            server = StdioServerParameters(
                command=sys.executable,
                args=["-B", entry, "serve"],
                cwd=isolated,
                env={"PATH": isolated, "GH_CONFIG_DIR": isolated, "GH_PROMPT_DISABLED": "1"},
            )
            async with (
                asyncio.timeout(20),
                stdio_client(server) as (reader, writer),
                ClientSession(reader, writer) as session,
            ):
                await session.initialize()
                preview = await session.call_tool("article_preview", {"bundle": bundle})
                self.assertFalse(preview.isError, preview.content)
                self.assertEqual(preview.structuredContent, cli_preview)

                stale = await session.call_tool("article_publish", {
                    "bundle": bundle, "preview_id": cli_preview["archive_sha256"],
                })
                self.assertTrue(stale.isError, stale.content)
                self.assertIn("PREVIEW_STALE", stale.content[0].text)


if __name__ == "__main__":
    unittest.main()
