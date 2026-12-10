from __future__ import annotations

import json
import os
import shlex
import subprocess
import tempfile
import unicodedata
from pathlib import Path, PurePosixPath

from .adapters import github
from .adapters.git import run_git
from .files import PUBLIC_ASSET_TYPES, check_public_data, local_reference, ordinary_path, unique_fields
from .project_writes import Write, apply_writes, existing, project_path, project_snapshot, revision
from .projects import (
    LINK_FIELDS, PROJECT_DIRECTORY, Project, ProjectCatalog, check_project, github_repository,
    json_bytes, owned_asset, project_name, read_json, read_projects, slug_from_title,
)
from .workspace import OperationError, Workspace


STATES = {"publish": "published", "unpublish": "draft", "archive": "archived"}


def add_project_commands(commands) -> None:
    group = commands.add_parser("project", help="manage local portfolio cards")
    actions = group.add_subparsers(dest="action", required=True)
    listing = actions.add_parser("list", help="list projects")
    listing.add_argument("--all", action="store_true", help="include archived projects")
    new = actions.add_parser("new", help="create a project draft")
    new.add_argument("slug")
    new.add_argument("--title")
    new.add_argument("--repo", metavar="OWNER/NAME")
    new.add_argument("--category")
    imported = actions.add_parser("import", help="start a draft using public GitHub metadata")
    imported.add_argument("repository", metavar="github:OWNER/NAME")
    imported.add_argument("--slug")
    for action in ("show", "edit", "move", "sync", *STATES):
        command = actions.add_parser(action)
        command.add_argument("slug")
        if action == "edit":
            command.add_argument("--from", type=Path, dest="input_file", help="edit from a complete JSON document")
        if action == "move":
            command.add_argument("--before", required=True)
        if action == "sync":
            command.add_argument("--apply", action="store_true", help="apply the metadata changes")
        elif action != "show":
            command.add_argument("--dry-run", action="store_true")
    for command in (new, imported):
        command.add_argument("--dry-run", action="store_true")

    assets = commands.add_parser("asset", help="manage project media")
    actions = assets.add_subparsers(dest="action", required=True)
    add = actions.add_parser("add", help="attach a file to a project")
    add.add_argument("entity", metavar="project:SLUG")
    add.add_argument("file", type=Path)
    add.add_argument("--dry-run", action="store_true")
    actions.add_parser("check", help="report unused project assets")


def get_catalog(
    workspace: Workspace, *, recover_pending: bool = False, require_assets: bool = True,
) -> ProjectCatalog:
    with project_snapshot(workspace.root, recover_pending=recover_pending):
        catalog = read_projects(workspace, require_assets=require_assets)
    if catalog is None:
        raise OperationError("PROJECT_CATALOG_REQUIRED", "The site needs a managed project catalog.")
    return catalog


def new_project(workspace: Workspace, catalog: ProjectCatalog, slug: str, title, repo, category) -> dict:
    name = project_name(slug)
    path = project_path(workspace.root, name)
    if path.exists():
        raise OperationError("PROJECT_EXISTS", f"Project {slug!r} already exists.", exit_code=3, path=name)
    order = max((project.data["order"] for project in catalog.projects.values()), default=0) + 10
    data = {
        "schema_version": 1, "slug": slug, "state": "draft", "order": order,
        "title": title if title is not None else slug, "category": category,
        "summary": {lang: "" for lang in workspace.languages},
        "description": {lang: [] for lang in workspace.languages},
    }
    if repo is not None:
        data["repoUrl"] = f"https://github.com/{github.repository_name(repo)}"
        data["github"] = {"repository": repo}
    return data


