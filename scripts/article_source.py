
"""Translate Article Bundle v1 to and from the content catalog."""

from __future__ import annotations

import argparse
import json
import shutil
import sys
import tempfile
from pathlib import Path

from article_bundle import (
    BundleError, BundleManifest, archive_directory, bundle_preview_image, load_manifest, open_bundle, validate_bundle_tree,
)
from publish_article import PublishError, prepare_bundle
from render_article import RenderError
from telegram_preview import TelegramPreviewError, validate_bundle_telegram_editions

from lotargo.article_cli import article_slug, articles, install_article, next_order
from lotargo.articles import ARTICLES, read_json
from lotargo.files import ordinary_path, state_directory
from lotargo.project_writes import project_snapshot, replace_file
from lotargo.projects import json_bytes
from lotargo.workspace import OperationError, Workspace, read_workspace


def copy_bundle(manifest: BundleManifest, target: Path, *, include_html: bool) -> None:
    bundle = manifest.root
    files = {bundle / "article.json", *manifest.source_paths.values()}
    if include_html:
        files.add(manifest.html_path)
    if manifest.assets_path:
        files.update(path for path in manifest.assets_path.rglob("*") if path.is_file())
    if (bundle / "distribution.json").is_file():
        files.add(bundle / "distribution.json")
        files.update(item.source_path for item in validate_bundle_telegram_editions(bundle))
    for file in sorted(files):
        path = target / file.relative_to(bundle)
        path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(file, path)


def import_bundle(
    workspace: Workspace, source: Path, *, update: bool, published: bool = False, dry_run: bool = False,
    expected_slug: str | None = None, force: bool = False,
) -> dict:
    root = workspace.root
    state = state_directory(root)
    with project_snapshot(root), tempfile.TemporaryDirectory(prefix="article-import-", dir=state) as directory:
        work = Path(directory).resolve()
        bundle = work / "bundle"
        with open_bundle(source.resolve()) as unpacked:
            shutil.copytree(unpacked, bundle, symlinks=True)
        validate_bundle_tree(bundle)
        prepare_bundle(bundle, force=force, verbose=False, template_path=root / "templates/article.html")
        manifest = load_manifest(bundle)
        if expected_slug is not None and manifest.slug != expected_slug:
            raise PublishError("The staging directory and article bundle slug differ.")
        records = articles(workspace)
        existing = records.get(manifest.slug)
        previous = existing[1] if existing else {}
        entry = {
            "schema_version": 1, "state": "published" if published else "draft",
            "order": previous.get("order", next_order(records)), "projects": previous.get("projects", []),
        }
        if image := bundle_preview_image(manifest):
            entry["image"] = image
        installed_html = "render" not in manifest.raw
        if installed_html:
            entry["html_mode"] = "installed"
        target = work / "article"
        copy_bundle(manifest, target, include_html=installed_html)
        (target / "entry.json").write_bytes(json_bytes(entry))
        return {"entry": entry, **install_article(
            workspace, manifest.slug, target, update=update, dry_run=dry_run,
        )}


def pack_bundle(workspace: Workspace, slug: str, output: Path) -> dict:
    root = workspace.root
    source = root / ARTICLES / slug
    ordinary_path(source, root)
    entry = read_json(workspace, f"{ARTICLES}/{slug}/entry.json")
    with tempfile.TemporaryDirectory(prefix="article-export-") as directory:
        target = Path(directory).resolve() / "source"
        shutil.copytree(source, target, symlinks=True, ignore=shutil.ignore_patterns("entry.json"))
        if entry.get("html_mode") == "installed":
            manifest = read_json(workspace, f"{ARTICLES}/{slug}/article.json")
            manifest.pop("render", None)
            (target / "article.json").write_bytes(json_bytes(manifest))
        validate_bundle_tree(target)
        prepare_bundle(target, verbose=False, template_path=root / "templates/article.html")
        package = load_manifest(target)
        staging = target.with_name("bundle")
        copy_bundle(package, staging, include_html=True)
        transport = archive_directory(staging, "zip")
    replace_file(output, transport)
    return {"slug": slug, "output": str(output), "size_bytes": len(transport)}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    importer = commands.add_parser("import")
    importer.add_argument("source", type=Path)
    importer.add_argument("--update", action="store_true")
    importer.add_argument("--dry-run", action="store_true")
    packer = commands.add_parser("pack")
    packer.add_argument("slug")
    packer.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    workspace = read_workspace(Path.cwd())
    try:
        if args.action == "import":
            result = import_bundle(workspace, args.source, update=args.update, dry_run=args.dry_run)
        else:
            result = pack_bundle(workspace, article_slug(args.slug), args.output)
    except OperationError as exc:
        print(exc.diagnostic["message"], file=sys.stderr)
        return exc.exit_code
    except (OSError, BundleError, PublishError, RenderError, TelegramPreviewError, ValueError) as exc:
        print(str(exc), file=sys.stderr)
        return 2
    print(json.dumps(result, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
