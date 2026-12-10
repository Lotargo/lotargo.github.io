
from __future__ import annotations

import asyncio
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from urllib.request import ProxyHandler, build_opener

from lotargo.cli import main


REPOSITORY = Path(__file__).resolve().parents[1]


def command(*args):
    with redirect_stdout(io.StringIO()) as stdout:
        code = main(["--json", *map(str, args)])
    return code, json.loads(stdout.getvalue())


class DirectoryThemeTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.directory = Path(directory.name).resolve()
        self.root = self.directory / "Second site"
        code, result = command("init", self.root, "--site-id", "second-site", "--base-url",
                               "https://second-site.example/notes", "--title", "Independent field journal")
        self.assertEqual(code, 0, result)

    def cli(self, *args, expected=0):
        code, result = command("--root", self.root, *args)
        self.assertEqual(code, expected, result)
        return result["data"] if expected == 0 else result["errors"][0]

    def write(self, name, value):
        target = self.root / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")
        return target

    def test_scaffold_builds_under_a_subpath_and_reads_the_site_data(self):
        doctor = self.cli("doctor")
        self.assertIsNone(doctor["repository"])
        self.assertEqual(doctor["integrations"], {"engagement": False, "telegram": False, "telegram_channel": None})
        self.assertEqual(self.cli("build")["articles"], 0)

        self.cli("article", "new", "rain-notes", "--title", "Rain notes")
        self.assertEqual(self.cli("article", "publish", "rain-notes", expected=2)["code"], "INVALID_CONTENT")
        folder = self.root / "content/articles/rain-notes"
        raw = json.loads((folder / "article.json").read_bytes())
        raw["post"]["title"] = {"ru": "Дождевые заметки", "en": "Rain notes"}
        raw["post"]["description"] = {"ru": "Новая запись в журнале.", "en": "A new journal entry."}
        source = self.write(".lotargo/article-input.json", raw)
        self.cli("article", "edit", "rain-notes", "--meta", "--from", source)
        (folder / "content/ru.md").write_text("# Дождевые заметки\n\nУ воды тихо.\n", encoding="utf-8")
        (folder / "content/en.md").write_text("# Rain notes\n\nThe bank is quiet.\n", encoding="utf-8")
        self.assertEqual(self.cli("build")["articles"], 0)
        self.cli("article", "publish", "rain-notes")

        out = self.root / ".pages-source"
        first, second = self.cli("build"), self.cli("build")
        self.assertEqual(first["files"], second["files"])
        self.assertEqual(first["articles"], 1)
        article = (out / "blog/posts/rain-notes.html").read_text(encoding="utf-8")
        self.assertIn('href="https://second-site.example/notes/blog/posts/rain-notes.html"', article)
        self.assertIn('href="/notes/assets/css/field.css"', article)
        self.assertIn('src="/notes/assets/js/field.js"', article)
        self.assertIn("У воды тихо.", article)
        self.assertIn("The bank is quiet.", article)
        for word in ("lotargo.github.io", "firebase", "t.me", "github.io"):
            self.assertNotIn(word, article)
        self.assertFalse((out / "assets/js/firebase-config.js").exists())
        self.assertFalse((out / "content").exists())

        home = self.cli("site", "show", "home")["content"]
        home["heading"]["en"] = "Read the rain"
        source = self.write(".lotargo/home-input.json", home)
        self.cli("site", "edit", "home", "--from", source)
        self.cli("config", "set", "ui.dock", "left")
        self.assertEqual(self.cli("config", "get", "ui.dock")["value"], "left")
        changed = self.cli("build")
        self.assertNotEqual(first["files"]["index.html"], changed["files"]["index.html"])
        html = (out / "index.html").read_text(encoding="utf-8")
        self.assertIn("Read the rain", html)
        self.assertIn('data-dock="left"', html)

        before = (self.root / "content/site/navigation.json").read_bytes()
        broken = self.write(".lotargo/nav-input.json", [
            {"href": "../elsewhere", "label": {"ru": "Ссылка", "en": "Link"}},
        ])
        self.assertEqual(self.cli("site", "edit", "navigation", "--from", broken, expected=2)["code"], "INVALID_CONTENT")
        self.assertEqual((self.root / "content/site/navigation.json").read_bytes(), before)
        code, error = command("init", self.root)
        self.assertEqual((code, error["errors"][0]["code"]), (3, "SITE_EXISTS"))

        subprocess.run(["git", "add", "--all"], cwd=self.root, check=True, capture_output=True)
        self.assertEqual(self.cli("validate", "--staged")["articles"], 1)

    def test_bundle_roundtrip_without_publishing_scripts_in_the_site(self):
        self.cli("article", "new", "field-log", "--title", "Field log")
        folder = self.root / "content/articles/field-log"
        raw = json.loads((folder / "article.json").read_bytes())
        raw["post"]["description"] = {"ru": "Заметка о тумане.", "en": "A note about fog."}
        self.write("content/articles/field-log/article.json", raw)
        archive = self.directory / "field-log.zip"
        self.cli("article", "pack", "field-log", "--output", archive)
        report = self.cli("article", "import", archive, "--update", "--dry-run")
        self.assertEqual(report["slug"], "field-log")
        self.assertEqual(report["paths"], [])
        self.assertFalse((self.root / "scripts").exists())


