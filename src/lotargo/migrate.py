
from __future__ import annotations

import hashlib
import json
import re
import tempfile
from dataclasses import dataclass, field, replace
from pathlib import Path

from .adapters.git import materialize_tree, read_status, require_git_root
from .article_render import RenderError, render_document
from .articles import (
    ARTICLES, ARTICLE_TEMPLATE, LEGACY, NOTIFICATIONS, PUBLICATIONS, SHARED_ASSETS,
    plan_blog, read_json,
)
from .build import check_path_spellings
from .catalog import ARTICLE_SCHEMA, POSTS, TELEGRAM_STATE, invalid, read_text, static_array
from .files import ordinary_path, relative_path, state_directory, unique_fields
from .manifest import check_article_manifest, schema_validator
from .project_writes import project_snapshot, replace_file
from .projects import json_bytes
from .workspace import OperationError, PROFILE_NAME, SLUG_PATTERN, Workspace


PLAN_FILE = "migration-plan.json"
INSTALL_ROOTS = (ARTICLES, LEGACY, SHARED_ASSETS, PUBLICATIONS, NOTIFICATIONS)


def old_input(name: str) -> bool:
    return name in {POSTS, ARTICLE_SCHEMA, ARTICLE_TEMPLATE, PROFILE_NAME} or name.startswith(
        ("blog/posts/", "blog/content/", "blog/assets/")
    )


def source_revision(root: Path) -> tuple[str, str]:
    revision = read_status(root)
    if revision["conflicts"] or revision["head"] is None:
        raise OperationError("MIGRATION_GIT_STATE", "Migration requires a commit and an index without conflicts.", exit_code=3)
    for entry in revision["entries"]:
        for name in (entry["path"], entry["original_path"]):
            if name is not None and old_input(name):
                raise OperationError("MIGRATION_SOURCE_CHANGED", "Commit the changed migration input and make a new plan.",
                                     exit_code=3, path=name)
    return revision["head"], revision["branch"]


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


@dataclass
class Migration:
    snapshot: Workspace
    mapping: dict[str, dict] = field(default_factory=dict)
    pages: list[dict] = field(default_factory=list)

    def transfer(self, source: str, dest: str, data: bytes | None = None) -> None:
        root = self.snapshot.root
        relative_path(dest, dest)
        if dest in self.mapping:
            raise invalid(dest, "Two legacy inputs map to the same destination.")
        if not (root / source).is_file():
            raise invalid(source, "Missing source in the migration revision.")
        original = (root / source).read_bytes()
        payload = original if data is None else data
        target = root / dest
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(payload)
        self.mapping[dest] = {"from": source, "to": dest, "source_sha256": sha256(original), "sha256": sha256(payload)}


def comparable_shell(html: str) -> str:
    # The current template localizes these controls in markup. The article body stays intact.
    html = re.sub(r'(<a class="post-back" href="\.\./")[^>]*>.*?</a>', r"\1></a>", html, flags=re.S)
    html = re.sub(r'(<nav class="post-pagination"[^>]*>).*?</nav>', r"\1</nav>", html, flags=re.S)
    return re.sub(r'(\.\./\.\./assets/js/(?:main|blog-post)\.js)\?v=[\w.-]+(?=")', r"\1", html)


def migrate_bundle(migration: Migration, slug: str, entry: dict, old_page: str, cover) -> tuple[str, str | None]:
    workspace = migration.snapshot
    manifest = f"blog/content/{slug}.article.json"
    raw = read_json(workspace, manifest)
    try:
        check_article_manifest(raw, schema_validator(workspace.root / ARTICLE_SCHEMA))
    except (OSError, ValueError) as exc:
        raise invalid(manifest, str(exc)) from exc
    if slug != raw["slug"]:
        raise invalid(manifest, "Manifest slug does not match the installed article.")
    prefix = f"{ARTICLES}/{slug}"
    migration.transfer(manifest, f"{prefix}/article.json")
    for language, value in raw["sources"].items():
        relative = relative_path(value, manifest)
        migration.transfer(f"blog/content/{slug}.{language}.md", f"{prefix}/{relative}")
    if cover is not None:
        entry["image"] = cover
    installed = read_text(workspace.root, old_page)
    comparison = "installed"
    output = {"url": "/" + old_page, "installed_sha256": sha256((workspace.root / old_page).read_bytes())}
    if "render" in raw:
        try:
            texts = {
                lang: read_text(workspace.root, f"{prefix}/{raw['sources'][lang]}") for lang in ("en", "ru")
            }
            rendered = render_document(raw, texts, read_text(workspace.root, ARTICLE_TEMPLATE))
        except RenderError as exc:
            raise invalid(manifest, str(exc)) from exc
        output["rendered_sha256"] = sha256(rendered.encode("utf-8"))
        if installed == rendered:
            comparison = "identical"
        elif comparable_shell(installed) == comparable_shell(rendered):
            comparison = "template-controls"
        else:
            comparison = "compatibility"
    if comparison in ("installed", "compatibility"):
        entry["html_mode"] = "installed"
        migration.transfer(old_page, f"{prefix}/{relative_path(raw.get('html', 'article.html'), manifest)}")
    output["comparison"] = comparison
    migration.pages.append(output)
    migration.transfer(POSTS, f"{prefix}/entry.json", json_bytes(entry))
    return prefix, raw.get("assets", "assets")


