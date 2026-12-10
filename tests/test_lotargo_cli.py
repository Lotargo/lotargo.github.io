from __future__ import annotations

import io
import json
import shutil
import subprocess
import tempfile
import threading
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import ProxyHandler, build_opener

from lotargo.cli import main, preview_site
from lotargo.workspace import read_workspace


ROOT = Path(__file__).resolve().parents[1]


class LotargoCliTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()
        shutil.copyfile(ROOT / "lotargo.toml", self.root / "lotargo.toml")
        self.write(".gitignore", "/.lotargo/\n/.pages-source/\n/specs/\n")
        self.write("index.html", '<!doctype html><a href="blog/">Blog</a>')
        self.write("blog/index.html", '<!doctype html><a href="posts/example.html">Example</a>')
        self.write("blog/posts/example.html", '<!doctype html><script src="../../assets/js/projects.js"></script>')
        self.write("blog/content/example.ru.md", "# Пример\n")
        self.write("blog/content/example.en.md", "# Example\n")
        self.write("blog/content/example.tg-RU.md", "Telegram edition\n")
        self.write("blog/posts/draft.html", "An unregistered page")
        self.write("specs/local.md", "Local specification")
        self.write(".article-import/draft/bundle.zip", "Import queue")
        self.write("assets/js/firebase-config.js", "window.LOTARGO_FIREBASE = {enabled: true};")
        self.write("assets/js/projects.js", 'window.PORTFOLIO_PROJECTS = [{"title": "Example", "category": "RAG"}];')
        localized = {"en": "Example", "ru": "Пример"}
        self.posts = [{
            "slug": "example", "date": "2026-07-15", "url": "./blog/posts/example.html",
            "href": "./example.html", "title": localized, "shortTitle": localized,
            "type": localized, "description": localized,
        }]
        self.write_registry()
        (self.root / "schemas").mkdir()
        shutil.copyfile(
            ROOT / "schemas/article-bundle.schema.json", self.root / "schemas/article-bundle.schema.json",
        )
        self.write("blog/content/example.article.json", json.dumps({
            "format_version": 1, "slug": "example", "date": "2026-07-15",
            "sources": {"ru": "content/ru.md", "en": "content/en.md"},
            "post": {key: localized for key in ("title", "shortTitle", "type", "description")},
        }))

    def write(self, name, content):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")

    def write_registry(self):
        self.write(
            "assets/js/blog-posts.js",
            "window.BLOG_POSTS = " + json.dumps(self.posts) + ";\nwindow.BLOG_SITE_NOTIFICATIONS = [];",
        )

    def command(self, *args):
        stdout = io.StringIO()
        with redirect_stdout(stdout):
            code = main(["--root", str(self.root), "--json", *args])
        return code, json.loads(stdout.getvalue())

    def git(self, *args):
        result = subprocess.run(
            ["git", "-c", "core.hooksPath=" + (self.root / ".empty-hooks").as_posix(), *args],
            cwd=self.root, capture_output=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr.decode("utf-8", errors="replace"))
        return result.stdout

    def test_build_repeats_and_preserves_last_good_output(self):
        code, first = self.command("build")
        self.assertEqual(code, 0, first)
        code, second = self.command("build")
        self.assertEqual(code, 0, second)
        self.assertEqual(first["data"]["files"], second["data"]["files"])
        self.assertEqual(first["data"]["content_sha256"], second["data"]["content_sha256"])
        output = self.root / ".pages-source"
        self.assertTrue((output / "blog/posts/example.html").is_file())
        self.assertFalse((output / "specs").exists())
        self.assertFalse((output / ".article-import").exists())
        self.assertFalse((output / "blog/posts/draft.html").exists())
        self.assertFalse((output / "blog/content/example.tg-RU.md").exists())

        self.write("blog/index.html", '<!doctype html><a href="posts/missing.html">Missing</a>')
        code, targeted = self.command("validate", "article:example")
        self.assertEqual(code, 0, targeted)
        self.assertEqual(targeted["data"]["articles"], 1)
        code, failed = self.command("build")
        self.assertEqual(code, 2)
        self.assertEqual(failed["errors"][0]["code"], "INVALID_CONTENT")
        self.assertIn("posts/example.html", (output / "blog/index.html").read_text(encoding="utf-8"))

    def test_staged_validation_reads_the_index_and_its_profile(self):
        self.git("init", "--template=", "-q")
        self.git("add", "--all")
        self.write("assets/js/blog-posts.js", "Broken working copy")
        self.write("lotargo.toml", "Broken profile")
        self.write("schemas/article-bundle.schema.json", "Broken schema")
        before = self.git("status", "--porcelain=v2", "-z")
        code, report = self.command("validate", "article:example", "--staged")
        self.assertEqual(code, 0, report)
        self.assertEqual(report["data"]["source"], "index")
        self.assertEqual(report["data"]["articles"], 1)
        self.assertEqual(self.git("status", "--porcelain=v2", "-z"), before)

    def test_status_preserves_rename_paths(self):
        self.git("init", "--template=", "-q")
        self.git("add", "--all")
        self.git("-c", "user.name=Lotargo Test", "-c", "user.email=local@example.test",
                 "-c", "commit.gpgsign=false", "commit", "-qm", "Fixture")
        before = "blog/content/example.ru.md"
        after = "blog/content/источник с пробелами.md"
        self.git("mv", "--", before, after)
        code, report = self.command("status", "--short")
        self.assertEqual(code, 0, report)
        self.assertEqual(report["data"]["staged"], ["article:example"])
        entry = report["data"]["entries"][0]
        self.assertEqual((entry["original_path"], entry["path"]), (before, after))

    def test_preview_serves_the_isolated_tree_on_loopback(self):
        profile = (self.root / "lotargo.toml").read_text(encoding="utf-8")
        self.write("lotargo.toml", profile.replace("https://lotargo.github.io", "https://lotargo.github.io/portfolio"))
        opener = build_opener(ProxyHandler({}))
        with preview_site(read_workspace(self.root), "article:example", 0) as (server, report):
            self.assertEqual(server.server_address[0], "127.0.0.1")
            self.assertIn("/portfolio/blog/posts/example.html", report["url"])
            thread = threading.Thread(target=server.serve_forever)
            thread.start()
            try:
                with opener.open(report["url"], timeout=3) as response:
                    self.assertIn(b"projects.js", response.read())
                base = report["url"].split("/blog/")[0]
                with opener.open(base + "/assets/js/firebase-config.js", timeout=3) as response:
                    self.assertIn(b"enabled: false", response.read())
                with self.assertRaises(HTTPError) as missing:
                    opener.open(base + "/specs/local.md", timeout=3)
                self.assertEqual(missing.exception.code, 404)
            finally:
                server.shutdown()
                thread.join()
        self.assertFalse((self.root / ".pages-source").exists())
        self.assertFalse(list((self.root / ".lotargo").glob("preview-*")))


if __name__ == "__main__":
    unittest.main()