class SiteMcpTests(unittest.IsolatedAsyncioTestCase):
    async def test_site_server_uses_the_same_commands_and_profile(self):
        try:
            from mcp import ClientSession, StdioServerParameters
            from mcp.client.stdio import stdio_client
        except ImportError:
            self.skipTest("MCP extra is unavailable.")

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / "site"
            code, result = command("init", root, "--base-url", "https://second.example/notes")
            self.assertEqual(code, 0, result)
            parameters = StdioServerParameters(
                command=sys.executable,
                args=["-m", "lotargo", "--root", str(root), "mcp", "serve"],
                env={**os.environ, "PYTHONPATH": os.pathsep.join(
                    part for part in (str(REPOSITORY / "src"), os.environ.get("PYTHONPATH")) if part
                )},
                cwd=str(root),
            )

            def value(output):
                self.assertFalse(output.isError)
                return json.loads(output.content[0].text)

            async with asyncio.timeout(35), stdio_client(parameters) as (read, write):
                async with ClientSession(read, write) as session:
                    await session.initialize()
                    tools = {tool.name for tool in (await session.list_tools()).tools}
                    self.assertEqual(tools, {
                        "site_status", "site_validate", "site_preview", "project_list", "project_upsert", "article_draft",
                        "site_diff", "site_stage", "site_commit", "site_push",
                    })
                    response = value(await session.call_tool("site_validate"))
                    _, cli = command("--root", root, "validate")
                    self.assertEqual(response["data"], cli["data"])
                    response = value(await session.call_tool("article_draft", {
                        "slug": "a-note", "title": "Field note", "dry_run": True,
                    }))
                    _, cli = command("--root", root, "article", "new", "a-note", "--title", "Field note", "--dry-run")
                    self.assertEqual(response["data"], cli["data"])
                    status = value(await session.call_tool("site_status"))
                    self.assertEqual(status["data"]["branch"], "main")
                    stage = value(await session.call_tool("site_stage", {"entities": ["."], "dry_run": True}))
                    self.assertEqual(stage["data"], {"paths": ["."], "applied": False})
                    empty = value(await session.call_tool("site_stage", {"entities": []}))
                    self.assertFalse(empty["ok"])
                    self.assertEqual(empty["errors"][0]["code"], "USAGE")

                    preview = value(await session.call_tool("site_preview"))
                    self.assertTrue(preview["ok"], preview)
                    url = preview["data"]["url"]
                    self.assertTrue(url.endswith("/notes/"), url)
                    with build_opener(ProxyHandler({})).open(url, timeout=3) as response:
                        self.assertIn(b"/notes/assets/css/field.css", response.read())