def prepare_migration(workspace: Workspace, snapshot: Path, commit: str, branch: str) -> dict:
    materialize_tree(workspace.root, snapshot, commit, old_input)
    migration = Migration(replace(workspace, root=snapshot))
    source = read_text(snapshot, POSTS)
    posts = static_array(source, "BLOG_POSTS", POSTS)
    notices = static_array(source, "BLOG_SITE_NOTIFICATIONS", POSTS)
    migration.transfer(POSTS, NOTIFICATIONS, json_bytes(notices))
    if (snapshot / TELEGRAM_STATE).is_file():
        migration.transfer(TELEGRAM_STATE, PUBLICATIONS)
    owners = {}
    legacy = []
    for order, post in enumerate(posts, 1):
        slug = post.get("slug")
        if not isinstance(slug, str) or not re.fullmatch(SLUG_PATTERN, slug) or slug in owners:
            raise invalid(POSTS, f"Invalid or duplicate installed slug {slug!r}.")
        page = f"blog/posts/{slug}.html"
        entry = {"schema_version": 1, "state": "published", "order": order * 10, "projects": []}
        if (snapshot / f"blog/content/{slug}.article.json").is_file():
            owners[slug] = migrate_bundle(migration, slug, entry, page, post.get("image"))
        else:
            prefix = f"{LEGACY}/{slug}"
            for lang in workspace.languages:
                migration.transfer(f"blog/content/{slug}.{lang}.md", f"{prefix}/content/{lang}.md")
            migration.transfer(page, f"{prefix}/article.html")
            migration.transfer(POSTS, f"{prefix}/post.json", json_bytes({**entry, "post": post}))
            owners[slug] = (prefix, "assets")
            legacy.append(slug)
            migration.pages.append({
                "url": "/" + page, "comparison": "legacy", "installed_sha256": migration.mapping[f"{prefix}/article.html"]["sha256"],
            })
    assets_dir = snapshot / "blog/assets"
    for asset in sorted(path for path in assets_dir.rglob("*") if path.is_file()):
        relative = asset.relative_to(assets_dir).as_posix()
        owner, slash, tail = relative.partition("/")
        prefix, assets = owners.get(owner, (None, None))
        dest = f"{prefix}/{assets}/{tail}" if assets and slash else f"{SHARED_ASSETS}/{relative}"
        migration.transfer(asset.relative_to(snapshot).as_posix(), dest)

    inputs = set(migration.mapping)
    check_path_spellings(inputs)
    blog = plan_blog(migration.snapshot, inputs | {ARTICLE_TEMPLATE}, set())
    actual = {post["slug"]: post for post in blog.posts}
    lost_fields = []
    for installed in posts:
        slug = installed["slug"]
        generated = actual[slug]
        fields = sorted(
            key for key in installed.keys() | generated.keys()
            if key not in installed or key not in generated or installed[key] != generated[key]
        )
        if fields:
            lost_fields.append({"slug": slug, "fields": fields})
    conflicts = []
    if [post["slug"] for post in blog.posts] != [post["slug"] for post in posts]:
        conflicts.append({"path": POSTS, "message": "Article order differs from the installed registry."})
    used = {record["from"] for record in migration.mapping.values()}
    for path in sorted((snapshot / "blog/content").glob("*")):
        name = path.relative_to(snapshot).as_posix()
        if path.is_file() and name not in used:
            conflicts.append({"path": name, "message": "Installed article content has no migration destination."})
    if lost_fields:
        conflicts.append({"path": POSTS, "message": "Generated article records differ from the installed registry."})
    return {
        "format_version": 1, "source_commit": commit, "branch": branch,
        "articles": len(posts) - len(legacy), "legacy": legacy, "site_notifications": len(notices),
        "telegram_publications": len(read_json(migration.snapshot, PUBLICATIONS)["posts"]) if PUBLICATIONS in inputs else 0,
        "pages": migration.pages, "files": [migration.mapping[name] for name in sorted(inputs)],
        "conflicts": conflicts, "lost_fields": lost_fields,
    }


