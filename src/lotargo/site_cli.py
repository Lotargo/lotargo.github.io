
from __future__ import annotations

import json
import re
import shutil
import tempfile
import tomllib
from importlib.resources import files
from pathlib import Path

from .adapters.git import run_git
from .articles import NOTIFICATIONS
from .build import source_files, validate
from .files import ordinary_path, state_directory, unique_fields
from .project_cli import edit_file
from .project_writes import existing, project_snapshot, replace_file, revision
from .projects import CATEGORIES_FILE, json_bytes, slug_from_title
from .theme import HOME, NAVIGATION, theme_root
from .workspace import OperationError, PROFILE_NAME, SLUG_PATTERN, Workspace, read_workspace


SITE_FILES = {"home": HOME, "navigation": NAVIGATION, "categories": CATEGORIES_FILE, "notifications": NOTIFICATIONS}
PROFILE_OPTIONS = {
    "ui.dock": "dock",
    "ui.color_scheme": "color_scheme",
    "site.default_language": "default_language",
    "site.base_url": "base_url",
    "site.theme": "theme",
}


def add_site_commands(commands) -> None:
    init = commands.add_parser("init", help="initialize an independent site in an empty directory")
    init.add_argument("directory", type=Path)
    init.add_argument("--theme", default="field")
    init.add_argument("--site-id")
    init.add_argument("--title")
    init.add_argument("--base-url")
    site = commands.add_parser("site", help="edit site content")
    actions = site.add_subparsers(dest="action", required=True)
    actions.add_parser("show").add_argument("section", choices=SITE_FILES)
    edit = actions.add_parser("edit")
    edit.add_argument("section", choices=SITE_FILES)
    edit.add_argument("--from", type=Path, dest="input_file")
    edit.add_argument("--dry-run", action="store_true")
    profile = commands.add_parser("config", help="read or change a supported site profile setting")
    actions = profile.add_subparsers(dest="action", required=True)
    actions.add_parser("get").add_argument("key", choices=PROFILE_OPTIONS)
    set_option = actions.add_parser("set")
    set_option.add_argument("key", choices=PROFILE_OPTIONS)
    set_option.add_argument("value")
    set_option.add_argument("--dry-run", action="store_true")


def scaffold_copy(resource, target: Path) -> None:
    if resource.is_dir():
        target.mkdir(parents=True, exist_ok=True)
        for child in resource.iterdir():
            if not child.name.startswith("."):
                scaffold_copy(child, target / child.name)
    else:
        target.write_bytes(resource.read_bytes())


def init_site(args) -> dict:
    requested = args.directory.expanduser().absolute()
    if requested.is_symlink() or requested.is_junction():
        raise OperationError("UNSAFE_PATH", "Choose a regular site directory.", path=str(requested))
    target = requested.resolve()
    if target.exists() and (not target.is_dir() or any(target.iterdir())):
        raise OperationError("SITE_EXISTS", "The site directory must be empty.", exit_code=3, path=str(target))
    site_id = args.site_id or slug_from_title(target.name) or "site"
    if re.fullmatch(SLUG_PATTERN, site_id) is None or re.fullmatch(SLUG_PATTERN, args.theme) is None:
        raise OperationError("INVALID_SLUG", "Use lowercase kebab-case site and theme identifiers.")
    resources = files("lotargo").joinpath("scaffold")
    theme = resources.joinpath("themes", args.theme)
    if not theme.is_dir():
        raise OperationError("UNKNOWN_THEME", f"No bundled theme matches {args.theme!r}.")
    base_url = args.base_url or f"https://{site_id}.example"
    title = args.title or target.name
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".lotargo-init-", dir=target.parent) as directory:
        staged = Path(directory).resolve() / "site"
        staged.mkdir()
        (staged / PROFILE_NAME).write_text(
            "schema_version = 1\n\n[site]\n"
            f"id = {json.dumps(site_id)}\nbase_url = {json.dumps(base_url)}\ntheme = {json.dumps(args.theme)}\n"
            'languages = ["ru", "en"]\ndefault_language = "ru"\n\n'
            '[ui]\ndock = "top"\ncolor_scheme = "light"\n\n'
            '[git]\nremote = "origin"\npublish_branch = "main"\n\n'
            "[features]\nengagement = false\ntelegram = false\n",
            encoding="utf-8", newline="\n",
        )
        (staged / ".gitignore").write_text(
            "/.lotargo/\n/.pages-source/\n/.pages-build/\n", encoding="utf-8", newline="\n",
        )
        (staged / ".gitattributes").write_text(
            "* text=auto eol=lf\ncontent/articles/** -text\n", encoding="utf-8", newline="\n",
        )
        (staged / ".nojekyll").touch()
        (staged / "themes").mkdir()
        scaffold_copy(theme, staged / "themes" / args.theme)
        scaffold_copy(resources.joinpath("schemas"), staged / "schemas")
        (staged / "content/site").mkdir(parents=True)
        (staged / "content/articles").mkdir()
        (staged / "content/projects").mkdir()
        data = {
            HOME: {
                "title": {"ru": title, "en": title},
                "heading": {"ru": title, "en": title},
                "intro": {"ru": "Заметки и проекты.", "en": "Notes and projects."},
                "projects_title": {"ru": "Проекты", "en": "Projects"},
                "journal_title": {"ru": "Журнал", "en": "Journal"},
            },
            NAVIGATION: [{"href": "blog/", "label": {"ru": "Журнал", "en": "Journal"}}],
            CATEGORIES_FILE: [],
            NOTIFICATIONS: [],
        }
        for name, value in data.items():
            (staged / name).write_bytes(json_bytes(value))
        workspace = read_workspace(staged)
        validate(workspace)
        result = run_git(staged, "init", "-q", "--template=", "-b", workspace.publish_branch)
        if result.returncode:
            raise OperationError("GIT_INIT_FAILED", "Git could not initialize the site.", exit_code=4)
        if target.exists():
            target.rmdir()
        staged.rename(target)
    return {"root": str(target), "id": site_id, "theme": args.theme, "base_url": workspace.base_url}


