from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import tempfile
import unicodedata
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path, PurePosixPath

from . import __version__
from .adapters.git import git_root, read_status
from .articles import (
    ARTICLES, BLOG_CONFIG, BLOG_DIRECTORIES, LEGACY, NOTIFICATIONS, blog_input, managed_blog, plan_blog,
)
from .catalog import ARTICLE_SCHEMA, POSTS, TELEGRAM_STATE, read_catalog, read_text, static_array, validate_site
from .files import (
    PUBLIC_ASSET_TYPES, check_public_data, ordinary_path, public_bytes, state_directory,
)
from .project_writes import project_snapshot
from .projects import (
    ASSET_DIRECTORY, CATEGORIES_FILE, PROJECT_ASSET, PROJECT_DIRECTORY, PROJECT_REGISTRY,
    PROJECT_SCHEMA, project_input, read_projects, render_registry, slug_from_title,
)
from .theme import HOME, NAVIGATION, Theme, theme_input, theme_root
from .workspace import OperationError, PROFILE_NAME, SLUG_PATTERN, Workspace, read_workspace


ROOT_PAGES = {
    "index.html", "blog/index.html", "404.html", "CNAME", "robots.txt", "sitemap.xml", ".nojekyll",
}
INPUT_DIRECTORIES = (*BLOG_DIRECTORIES, "assets", "blog/assets", "blog/content", "blog/posts", PROJECT_DIRECTORY)
SITE_CONFIGURATION = {*BLOG_CONFIG, PROFILE_NAME, ARTICLE_SCHEMA, PROJECT_SCHEMA, CATEGORIES_FILE, HOME, NAVIGATION}
ARCHIVED_PAGE = re.compile(rf"blog/posts/({SLUG_PATTERN})\.html")
INSTALLED_SOURCE = re.compile(rf"blog/content/({SLUG_PATTERN})\.([a-z]{{2}}(?:-[A-Z]{{2}})?|article)\.(md|json)")
FIREBASE_CONFIG = "assets/js/firebase-config.js"
OUTPUT = ".pages-source"


@dataclass(frozen=True)
class SitePlan:
    copies: dict[str, str]
    generated: dict[str, bytes]
    page: str
    report: dict


def source_input(name: str) -> bool:
    parts = PurePosixPath(name).parts
    if name in ROOT_PAGES or name in SITE_CONFIGURATION or name == TELEGRAM_STATE:
        return True
    if any(part.startswith(".") or part == "node_modules" for part in parts):
        return False
    if ARCHIVED_PAGE.fullmatch(name) or INSTALLED_SOURCE.fullmatch(name) or project_input(name) or blog_input(name) or theme_input(name):
        return True
    return name.startswith(("assets/", "blog/assets/")) and PurePosixPath(name).suffix.lower() in PUBLIC_ASSET_TYPES


def source_files(root: Path) -> set[str]:
    result = set()
    for name in sorted(ROOT_PAGES | SITE_CONFIGURATION):
        path = root / name
        if path.exists() or path.is_symlink():
            ordinary_path(path, root)
            if path.is_file():
                result.add(name)
    uses_content = NOTIFICATIONS in result or (root / ARTICLES).is_dir() or (root / LEGACY).is_dir()
    workspace = read_workspace(root)
    theme = theme_root(workspace)
    directories = (*INPUT_DIRECTORIES, theme) if theme is not None else INPUT_DIRECTORIES
    for name in directories:
        if uses_content and name.startswith("blog/"):
            continue
        start = root / name
        ordinary_path(start, root)
        if not start.is_dir():
            continue
        for directory, children, files in os.walk(start, followlinks=False):
            folder = Path(directory)
            children[:] = [name for name in children if not name.startswith(".") and name != "node_modules"]
            for child in children:
                ordinary_path(folder / child, root)
            for file in files:
                path = folder / file
                relative = path.relative_to(root).as_posix()
                if source_input(relative) and (not uses_content or relative != POSTS):
                    ordinary_path(path, root)
                    if not path.is_file():
                        raise OperationError("UNSAFE_PATH", "Expected a regular source file.", path=relative)
                    result.add(relative)
    check_path_spellings(result)
    return result


def check_path_spellings(names) -> None:
    folded = {}
    for name in sorted(names):
        path = PurePosixPath(name)
        for component in (path, *path.parents):
            spelling = component.as_posix()
            key = unicodedata.normalize("NFC", spelling).casefold()
            if folded.setdefault(key, spelling) != spelling:
                raise OperationError("PATH_CONFLICT", "Public source paths differ only in case.", path=name)


