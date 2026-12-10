
from __future__ import annotations

import json
import re
import subprocess
import sys
import tempfile
from datetime import date
from pathlib import Path

from .articles import ARTICLES, LEGACY, metadata, read_json
from .build import inspect_site, source_files
from .files import ordinary_path, relative_path, state_directory, unique_fields
from .project_cli import STATES, edit_file
from .project_writes import project_snapshot, replace_file
from .projects import json_bytes
from .theme import theme_root
from .workspace import OperationError, SLUG_PATTERN, Workspace


def add_article_commands(commands) -> None:
    group = commands.add_parser("article", help="manage bilingual article sources")
    actions = group.add_subparsers(dest="action", required=True)
    actions.add_parser("list").add_argument("--all", action="store_true")
    actions.add_parser("show").add_argument("slug")
    new = actions.add_parser("new")
    new.add_argument("slug")
    new.add_argument("--title")
    new.add_argument("--project", action="append", default=[])
    new.add_argument("--dry-run", action="store_true")
    edit = actions.add_parser("edit")
    edit.add_argument("slug")
    edit_scope = edit.add_mutually_exclusive_group(required=True)
    edit_scope.add_argument("--lang", choices=("ru", "en"))
    edit_scope.add_argument("--meta", action="store_true")
    edit.add_argument("--from", type=Path, dest="input_file")
    edit.add_argument("--dry-run", action="store_true")
    for action in STATES:
        command = actions.add_parser(action)
        command.add_argument("slug")
        command.add_argument("--dry-run", action="store_true")
    imported = actions.add_parser("import")
    imported.add_argument("source", type=Path)
    imported.add_argument("--update", action="store_true")
    imported.add_argument("--dry-run", action="store_true")
    pack = actions.add_parser("pack")
    pack.add_argument("slug")
    pack.add_argument("--output", type=Path, required=True)


def article_slug(slug: str) -> str:
    if re.fullmatch(SLUG_PATTERN, slug) is None:
        raise OperationError("INVALID_SLUG", "Use a lowercase kebab-case article slug.", field="slug")
    return slug


def articles(workspace: Workspace) -> dict[str, tuple[str, dict]]:
    records = {}
    for folder, filename in ((ARTICLES, "entry.json"), (LEGACY, "post.json")):
        path = workspace.root / folder
        ordinary_path(path, workspace.root)
        for directory in sorted(path.iterdir()) if path.is_dir() else ():
            if directory.name.startswith("."):
                continue
            ordinary_path(directory, workspace.root)
            slug = article_slug(directory.name)
            if slug in records:
                raise OperationError("DUPLICATE_ARTICLE", f"Duplicate article {slug!r}.")
            name = f"{folder}/{slug}/{filename}"
            ordinary_path(workspace.root / name, workspace.root)
            records[slug] = name, metadata(workspace, name, folder == LEGACY)
    return dict(sorted(records.items(), key=lambda item: (item[1][1]["order"], item[0])))


def next_order(records: dict[str, tuple[str, dict]]) -> int:
    return max((entry["order"] for _, entry in records.values()), default=0) + 10


def install_article(
    workspace: Workspace, slug: str, staged: Path, *, update: bool, dry_run: bool = False,
) -> dict:
    root = workspace.root
    dest = root / ARTICLES / article_slug(slug)
    ordinary_path(dest, root)
    if (root / LEGACY / slug).exists():
        raise OperationError("ARTICLE_EXISTS", "The slug belongs to an archived HTML article.", exit_code=3)
    if dest.exists() and not update:
        raise OperationError("ARTICLE_EXISTS", "Use --update to replace an existing article.", exit_code=3)
    before, after = {}, {}
    for folder, files in ((dest, before), (staged, after)):
        for path in folder.rglob("*"):
            ordinary_path(path, folder)
            if path.is_file():
                files[path.relative_to(folder).as_posix()] = path.read_bytes()
    changed = sorted(name for name in before.keys() | after.keys() if before.get(name) != after.get(name))
    if changed and not dry_run:
        dest.parent.mkdir(parents=True, exist_ok=True)
        backup = staged.with_name("previous")
        if dest.exists():
            dest.rename(backup)
        try:
            staged.rename(dest)
        except BaseException:
            if backup.exists():
                backup.rename(dest)
            raise
    return {"slug": slug, "paths": changed, "applied": bool(changed) and not dry_run}