def destination_status(root: Path, snapshot: Path) -> tuple[list[str], list[dict]]:
    pending, conflicts = [], []
    for name in INSTALL_ROOTS:
        source, target = snapshot / name, root / name
        ordinary_path(target, root)
        if not target.exists():
            if source.exists():
                pending.append(name)
            continue
        if source.is_file() and target.is_file() and target.read_bytes() == source.read_bytes():
            continue
        if source.is_dir() and target.is_dir():
            expected = {path.relative_to(source).as_posix(): path for path in source.rglob("*") if path.is_file()}
            actual = {}
            for path in target.rglob("*"):
                ordinary_path(path, root)
                if path.is_file():
                    actual[path.relative_to(target).as_posix()] = path
            if actual.keys() == expected.keys() and all(
                actual[key].read_bytes() == expected[key].read_bytes() for key in expected
            ):
                continue
        conflicts.append({"path": name, "message": "The migration would overwrite existing content."})
    return pending, conflicts


def migrate(workspace: Workspace, plan_path: Path | None, *, dry_run: bool = False) -> dict:
    root = workspace.root
    if require_git_root(root) != root:
        raise OperationError("GIT_ROOT_MISMATCH", "The site profile must be at the Git worktree root.")
    applying = plan_path is not None
    with project_snapshot(root), tempfile.TemporaryDirectory(prefix="migrate-", dir=state_directory(root)) as directory:
        commit, branch = source_revision(root)
        snapshot = Path(directory)
        if applying:
            if branch == workspace.publish_branch:
                raise OperationError("MIGRATION_BRANCH", "Apply the migration in a branch separate from publication.", exit_code=3)
            try:
                expected = json.loads(plan_path.read_bytes(), object_pairs_hook=unique_fields)
            except (OSError, ValueError) as exc:
                raise invalid(str(plan_path), f"Cannot read the migration plan: {exc}") from exc
            if not isinstance(expected, dict) or (expected.get("source_commit"), expected.get("branch")) != (commit, branch):
                raise OperationError("MIGRATION_STALE", "The Git revision changed. Create a new migration plan.", exit_code=3)
        report = prepare_migration(workspace, snapshot, commit, branch)
        pending, conflicts = destination_status(root, snapshot)
        report["conflicts"].extend(conflicts)
        if not applying:
            plan_path = state_directory(root) / PLAN_FILE
            ordinary_path(plan_path, root)
            replace_file(plan_path, json_bytes(report))
            return {**report, "plan": str(plan_path)}
        if report["conflicts"]:
            first = report["conflicts"][0]
            raise OperationError("MIGRATION_CONFLICT", first["message"], exit_code=3, path=first["path"])
        if report != expected or source_revision(root) != (commit, branch):
            raise OperationError("MIGRATION_STALE", "The migration inputs or output changed. Create a new plan.", exit_code=3)
        installed = []
        if not dry_run:
            try:
                for name in pending:
                    target = root / name
                    ordinary_path(target, root)
                    if target.exists():
                        raise OperationError("MIGRATION_CONFLICT", "The migration destination just appeared.",
                                             exit_code=3, path=name)
                    target.parent.mkdir(parents=True, exist_ok=True)
                    (snapshot / name).rename(target)
                    installed.append(name)
            except BaseException:
                for name in reversed(installed):
                    (root / name).rename(snapshot / name)
                raise
        return {
            "source_commit": commit, "branch": branch, "articles": report["articles"], "legacy": len(report["legacy"]),
            "written_files": [item["to"] for item in report["files"] if any(
                item["to"] == name or item["to"].startswith(name + "/") for name in pending
            )],
            "applied": bool(installed), "dry_run": dry_run,
        }