def inspect_site(
    workspace: Workspace, inputs: set[str], selector: str | None = None,
    *, include_drafts: bool = False, check_hidden: bool = False,
) -> SitePlan:
    uses_content = managed_blog(inputs)
    base = theme_root(workspace)
    if base is not None and not uses_content:
        raise OperationError("INVALID_CONTENT", "A directory theme needs a managed blog and site notifications.", path=NOTIFICATIONS)
    theme = Theme(workspace, base) if base is not None else None
    managed = read_projects(workspace, require_assets=not uses_content)
    visible = managed.visible(include_drafts) if managed is not None else None
    if managed is not None and selector and selector.startswith("project:"):
        project = managed.get(selector.split(":", 1)[1])
        if check_hidden:
            visible[project.slug] = project
        elif project.slug not in visible:
            raise OperationError("PROJECT_HIDDEN", "The project is outside this preview. Drafts are available with --drafts.")
    cards = {slug: project.card() for slug, project in visible.items()} if visible is not None else None
    copies = {name: name for name in inputs if name in ROOT_PAGES or name.startswith("assets/")}
    generated = {}
    available_assets = {}
    if theme:
        if cards is None:
            raise OperationError("PROJECT_CATALOG_REQUIRED", "A directory theme needs a category catalog.", path=CATEGORIES_FILE)
        for output, source in theme.public_assets(inputs).items():
            if output in copies:
                raise OperationError("PATH_CONFLICT", "The site and theme declare the same public asset.", path=output)
            copies[output] = source
    if uses_content:
        revealed = selector.partition(":")[2] if check_hidden and selector and selector.startswith("article:") else None
        if cards is None:
            registry = read_text(workspace.root, PROJECT_REGISTRY)
            records = static_array(registry, "PORTFOLIO_PROJECTS", PROJECT_REGISTRY)
            cards_for_links = {slug_from_title(project["title"]) for project in records}
        else:
            cards_for_links = set(cards)
        blog = plan_blog(
            workspace, inputs, cards_for_links, include_drafts=include_drafts, revealed=revealed,
            article_template=theme.templates["article.html"] if theme else None,
        )
        catalog = read_catalog(workspace.root, cards, (blog.posts, blog.notifications))
        copies.pop(POSTS, None)
        copies.update(blog.copies)
        generated.update(blog.generated)
        available_assets = blog.available_assets
    else:
        catalog = read_catalog(workspace.root, cards)
        for name in inputs:
            if name.startswith("blog/assets/"):
                copies[name] = name
            if (match := ARCHIVED_PAGE.fullmatch(name)) and match[1] in catalog.articles:
                copies[name] = name
            if (match := INSTALLED_SOURCE.fullmatch(name)) and (
                match[1] in catalog.articles and match[2] in workspace.languages and match[3] == "md"
            ):
                copies[name] = name
        if workspace.telegram_enabled and TELEGRAM_STATE in inputs:
            copies[TELEGRAM_STATE] = TELEGRAM_STATE
    if managed is not None:
        copies.pop(PROJECT_REGISTRY, None)
        generated[PROJECT_REGISTRY] = render_registry(visible, managed.categories)
        for name in inputs:
            if (match := PROJECT_ASSET.fullmatch(name)) and match[1] in visible:
                output = f"{ASSET_DIRECTORY}/{match[1]}/{match[2]}"
                if output in copies:
                    raise OperationError("PATH_CONFLICT", "Two inputs target the same public path.", path=output)
                copies[output] = name
    if theme:
        pages = theme.pages(catalog, cards, managed.categories, generated)
        for name in pages:
            copies.pop(name, None)
        generated.update(pages)
    public = set(copies) | generated.keys()
    report = validate_site(
        workspace, catalog, public, selector, copies=copies, generated=generated, managed_blog=uses_content,
        available_assets=available_assets,
    )
    check_path_spellings(public)
    page = catalog.page_for(selector)
    if theme and selector and selector.startswith("project:"):
        page = "#project-" + selector.split(":", 1)[1]
    return SitePlan(copies, generated, page, report)


def validate(workspace: Workspace, selector: str | None = None) -> dict:
    with inputs_lock(workspace.root):
        plan = inspect_site(workspace, source_files(workspace.root), selector, check_hidden=True)
        for name in sorted(plan.copies.values()):
            public_bytes(workspace.root, name)
        for name, data in plan.generated.items():
            check_public_data(name, data)
        return plan.report


@contextmanager
def inputs_lock(root: Path):
    if not (root / CATEGORIES_FILE).exists():
        yield
        return
    with project_snapshot(root):
        yield


