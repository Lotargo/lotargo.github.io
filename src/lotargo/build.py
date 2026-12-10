from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import tempfile
from contextlib import contextmanager
from pathlib import Path, PurePosixPath

from . import __version__
from .adapters.git import git_root, read_status
from .catalog import ARTICLE_SCHEMA, TELEGRAM_STATE, read_catalog, validate_site
from .workspace import OperationError, PROFILE_NAME, SLUG_PATTERN, Workspace, read_workspace


ROOT_PAGES = {
    "index.html", "blog/index.html", "404.html", "CNAME", "robots.txt", "sitemap.xml", ".nojekyll",
}
INPUT_DIRECTORIES = ("assets", "blog/assets", "blog/content", "blog/posts")
PUBLIC_ASSET_TYPES = {
    ".avif", ".css", ".csv", ".gif", ".ico", ".jpg", ".jpeg", ".js", ".json", ".md",
    ".mp3", ".mp4", ".ogg", ".png", ".svg", ".ttf", ".txt", ".wav", ".webm", ".webp", ".woff", ".woff2",
}
ARCHIVED_PAGE = re.compile(rf"blog/posts/({SLUG_PATTERN})\.html")
INSTALLED_SOURCE = re.compile(rf"blog/content/({SLUG_PATTERN})\.([a-z]{{2}}(?:-[A-Z]{{2}})?|article)\.(md|json)")
PRIVATE_NAME = re.compile(r"^(?:gha-creds-|service-account|.*firebase-adminsdk)", re.IGNORECASE)
PRIVATE_CONTENT = re.compile(
    rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|"type"\s*:\s*"service_account"',
)
FIREBASE_CONFIG = "assets/js/firebase-config.js"
LOCAL_STATE = ".lotargo"
OUTPUT = ".pages-source"


def source_input(name: str) -> bool:
    parts = PurePosixPath(name).parts
    if name in ROOT_PAGES or name in (PROFILE_NAME, ARTICLE_SCHEMA, TELEGRAM_STATE):
        return True
    if any(part.startswith(".") or part == "node_modules" for part in parts):
        return False
    if ARCHIVED_PAGE.fullmatch(name) or INSTALLED_SOURCE.fullmatch(name):
        return True
    return name.startswith(("assets/", "blog/assets/")) and PurePosixPath(name).suffix.lower() in PUBLIC_ASSET_TYPES


def ordinary_path(path: Path, root: Path) -> None:
    resolved = path.resolve()
    if path.is_symlink() or path.is_junction() or resolved != path or not resolved.is_relative_to(root):
        raise OperationError("UNSAFE_PATH", "Expected a path inside the workspace without links.", path=str(path))


def source_files(root: Path) -> set[str]:
    result = set()
    for name in sorted(ROOT_PAGES | {PROFILE_NAME, ARTICLE_SCHEMA}):
        path = root / name
        if path.exists() or path.is_symlink():
            ordinary_path(path, root)
            if path.is_file():
                result.add(name)
    for name in INPUT_DIRECTORIES:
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
                if source_input(relative):
                    ordinary_path(path, root)
                    if not path.is_file():
                        raise OperationError("UNSAFE_PATH", "Expected a regular source file.", path=relative)
                    result.add(relative)
    folded = {}
    for name in sorted(result):
        path = PurePosixPath(name)
        for component in (path, *path.parents):
            spelling = component.as_posix()
            if folded.setdefault(spelling.casefold(), spelling) != spelling:
                raise OperationError("PATH_CONFLICT", "Public source paths differ only in case.", path=name)
    return result


def inspect_site(workspace: Workspace, inputs: set[str], selector: str | None = None):
    catalog = read_catalog(workspace.root)
    public = ROOT_PAGES & inputs
    for name in inputs:
        if name.startswith(("assets/", "blog/assets/")):
            public.add(name)
        if (match := ARCHIVED_PAGE.fullmatch(name)) and match[1] in catalog.articles:
            public.add(name)
        if (match := INSTALLED_SOURCE.fullmatch(name)) and (
            match[1] in catalog.articles and match[2] in workspace.languages and match[3] == "md"
        ):
            public.add(name)
    if workspace.telegram_enabled and TELEGRAM_STATE in inputs:
        public.add(TELEGRAM_STATE)
    report = validate_site(workspace, catalog, public, selector)
    return public, catalog.page_for(selector), report


def public_bytes(root: Path, name: str) -> bytes:
    path = root / name
    if any(PRIVATE_NAME.search(part) for part in PurePosixPath(name).parts):
        raise OperationError("PRIVATE_ASSET", "A credential filename appears in the public tree.", path=name)
    data = path.read_bytes()
    if path.suffix.lower() in (".html", ".js", ".json", ".md", ".txt") and PRIVATE_CONTENT.search(data):
        raise OperationError("PRIVATE_ASSET", "Credential material appears in a public file.", path=name)
    return data


def validate(workspace: Workspace, selector: str | None = None) -> dict:
    public, _, report = inspect_site(workspace, source_files(workspace.root), selector)
    for name in sorted(public):
        public_bytes(workspace.root, name)
    return report


def state_directory(root: Path) -> Path:
    state = root / LOCAL_STATE
    ordinary_path(state, root)
    state.mkdir(exist_ok=True)
    return state


def prepare_tree(workspace: Workspace, target: Path, selector: str | None, *, preview: bool) -> dict:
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
    public, page, report = inspect_site(captured, inputs, selector)
    for name in sorted(inputs - public):
        (target / name).unlink()
    for folder in sorted((path for path in target.rglob("*") if path.is_dir()), reverse=True):
        if not any(folder.iterdir()):
            folder.rmdir()
    if preview or not captured.engagement:
        config = target / FIREBASE_CONFIG
        if config.is_file():
            config.write_text("window.LOTARGO_FIREBASE = Object.freeze({enabled: false});\n", encoding="utf-8")
    hashes = {
        name: hashlib.sha256(public_bytes(target, name)).hexdigest() for name in sorted(public)
    }
    if inputs != source_files(root) or any(
        hashlib.sha256((root / name).read_bytes()).hexdigest() != digest
        for name, digest in source_hashes.items()
    ):
        raise OperationError("SOURCE_CHANGED", "Site inputs changed during assembly. Retry the build.", exit_code=3)
    return {
        **report, "page": page, "theme": captured.theme, "schema_version": captured.schema_version,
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