def edit_file(workspace: Workspace, filename: str, original: bytes) -> bytes:
    command = os.environ.get("VISUAL") or os.environ.get("EDITOR")
    if not command:
        git_editor = run_git(workspace.root, "var", "GIT_EDITOR")
        if git_editor.returncode == 0:
            command = git_editor.stdout.decode("utf-8").strip()
    if not command:
        raise OperationError("EDITOR_UNAVAILABLE", "Set VISUAL or EDITOR, or pass --from FILE.", exit_code=4)
    try:
        args = shlex.split(command, posix=os.name != "nt")
        if os.name == "nt":
            args = [arg[1:-1] if arg.startswith('"') and arg.endswith('"') else arg for arg in args]
    except ValueError as exc:
        raise OperationError("EDITOR_UNAVAILABLE", "Could not read the configured editor command.", exit_code=4) from exc
    if not args:
        raise OperationError("EDITOR_UNAVAILABLE", "The configured editor command is empty.", exit_code=4)
    with tempfile.TemporaryDirectory(prefix="lotargo-edit-") as directory:
        path = Path(directory) / filename
        path.write_bytes(original)
        try:
            subprocess.run([*args, str(path)], cwd=workspace.root, check=True)
        except (OSError, subprocess.SubprocessError) as exc:
            raise OperationError("EDITOR_FAILED", "The editor did not complete successfully.", exit_code=4) from exc
        return path.read_bytes()



def edit_project(workspace: Workspace, project: Project, input_file: Path | None):
    if input_file is not None:
        return read_json(input_file.expanduser(), str(input_file))[1]
    try:
        return json.loads(edit_file(workspace, "project.json", project.original), object_pairs_hook=unique_fields)
    except ValueError as exc:
        raise OperationError("INVALID_PROJECT", str(exc), path=project.name) from exc


def record_write(data: dict, original: Project | None = None) -> Write:
    before = original.original if original else None
    after = before if original and original.data == data else json_bytes(data)
    return Write(project_name(data["slug"]), before, after)


def metadata_warnings(metadata: dict, previous: str) -> list[dict]:
    warnings = []
    if metadata["repository"] != previous:
        warnings.append({
            "code": "REPOSITORY_RENAMED",
            "message": f"GitHub reports {metadata['repository']!r} for {previous!r}.",
        })
    if metadata["archived"]:
        warnings.append({"code": "REPOSITORY_ARCHIVED", "message": "The GitHub repository is archived."})
    return warnings


def run_project(workspace: Workspace, args) -> tuple[dict, list[dict]]:
    root = workspace.root
    action = args.action
    dry_run = getattr(args, "dry_run", False) or (action == "sync" and not args.apply)
    mutation = action not in ("list", "show") and not dry_run
    started = revision(root) if mutation else None
    catalog = get_catalog(workspace, recover_pending=mutation)
    if action == "list":
        return {"projects": [
            item.data for item in catalog.projects.values()
            if args.all or item.data["state"] != "archived"
        ]}, []
    if action == "show":
        return {"project": catalog.get(args.slug).data}, []

    warnings = []
    original = None
    if action == "new":
        data = new_project(workspace, catalog, args.slug, args.title, args.repo, args.category)
    elif action == "import":
        prefix, _, repo = args.repository.partition(":")
        if prefix != "github":
            raise OperationError("INVALID_REPOSITORY", "Expected github:OWNER/NAME.")
        metadata = github.read_repository(repo)
        title = metadata["repository"].split("/")[1]
        data = new_project(workspace, catalog, args.slug or slug_from_title(title), title, metadata["repository"], None)
        data["github"] = metadata
        warnings = metadata_warnings(metadata, repo)
    else:
        original = catalog.get(args.slug)
        data = dict(original.data)
        if action == "move":
            catalog.get(args.before)
            order = list(catalog.projects)
            updated = [slug for slug in order if slug != args.slug]
            if args.before == args.slug:
                updated = order
            else:
                updated.insert(updated.index(args.before), args.slug)
            changes = [
                (catalog.projects[slug], index * 10) for index, slug in enumerate(updated, 1)
                if updated != order and catalog.projects[slug].data["order"] != index * 10
            ]
            writes = [record_write({**item.data, "order": position}, item) for item, position in changes]
            report = {"positions": [
                {"slug": item.slug, "before": item.data["order"], "after": position} for item, position in changes
            ]}
            return {**report, **apply_writes(root, writes, started, dry_run=dry_run)}, []
        if action == "edit":
            data = edit_project(workspace, original, args.input_file)
            check_project(workspace, data, original.slug, catalog.categories)
            if data["state"] != original.data["state"]:
                raise OperationError("INVALID_STATE_CHANGE", "Use project publish, unpublish or archive to change visibility.")
        elif action == "sync":
            previous = data.get("github", {})
            repo = previous.get("repository") or github_repository(data.get("repoUrl"))
            if not repo:
                raise OperationError("INVALID_REPOSITORY", "This project has no GitHub repository.")
            metadata = github.read_repository(repo)
            if "id" in previous and metadata.get("id", previous["id"]) != previous["id"]:
                raise OperationError("REPOSITORY_CHANGED", "The repository name refers to a different GitHub ID.", exit_code=3)
            data["github"] = {**previous, **metadata}
            warnings = metadata_warnings(metadata, repo)
        else:
            data["state"] = STATES[action]
    check_project(workspace, data, original.slug if original else data["slug"], catalog.categories)
    change = record_write(data, original)
    report = {"project": data, **apply_writes(root, [change], started, dry_run=dry_run)}
    if action == "sync":
        before = original.data.get("github", {})
        report["metadata_changes"] = {
            key: {"before": before.get(key), "after": value}
            for key, value in data["github"].items() if before.get(key) != value
        }
    return report, warnings