def prepare_tree(
    workspace: Workspace, target: Path, selector: str | None, *, preview: bool, include_drafts: bool = False,
) -> dict:
    with inputs_lock(workspace.root):
        return assemble_tree(workspace, target, selector, preview=preview, include_drafts=include_drafts)


def assemble_tree(
    workspace: Workspace, target: Path, selector: str | None, *, preview: bool, include_drafts: bool,
) -> dict:
    root = workspace.root
    inputs = source_files(root)
    source_hashes = {}
    for name in sorted(inputs):
        path = target / name
        path.parent.mkdir(parents=True, exist_ok=True)
        data = (root / name).read_bytes()
        source_hashes[name] = hashlib.sha256(data).hexdigest()
        path.write_bytes(data)
    captured = read_workspace(target)
    plan = inspect_site(captured, inputs, selector, include_drafts=include_drafts)
    for name in sorted(inputs - set(plan.copies.values())):
        (target / name).unlink()
    for output, name in sorted(plan.copies.items()):
        if output != name:
            destination = target / output
            destination.parent.mkdir(parents=True, exist_ok=True)
            (target / name).rename(destination)
    for name, data in plan.generated.items():
        path = target / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    for folder in sorted((path for path in target.rglob("*") if path.is_dir()), reverse=True):
        if not any(folder.iterdir()):
            folder.rmdir()
    if preview or not captured.engagement:
        config = target / FIREBASE_CONFIG
        if config.is_file():
            config.write_text("window.LOTARGO_FIREBASE = Object.freeze({enabled: false});\n", encoding="utf-8")
    hashes = {
        name: hashlib.sha256(public_bytes(target, name)).hexdigest()
        for name in sorted(set(plan.copies) | plan.generated.keys())
    }
    if inputs != source_files(root) or any(
        hashlib.sha256((root / name).read_bytes()).hexdigest() != digest
        for name, digest in source_hashes.items()
    ):
        raise OperationError("SOURCE_CHANGED", "Site inputs changed during assembly. Retry the build.", exit_code=3)
    return {
        **plan.report, "page": plan.page, "theme": captured.theme, "schema_version": captured.schema_version,
        "engine_version": __version__, "site": captured.site_id,
        "content_sha256": hashlib.sha256(json.dumps(hashes, separators=(",", ":")).encode("utf-8")).hexdigest(),
        "files": hashes,
    }


@contextmanager
def build_lock(state: Path):
    lock = state / "build.lock"
    try:
        lock.mkdir()
    except FileExistsError as exc:
        raise OperationError("BUILD_BUSY", "A local build owns the output directory.", exit_code=3) from exc
    try:
        yield
    finally:
        lock.rmdir()


def install_tree(root: Path, state: Path, staged: Path) -> Path:
    output = root / OUTPUT
    backup = state / "previous-pages-source"
    for directory in (output, backup):
        ordinary_path(directory, root)
        if directory.exists() and not directory.is_dir():
            raise OperationError("UNSAFE_OUTPUT", "Expected an output directory.", path=str(directory))
    if backup.exists():
        if output.exists():
            shutil.rmtree(backup)
        else:
            backup.rename(output)
    if output.exists():
        output.rename(backup)
    try:
        staged.rename(output)
    except BaseException:
        if backup.exists() and not output.exists():
            backup.rename(output)
        raise
    if backup.exists():
        shutil.rmtree(backup)
    return output


def current_revision(root: Path) -> dict:
    if shutil.which("git") is None or git_root(root) is None:
        return {"head": None, "branch": None, "entries": [], "conflicts": []}
    return read_status(root)


def build(workspace: Workspace) -> dict:
    state = state_directory(workspace.root)
    with build_lock(state), tempfile.TemporaryDirectory(prefix="build-", dir=state) as directory:
        revision = current_revision(workspace.root)
        if revision["conflicts"]:
            raise OperationError("GIT_CONFLICT", "Resolve Git conflicts before building.", exit_code=3)
        target = Path(directory) / "public"
        report = prepare_tree(workspace, target, None, preview=False)
        latest = current_revision(workspace.root)
        if (latest["branch"], latest["head"]) != (revision["branch"], revision["head"]) or latest["conflicts"]:
            raise OperationError("SOURCE_CHANGED", "The Git revision changed during assembly.", exit_code=3)
        output = install_tree(workspace.root, state, target)
    return {
        **report, "output": str(output), "source_commit": revision["head"],
        "source_dirty": bool(revision["entries"]),
    }
