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
from unittest.mock import patch

from lotargo.build import prepare_tree
from lotargo.catalog import static_array
from lotargo.cli import main, preview_site
from lotargo.project_writes import replace_file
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

    def manage_projects(self):
        source = ROOT / "schemas/project.schema.json"
        shutil.copyfile(source, self.root / "schemas/project.schema.json")
        self.write("content/site/categories.json", json.dumps([{"code": "RAG", "en": "RAG", "ru": "RAG"}]))
        initial = {
            "schema_version": 1, "slug": "existing", "state": "published", "order": 10,
            "title": "Existing Project", "category": "RAG",
            "summary": {"en": "Existing summary", "ru": "Прежнее описание"},
            "description": {"en": ["Existing paragraph"], "ru": ["Прежний текст"]},
        }
        self.write("content/projects/existing/project.json", json.dumps(initial))
        return initial

    def output_cards(self, folder):
        path = folder / "assets/js/projects.js"
        return static_array(path.read_text(encoding="utf-8"), "PORTFOLIO_PROJECTS", str(path))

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

    def test_project_lifecycle_and_owned_asset_visibility(self):
        self.manage_projects()
        legacy = self.root / "assets/js/projects.js"
        original_js = legacy.read_bytes()
        with patch("lotargo.project_cli.github.read_repository") as request:
            code, created = self.command("project", "new", "weaver", "--repo", "Lotargo/Weaver", "--category", "RAG")
        self.assertEqual(code, 0, created)
        request.assert_not_called()
        project = created["data"]["project"]
        path = self.root / "content/projects/weaver/project.json"
        before = path.read_bytes()
        code, invalid = self.command("project", "publish", "weaver")
        self.assertEqual(code, 2)
        self.assertEqual(invalid["errors"][0]["code"], "INVALID_PROJECT")
        self.assertEqual(path.read_bytes(), before)

        cover = "обложка проекта.svg"
        self.write(cover, '<svg xmlns="http://www.w3.org/2000/svg"></svg>')
        code, asset = self.command("asset", "add", "project:weaver", str(self.root / cover))
        self.assertEqual(code, 0, asset)
        self.assertEqual(asset["data"]["asset"], f"assets/{cover}")
        project.update({
            "title": "Weaver",
            "summary": {"en": "Workbook index", "ru": "Индекс рабочих книг"},
            "description": {"en": ["Workbook nodes"], "ru": "Связи книги"},
            "image": asset["data"]["asset"],
        })
        self.write("edit.json", json.dumps(project))
        code, edited = self.command("project", "edit", "weaver", "--from", str(self.root / "edit.json"))
        self.assertEqual(code, 0, edited)
        self.assertEqual(edited["data"]["project"]["slug"], "weaver")

        code, build = self.command("build")
        self.assertEqual(code, 0, build)
        output = self.root / ".pages-source"
        public_cover = f"assets/projects/weaver/{cover}"
        self.assertFalse((output / public_cover).exists())
        self.assertEqual([item["title"] for item in self.output_cards(output)], ["Existing Project"])
        preview = self.root / ".lotargo/test-preview"
        report = prepare_tree(read_workspace(self.root), preview, None, preview=True, include_drafts=True)
        self.assertIn(public_cover, report["files"])
        card = self.output_cards(preview)[1]
        self.assertEqual(card["summary"], project["summary"])
        self.assertEqual(card["description"], project["description"])
        self.assertNotIn("state", card)
        self.assertNotIn("github", card)

        code, published = self.command("project", "publish", "weaver")
        self.assertEqual(code, 0, published)
        self.assertTrue(published["data"]["applied"])
        code, repeated = self.command("project", "publish", "weaver")
        self.assertEqual(code, 0, repeated)
        self.assertEqual(repeated["data"]["paths"], [])
        self.assertEqual(self.command("build")[0], 0)
        self.assertTrue((output / public_cover).is_file())
        self.assertEqual(self.output_cards(output)[1], card)

        self.assertEqual(self.command("project", "unpublish", "weaver")[0], 0)
        self.assertEqual(self.command("build")[0], 0)
        self.assertFalse((output / public_cover).exists())
        self.assertEqual(self.command("project", "archive", "weaver")[0], 0)
        self.assertEqual(len(self.command("project", "list")[1]["data"]["projects"]), 1)
        self.assertEqual(len(self.command("project", "list", "--all")[1]["data"]["projects"]), 2)
        self.assertEqual(legacy.read_bytes(), original_js)

        owned = self.root / "content/projects/weaver/assets"
        (owned / cover).unlink()
        self.write("content/projects/weaver/assets/unused.svg", "<svg></svg>")
        code, assets = self.command("asset", "check")
        self.assertEqual(code, 0, assets)
        self.assertEqual(assets["data"]["missing"], [f"content/projects/weaver/assets/{cover}"])
        self.assertEqual(assets["data"]["unused"], ["content/projects/weaver/assets/unused.svg"])

    def test_move_rolls_back_after_a_partial_write(self):
        initial = self.manage_projects()
        self.write("content/projects/second/project.json", json.dumps({
            **initial, "slug": "second", "title": "Second Project", "order": 20,
        }))
        files = sorted((self.root / "content/projects").glob("*/project.json"))
        before = {path: path.read_bytes() for path in files}
        failed_once = False

        def fail_second(path, data):
            nonlocal failed_once
            if path == files[0] and not failed_once:
                failed_once = True
                raise OSError("fixture: second project write failed")
            return replace_file(path, data)

        with patch("lotargo.project_writes.replace_file", side_effect=fail_second):
            code, error = self.command("project", "move", "second", "--before", "existing")
        self.assertEqual(code, 2, error)
        self.assertEqual({path: path.read_bytes() for path in files}, before)
        self.assertTrue((self.root / ".lotargo/projects-recovery.json").is_file())
        self.assertEqual(self.command("project", "move", "second", "--before", "existing")[0], 0)
        projects = self.command("project", "list")[1]["data"]["projects"]
        self.assertEqual([item["slug"] for item in projects], ["second", "existing"])

    def test_github_sync_preserves_editorial_fields(self):
        self.manage_projects()
        with patch("lotargo.project_cli.github.read_repository", return_value={
            "repository": "Lotargo/Example", "id": 42, "archived": False, "description": "Original",
        }):
            code, imported = self.command("project", "import", "github:Lotargo/Example")
        self.assertEqual(code, 0, imported)
        path = self.root / "content/projects/example/project.json"
        before = path.read_bytes()
        metadata = {"repository": "Lotargo/Renamed", "id": 42, "archived": True, "description": "Updated"}
        with patch("lotargo.project_cli.github.read_repository", return_value=metadata):
            code, plan = self.command("project", "sync", "example")
            self.assertEqual(code, 0, plan)
            self.assertEqual(path.read_bytes(), before)
            code, applied = self.command("project", "sync", "example", "--apply")
        self.assertEqual(code, 0, applied)
        self.assertEqual({warning["code"] for warning in applied["warnings"]}, {
            "REPOSITORY_RENAMED", "REPOSITORY_ARCHIVED",
        })
        updated = json.loads(path.read_bytes())
        self.assertEqual(updated["github"], metadata)
        self.assertEqual(
            {key: value for key, value in updated.items() if key != "github"},
            {key: value for key, value in json.loads(before).items() if key != "github"},
        )


if __name__ == "__main__":
    unittest.main()