def bundle_command(workspace: Workspace, args) -> dict:
    if theme_root(workspace) is not None:
        from .site_bundle import run_site_bundle
        return run_site_bundle(workspace, args)
    script = workspace.root / "scripts/article_source.py"
    ordinary_path(script, workspace.root)
    flags = [args.action]
    if args.action == "import":
        flags.append(str(args.source.expanduser().resolve()))
        if args.update:
            flags.append("--update")
        if args.dry_run:
            flags.append("--dry-run")
    else:
        flags.extend([article_slug(args.slug), "--output", str(args.output.expanduser().resolve())])
    completed = subprocess.run(
        [sys.executable, str(script), *flags], cwd=workspace.root,
        capture_output=True, encoding="utf-8", errors="replace", timeout=120,
    )
    if completed.returncode:
        raise OperationError("ARTICLE_BUNDLE_FAILED", completed.stderr.strip() or "Article bundle operation failed.",
                             exit_code=completed.returncode)
    return json.loads(completed.stdout)


def run_article(workspace: Workspace, args) -> dict:
    root, action = workspace.root, args.action
    if action in ("import", "pack"):
        return bundle_command(workspace, args)
    dry_run = getattr(args, "dry_run", False)
    state = state_directory(root)
    with project_snapshot(root):
        records = articles(workspace)
        if action == "list":
            return {"articles": [
                {"slug": slug, **entry} for slug, (_, entry) in records.items()
                if args.all or entry["state"] != "archived"
            ]}
        slug = article_slug(args.slug)
        if action == "new":
            title = args.title or slug
            localized = {lang: title for lang in workspace.languages}
            manifest = {
                "format_version": 1, "slug": slug, "date": date.today().isoformat(),
                "render": {"engine": "markdown"}, "sources": {lang: f"content/{lang}.md" for lang in workspace.languages},
                "post": {
                    "type": {"ru": "Блог", "en": "Blog"}, "title": localized, "shortTitle": localized,
                    "description": {lang: "" for lang in workspace.languages}, "notify": False,
                },
                "distribution": {"telegram": {"ru": {"enabled": False}}},
            }
            projects = list(dict.fromkeys(args.project))
            entry = {"schema_version": 1, "state": "draft", "order": next_order(records),
                     "projects": [article_slug(project) for project in projects]}
            with tempfile.TemporaryDirectory(prefix="new-article-", dir=state) as directory:
                staged = Path(directory).resolve() / "article"
                (staged / "content").mkdir(parents=True)
                for lang, path in manifest["sources"].items():
                    (staged / path).write_text(f"# {localized[lang]}\n", encoding="utf-8", newline="\n")
                (staged / "article.json").write_bytes(json_bytes(manifest))
                (staged / "entry.json").write_bytes(json_bytes(entry))
                return {"entry": entry, **install_article(workspace, slug, staged, update=False, dry_run=dry_run)}
        if slug not in records:
            raise OperationError("UNKNOWN_ENTITY", f"No article matches {slug!r}.")
        name, entry = records[slug]
        folder = (root / name).parent
        legacy = name.startswith(LEGACY + "/")
        if action == "show":
            data = entry["post"] if legacy else read_json(workspace, f"{ARTICLES}/{slug}/article.json")
            return {"slug": slug, "entry": entry, "article": data}
        if action in STATES:
            changed = entry["state"] != STATES[action]
            if changed and action == "publish":
                inspect_site(workspace, source_files(root), f"article:{slug}", check_hidden=True)
            data = {**entry, "state": STATES[action]}
            if changed and not dry_run:
                replace_file(root / name, json_bytes(data))
            return {"slug": slug, "entry": data, "applied": changed and not dry_run}
        manifest_path = folder / "article.json"
        if legacy and args.meta:
            raise OperationError("ARCHIVE_METADATA", "The archived record is stored in post.json.")
        if args.meta:
            target = manifest_path
        elif legacy:
            target = folder / "content" / f"{args.lang}.md"
        else:
            manifest = read_json(workspace, manifest_path.relative_to(root).as_posix())
            target = folder / relative_path(manifest["sources"].get(args.lang), str(manifest_path))
        ordinary_path(target, root)
        before = target.read_bytes()
        updated = args.input_file.read_bytes() if args.input_file else edit_file(workspace, target.name, before)
        updated.decode("utf-8")
        if args.meta:
            try:
                manifest = json.loads(updated, object_pairs_hook=unique_fields)
            except ValueError as exc:
                raise OperationError("INVALID_CONTENT", str(exc), path=str(manifest_path)) from exc
            if not isinstance(manifest, dict) or manifest.get("slug") != slug:
                raise OperationError("INVALID_SLUG", "The article slug must match its directory.")
            sources = manifest.get("sources", {})
            if not isinstance(sources, dict):
                raise OperationError("INVALID_CONTENT", "Article sources must be a language map.")
            for path in (*sources.values(), manifest.get("html", "article.html")):
                relative_path(path, str(manifest_path))
        changed = before != updated
        if changed and not dry_run:
            replace_file(target, updated)
            if entry["state"] == "published":
                try:
                    inspect_site(workspace, source_files(root), f"article:{slug}")
                except BaseException:
                    replace_file(target, before)
                    raise
        return {"slug": slug, "path": target.relative_to(root).as_posix(), "applied": changed and not dry_run}