def run_asset(workspace: Workspace, args) -> dict:
    root = workspace.root
    adding = args.action == "add"
    started = revision(root) if adding and not args.dry_run else None
    catalog = get_catalog(
        workspace, recover_pending=adding and not args.dry_run, require_assets=False,
    )
    if args.action == "check":
        missing = []
        unused = []
        for project in catalog.projects.values():
            directory = root / PROJECT_DIRECTORY / project.slug
            referenced = {
                asset for field in LINK_FIELDS
                if (href := project.data.get(field)) and (asset := owned_asset(href))
            }
            missing.extend(
                (directory / asset).relative_to(root).as_posix()
                for asset in sorted(referenced) if not (directory / asset).is_file()
            )
            image = project.data.get("image")
            if image and not owned_asset(image):
                path = local_reference("index.html", image, workspace.base_url)
                if path and not (root / path).is_file():
                    missing.append(path)
            for path in sorted((directory / "assets").rglob("*")):
                ordinary_path(path, root)
                if path.is_file() and path.relative_to(directory).as_posix() not in referenced:
                    unused.append(path.relative_to(root).as_posix())
        return {"missing": sorted(set(missing)), "unused": unused}
    kind, _, slug = args.entity.partition(":")
    if kind != "project":
        raise OperationError("UNKNOWN_ENTITY", "Expected project:SLUG.")
    project = catalog.get(slug)
    source = args.file.expanduser()
    if not source.is_file() or source.suffix.lower() not in PUBLIC_ASSET_TYPES or source.name.startswith("."):
        raise OperationError("INVALID_ASSET", "Expected a supported public asset type.")
    if source.stat().st_size > 95 * 1024 * 1024:
        raise OperationError("INVALID_ASSET", "Project assets may be up to 95 MiB each.")
    asset = PurePosixPath("assets", source.name).as_posix()
    name = f"{PROJECT_DIRECTORY}/{project.slug}/{asset}"
    target = project_path(root, name)
    normalized = unicodedata.normalize("NFC", target.name).casefold()
    if target.parent.is_dir():
        for child in target.parent.iterdir():
            if unicodedata.normalize("NFC", child.name).casefold() == normalized and child.name != target.name:
                raise OperationError("PATH_CONFLICT", "The asset name conflicts with an existing file.", exit_code=3, path=name)
    data = check_public_data(name, source.read_bytes())
    before = existing(target)
    if before is not None and before != data:
        raise OperationError("ASSET_EXISTS", "A different asset already uses this name.", exit_code=3, path=name)
    return {"asset": asset, **apply_writes(root, [Write(name, before, data)], started, dry_run=args.dry_run)}
