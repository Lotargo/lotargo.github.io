
"""Import and export Article Bundle v1 for directory themes."""

from __future__ import annotations

import shutil
import tempfile
from pathlib import Path

from .article_cli import article_slug, articles, install_article, next_order
from .article_render import RenderError, render_document
from .articles import ARTICLES
from .build import inspect_site, source_files
from .bundles import (
    BundleError, archive_directory, bundle_preview_image, copy_declared_files, load_manifest, open_bundle,
)
from .catalog import ARTICLE_SCHEMA, invalid, read_text
from .files import ordinary_path, state_directory
from .project_writes import project_snapshot, replace_file
from .projects import json_bytes
from .telegram_editions import TelegramPreviewError
from .theme import theme_root
from .workspace import OperationError, Workspace


def run_site_bundle(workspace: Workspace, args) -> dict:
    root = workspace.root
    state = state_directory(root)
    schema = root / ARTICLE_SCHEMA
    ordinary_path(schema, root)
    with project_snapshot(root), tempfile.TemporaryDirectory(prefix="site-bundle-", dir=state) as directory:
        work = Path(directory).resolve()
        target = work / "article"
        try:
            if args.action == "import":
                bundle = work / "bundle"
                with open_bundle(args.source.expanduser().resolve()) as source:
                    shutil.copytree(source, bundle, symlinks=True)
                manifest = load_manifest(bundle, schema, require_installed_html=False)
                raw = manifest.raw
                html_mode = "render" not in raw and manifest.html_path.is_file()
                if html_mode:
                    rendered = manifest.html_path.read_text(encoding="utf-8")
                    if not rendered.lstrip().lower().startswith("<!doctype html>"):
                        raise invalid("article.json", "Installed article HTML must include its document type.")
                else:
                    base = theme_root(workspace)
                    template = read_text(root, f"{base}/templates/article.html")
                    texts = {lang: manifest.source_paths[lang].read_text(encoding="utf-8") for lang in workspace.languages}
                    rendered = render_document(raw, texts, template)
                copy_declared_files(manifest, target, include_html=html_mode)
                records = articles(workspace)
                previous = records.get(manifest.slug, ("", {}))[1]
                entry = {
                    "schema_version": 1, "state": "draft", "order": previous.get("order", next_order(records)),
                    "projects": previous.get("projects", []),
                }
                if html_mode:
                    entry["html_mode"] = "installed"
                if cover := bundle_preview_image(manifest, rendered):
                    entry["image"] = cover
                (target / "entry.json").write_bytes(json_bytes(entry))
                return {"entry": entry, **install_article(
                    workspace, manifest.slug, target, update=args.update, dry_run=args.dry_run,
                )}

            slug = article_slug(args.slug)
            bundle = root / ARTICLES / slug
            ordinary_path(bundle, root)
            manifest = load_manifest(bundle, schema, require_installed_html=False)
            plan = inspect_site(workspace, source_files(root), f"article:{slug}", check_hidden=True)
            page = f"blog/posts/{slug}.html"
            rendered = plan.generated[page] if page in plan.generated else (root / plan.copies[page]).read_bytes()
            copy_declared_files(manifest, target, include_html=False)
            raw = dict(manifest.raw)
            if page in plan.generated:
                raw.setdefault("render", {"engine": "markdown"})
            elif "render" in raw:
                raw.pop("render")
            if raw != manifest.raw:
                (target / "article.json").write_bytes(json_bytes(raw))
            html = target / manifest.html_path.relative_to(bundle)
            html.parent.mkdir(parents=True, exist_ok=True)
            html.write_bytes(rendered)
            transport = archive_directory(target, "zip")
        except (BundleError, RenderError, TelegramPreviewError, UnicodeError) as exc:
            raise OperationError("ARTICLE_BUNDLE_FAILED", str(exc)) from exc

    output = args.output.expanduser().resolve()
    replace_file(output, transport)
    return {"slug": slug, "output": str(output), "size_bytes": len(transport)}