def checked_edit(workspace: Workspace, name: str, original: bytes, updated: bytes, dry_run: bool) -> dict:
    root = workspace.root
    state = state_directory(root)
    with project_snapshot(root), tempfile.TemporaryDirectory(prefix="site-edit-", dir=state) as directory:
        saved = revision(root)
        target = root / name
        ordinary_path(target, root)
        snapshot = Path(directory).resolve()
        for source in sorted(source_files(root)):
            dest = snapshot / source
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(root / source, dest)
        dest = snapshot / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(updated)
        validate(read_workspace(snapshot))
        if existing(target) != original or revision(root) != saved:
            raise OperationError("SOURCE_CHANGED", "The site input changed during editing. Retry with the current version.",
                                 exit_code=3, path=name)
        changed = original != updated
        if changed and not dry_run:
            replace_file(target, updated)
    return {"path": name, "applied": changed and not dry_run, "dry_run": dry_run}


def run_site(workspace: Workspace, args) -> dict:
    name = SITE_FILES[args.section]
    if name in (HOME, NAVIGATION) and theme_root(workspace) is None:
        raise OperationError("THEME_DATA_UNAVAILABLE", "The installed theme still uses its existing page templates.", path=name)
    path = workspace.root / name
    ordinary_path(path, workspace.root)
    original = path.read_bytes()
    if args.action == "show":
        return {"path": name, "content": json.loads(original, object_pairs_hook=unique_fields)}
    updated = args.input_file.expanduser().read_bytes() if args.input_file else edit_file(workspace, path.name, original)
    try:
        json.loads(updated, object_pairs_hook=unique_fields)
    except ValueError as exc:
        raise OperationError("INVALID_CONTENT", str(exc), path=name) from exc
    return checked_edit(workspace, name, original, updated, args.dry_run)


def update_profile(source: str, key: str, value: str) -> str:
    table, field = key.split(".")
    lines = source.splitlines(keepends=True)
    section = next((index for index, line in enumerate(lines) if line.strip() == f"[{table}]"), None)
    entry = f"{field} = {json.dumps(value)}\n"
    if section is None:
        return source.rstrip() + f"\n\n[{table}]\n" + entry
    end = next((index for index in range(section + 1, len(lines)) if lines[index].lstrip().startswith("[")), len(lines))
    key_line = re.compile(rf"^\s*{field}\s*=")
    for index in range(section + 1, end):
        if key_line.match(lines[index]):
            lines[index] = entry
            return "".join(lines)
    lines.insert(section + 1, entry)
    return "".join(lines)


def run_config(workspace: Workspace, args) -> dict:
    old = getattr(workspace, PROFILE_OPTIONS[args.key])
    if args.action == "get":
        return {"key": args.key, "value": old}
    original = (workspace.root / PROFILE_NAME).read_bytes()
    updated = original if old == args.value else update_profile(original.decode("utf-8"), args.key, args.value).encode("utf-8")
    try:
        tomllib.loads(updated.decode("utf-8"))
    except ValueError as exc:
        raise OperationError("INVALID_PROFILE", str(exc), path=PROFILE_NAME, field=args.key) from exc
    return {"key": args.key, "value": args.value, **checked_edit(
        workspace, PROFILE_NAME, original, updated, args.dry_run,
    )}
