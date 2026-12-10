
from __future__ import annotations

import difflib
import json
import re
import sys
import tempfile
from dataclasses import replace
from pathlib import Path

from .adapters.git import git_root, materialize_tree, read_status, repository_for_remote, run_git
from .articles import ARTICLES, ARTICLE_TEMPLATE, LEGACY, NOTIFICATIONS
from .build import source_input, validate
from .catalog import ARTICLE_SCHEMA, POSTS, static_array
from .files import ordinary_path, state_directory
from .migrate import Migration, migrate_bundle
from .project_writes import project_snapshot
from .projects import PROJECT_DIRECTORY, PROJECT_REGISTRY, json_bytes, slug_from_title
from .workspace import OperationError, SLUG_PATTERN, Workspace, read_workspace


COMMANDS = {"diff", "add", "commit", "log", "show", "restore", "switch", "fetch", "pull", "push", "tag", "revert"}
OID = re.compile(r"[a-f0-9]{40}(?:[a-f0-9]{24})?")


def add_git_commands(commands) -> None:
    diff = commands.add_parser("diff", help="show Git changes by entity")
    diff.add_argument("--staged", action="store_true")
    diff.add_argument("entity", nargs="?")
    add = commands.add_parser("add", help="stage entities or the current directory")
    add.add_argument("entities", nargs="+")
    add.add_argument("--dry-run", action="store_true")
    commands.add_parser("commit", help="validate and commit the Git index").add_argument("-m", required=True, dest="message")
    commands.add_parser("log", help="show commit history").add_argument("entity", nargs="?")
    show = commands.add_parser("show", help="show a commit or an entity at that revision")
    show.add_argument("revision")
    show.add_argument("entity", nargs="?")
    restore = commands.add_parser("restore", help="preview or restore one entity from Git")
    restore.add_argument("entity")
    restore.add_argument("--source", required=True)
    restore.add_argument("--apply", action="store_true")
    switch = commands.add_parser("switch", help="switch branches")
    switch.add_argument("-c", action="store_true", dest="create")
    switch.add_argument("branch")
    commands.add_parser("fetch", help="fetch a configured remote").add_argument("remote", nargs="?")
    commands.add_parser("pull", help="fast-forward from the configured upstream").add_argument(
        "--ff-only", action="store_true", required=True,
    )
    push = commands.add_parser("push", help="push a validated commit or tag")
    push.add_argument("-u", "--set-upstream", action="store_true")
    push.add_argument("--dry-run", action="store_true")
    push.add_argument("targets", nargs="*")
    tag = commands.add_parser("tag", help="create an annotated tag")
    tag.add_argument("name")
    tag.add_argument("-m", required=True, dest="message")
    commands.add_parser("revert", help="create a Git revert commit").add_argument("revision")


def git_text(data: bytes) -> str:
    return data.decode("utf-8", errors="replace")


def checked(root: Path, *args: str, code: str = "GIT_FAILED", exit_code: int = 3) -> bytes:
    result = run_git(root, *args)
    if result.returncode:
        raise OperationError(code, git_text(result.stderr).strip() or f"Git {args[0]} failed.", exit_code=exit_code)
    return result.stdout


def resolve_commit(root: Path, revision: str) -> str:
    value = git_text(checked(
        root, "rev-parse", "--verify", "--end-of-options", revision + "^{commit}", code="INVALID_REVISION", exit_code=2,
    )).strip()
    if not OID.fullmatch(value):
        raise OperationError("INVALID_REVISION", "Git did not resolve a commit.")
    return value


def index_tree(root: Path) -> str:
    return git_text(checked(root, "write-tree", code="GIT_INDEX_FAILED")).strip()


def named_ref(root: Path, name: str, namespace: str) -> str:
    if name.startswith("-") or name == "HEAD" or run_git(root, "check-ref-format", f"refs/{namespace}/{name}").returncode:
        raise OperationError("INVALID_REF", f"Invalid Git {namespace} name {name!r}.")
    return f"refs/{namespace}/{name}"


def configured_remote(root: Path, name: str) -> str:
    if name.startswith("-") or name not in git_text(checked(root, "remote")).splitlines():
        raise OperationError("UNKNOWN_REMOTE", f"No configured remote named {name!r}.")
    return name


def git_paths(root: Path, revision: str | None, paths: tuple[str, ...]) -> list[str]:
    args = ("ls-files", "-z") if revision is None else ("ls-tree", "-r", "--name-only", "-z", revision)
    return [name for name in git_text(checked(root, "--literal-pathspecs", *args, "--", *paths)).split("\0") if name]


def matches(name: str, roots: tuple[str, ...]) -> bool:
    return any(name == path or name.startswith(path + "/") for path in roots)


def blob(root: Path, revision: str, path: str) -> bytes | None:
    proc = run_git(root, "show", f"{revision}:{path}")
    return proc.stdout if proc.returncode == 0 else None


class Entity:
    def __init__(self, value: str):
        self.kind, _, self.slug = value.partition(":")
        if self.kind not in ("article", "project") or not re.fullmatch(SLUG_PATTERN, self.slug):
            raise OperationError("UNKNOWN_ENTITY", "Expected article:SLUG or project:SLUG.")
        self.label = value
        slug = self.slug
        self.roots = (f"{PROJECT_DIRECTORY}/{slug}",) if self.kind == "project" else (f"{ARTICLES}/{slug}", f"{LEGACY}/{slug}")
        self.registry = PROJECT_REGISTRY if self.kind == "project" else POSTS
        self.old_files = () if self.kind == "project" else (
            f"blog/posts/{slug}.html", f"blog/assets/{slug}", f"blog/content/{slug}.article.json",
            *(f"blog/content/{slug}.{lang}.md" for lang in ("ru", "en", "tg-RU", "tg-EN")),
        )

    def legacy_record(self, root: Path, revision: str) -> dict | None:
        raw = blob(root, revision, self.registry)
        if raw is None:
            return None
        name = "PORTFOLIO_PROJECTS" if self.kind == "project" else "BLOG_POSTS"
        records = static_array(raw.decode("utf-8-sig"), name, self.registry)
        for record in records:
            slug = slug_from_title(record["title"]) if self.kind == "project" else record.get("slug")
            if slug == self.slug:
                return record
        return None

    def metadata(self, root: Path, revision: str) -> dict | None:
        names = ("project.json",) if self.kind == "project" else ("entry.json", "post.json")
        for path, name in zip(self.roots, names):
            data = (root / path / name).read_bytes() if revision == "" and (root / path / name).is_file() else (
                blob(root, revision, path + "/" + name) if revision else None
            )
            if data is not None:
                return json.loads(data)
        return None


def commit_records(root: Path, entity: Entity | None) -> tuple[list[dict], list[dict]]:
    paths = (*entity.roots, *entity.old_files, entity.registry) if entity else ()
    raw = checked(root, "--literal-pathspecs", "log", "--format=%H%x09%h%x09%aI%x09%s", "--", *paths)
    results, historic = [], False
    for line in git_text(raw).splitlines():
        oid, short, date, subject = line.split("\t", 3)
        if entity is not None:
            changed = checked(
                root, "--literal-pathspecs", "diff-tree", "--root", "-m", "--no-commit-id", "--name-only",
                "-r", oid, "--", *entity.roots, *entity.old_files,
            )
            if not changed:
                if entity.legacy_record(root, oid) == entity.legacy_record(root, oid + "^"):
                    continue
                historic = True
        results.append({"sha": oid, "abbreviated": short, "date": date, "subject": subject})
    warnings = [{"code": "LEGACY_REGISTRY_HISTORY",
                 "message": "Registry history compares the entity record against the first parent."}] if historic else []
    return results, warnings


def verify_snapshot(workspace: Workspace, tree: str) -> dict:
    with tempfile.TemporaryDirectory(prefix="lotargo-git-") as directory:
        target = Path(directory).resolve()
        materialize_tree(workspace.root, target, tree, source_input)
        return validate(read_workspace(target))


def validate_index_commit(workspace: Workspace, message: str) -> dict:
    root = workspace.root
    before = read_status(root)
    tree = index_tree(root)
    validation = verify_snapshot(workspace, tree)
    after = read_status(root)
    if (after["head"], after["branch"]) != (before["head"], before["branch"]) or index_tree(root) != tree:
        raise OperationError("SOURCE_CHANGED", "HEAD or the index changed during validation.", exit_code=3)
    output = checked(root, "commit", "-m", message, code="GIT_COMMIT_FAILED")
    commit = resolve_commit(root, "HEAD")
    if git_text(checked(root, "rev-parse", "HEAD^{tree}")).strip() != tree:
        raise OperationError("COMMIT_TREE_CHANGED", f"Git created {commit}, but its tree differs from the validated index.",
                             exit_code=3)
    return {"commit": commit, "tree": tree, "staged_paths": [entry["path"] for entry in before["entries"]
            if entry["status"][0] not in (".", "?")], "validation": validation, "output": git_text(output)}


def restore_legacy(workspace: Workspace, entity: Entity, revision: str, target: Path) -> Path:
    root = workspace.root
    record = entity.legacy_record(root, revision)
    if record is None:
        raise OperationError("UNKNOWN_ENTITY", f"{entity.label} is absent at {revision}.")
    if entity.kind == "project":
        current = entity.metadata(root, "") or {}
        dest = target / entity.roots[0]
        dest.mkdir(parents=True)
        for path in (root / entity.roots[0]).rglob("*"):
            ordinary_path(path, root)
            if path.is_file() and path.name != "project.json":
                output = dest / path.relative_to(root / entity.roots[0])
                output.parent.mkdir(parents=True, exist_ok=True)
                output.write_bytes(path.read_bytes())
        metadata = {k: v for k, v in current.items() if k not in (
            "title", "category", "summary", "description", "status", "proof", "stack", "image",
            "imageFit", "landingUrl", "repoUrl", "demoUrl", "docsUrl", "github",
        )}
        (dest / "project.json").write_bytes(json_bytes({
            "schema_version": 1, "slug": entity.slug, "state": "published", "order": 10, **metadata, **record,
        }))
        return dest

    materialize_tree(root, target, revision, lambda name: matches(name, (*entity.old_files, POSTS)))
    for name in (ARTICLE_SCHEMA, ARTICLE_TEMPLATE):
        output = target / name
        output.parent.mkdir(parents=True, exist_ok=True)
        historical = blob(root, revision, name) if name == ARTICLE_TEMPLATE else None
        output.write_bytes(historical or (root / name).read_bytes())
    slug = entity.slug
    current = entity.metadata(root, "") or {}
    entry = {
        "schema_version": 1, "state": "published", "order": current.get("order", 10),
        "projects": current.get("projects", []),
    }
    migration = Migration(replace(workspace, root=target))
    installed = f"blog/posts/{slug}.html"
    if (target / f"blog/content/{slug}.article.json").is_file():
        dest, assets = migrate_bundle(migration, slug, entry, installed, record.get("image"))
    else:
        dest, assets = entity.roots[1], "assets"
        migration.transfer(installed, f"{dest}/article.html")
        for lang in workspace.languages:
            migration.transfer(f"blog/content/{slug}.{lang}.md", f"{dest}/content/{lang}.md")
        migration.transfer(POSTS, f"{dest}/post.json", json_bytes({**entry, "post": record}))
    if assets:
        previous = target / f"blog/assets/{slug}"
        for path in sorted(previous.rglob("*")):
            if path.is_file():
                migration.transfer(path.relative_to(target).as_posix(), f"{dest}/{assets}/{path.relative_to(previous).as_posix()}")
    return target / dest


def history_diff(root: Path, candidate: Path, paths: tuple[str, ...]) -> tuple[str, list[str]]:
    before, after = {}, {}
    for folder in paths:
        for directory, records in ((root, before), (candidate, after)):
            base = directory / folder
            ordinary_path(base, directory)
            for path in base.rglob("*"):
                ordinary_path(path, directory)
                if path.is_file():
                    records[path.relative_to(directory).as_posix()] = path.read_bytes()
    text, changed = [], []
    for path in sorted(before.keys() | after.keys()):
        old, new = before.get(path), after.get(path)
        if old == new:
            continue
        changed.append(path)
        if Path(path).suffix not in (".json", ".md", ".html", ".txt", ".svg", ".csv"):
            text.append(f"Binary file {path} would change.\n")
            continue
        text.extend(difflib.unified_diff(
            git_text(old or b"").splitlines(keepends=True), git_text(new or b"").splitlines(keepends=True),
            f"a/{path}" if old is not None else "/dev/null", f"b/{path}" if new is not None else "/dev/null",
        ))
    return "".join(text), changed


def restore_entity(workspace: Workspace, entity: Entity, revision: str, apply: bool) -> dict:
    root = workspace.root
    state = state_directory(root)
    with project_snapshot(root), tempfile.TemporaryDirectory(prefix="restore-", dir=state) as directory:
        initial = read_status(root)
        for entry in initial["entries"]:
            if any(name and matches(name, entity.roots) for name in (entry["path"], entry["original_path"])):
                raise OperationError("RESTORE_DIRTY", "The entity has local changes. Preserve them before restoring.",
                                     exit_code=3, path=entry["path"])
        candidate = Path(directory).resolve()
        previous_paths = git_paths(root, revision, entity.roots)
        if previous_paths:
            materialize_tree(root, candidate, revision, lambda name: matches(name, entity.roots))
            scope = ("--", *entity.roots)
            tree = index_tree(root)
            patch = git_text(checked(
                root, "--literal-pathspecs", "diff", "--no-ext-diff", "--no-textconv", tree, revision, *scope,
            ))
            names = git_text(checked(root, "--literal-pathspecs", "diff", "--name-only", "-z", tree, revision, *scope))
            paths = [name for name in names.split("\0") if name]
        elif blob(root, revision, NOTIFICATIONS) is None:
            restore_legacy(workspace, entity, revision, candidate)
            patch, paths = history_diff(root, candidate, entity.roots)
        else:
            raise OperationError("UNKNOWN_ENTITY", f"{entity.label} is absent at {revision}.")
        if apply and paths:
            if read_status(root) != initial:
                raise OperationError("SOURCE_CHANGED", "Git changed during restore planning. Retry.", exit_code=3)
            if previous_paths:
                active = tuple(path for path in entity.roots if git_paths(root, None, (path,)) or (candidate / path).exists())
                checked(root, "--literal-pathspecs", "restore", "--worktree", "--source", revision, "--", *active)
            else:
                backup = candidate / "backup"
                backup.mkdir()
                installed, moved = [], []
                try:
                    for name in entity.roots:
                        dest, incoming = root / name, candidate / name
                        ordinary_path(dest, root)
                        if dest.exists():
                            saved = backup / dest.parent.name
                            dest.rename(saved)
                            moved.append((saved, dest))
                        if incoming.is_dir():
                            dest.parent.mkdir(parents=True, exist_ok=True)
                            incoming.rename(dest)
                            installed.append((dest, incoming))
                except BaseException:
                    for dest, incoming in reversed(installed):
                        dest.rename(incoming)
                    for saved, dest in reversed(moved):
                        saved.rename(dest)
                    raise
        return {"entity": entity.label, "source": revision, "paths": paths, "diff": patch, "applied": apply and bool(paths)}


def outgoing_drafts(root: Path, commit: str, remote: str) -> list[str]:
    revisions = git_text(checked(root, "rev-list", commit, "--not", f"--remotes={remote}")).splitlines()
    drafts = set()
    for revision in revisions:
        changed = git_text(checked(
            root, "diff-tree", "--root", "--no-commit-id", "-r", "--name-only", "-z", revision,
            "--", ARTICLES, LEGACY, PROJECT_DIRECTORY,
        )).split("\0")
        for path in changed:
            if match := re.match(rf"content/(articles|legacy|projects)/({SLUG_PATTERN})/", path):
                kind = "project" if match[1] == "projects" else "article"
                entity = Entity(f"{kind}:{match[2]}")
                if entity.label not in drafts and (entity.metadata(root, revision) or {}).get("state") == "draft":
                    drafts.add(entity.label)
    return sorted(drafts)


def push(workspace: Workspace, args) -> dict:
    root = workspace.root
    targets = args.targets
    if len(targets) > 3 or (len(targets) == 3 and targets[1] != "tag"):
        raise OperationError("USAGE", "Use push [REMOTE [BRANCH]] or push REMOTE tag TAG.")
    status = read_status(root)
    remote = configured_remote(root, targets[0] if targets else workspace.remote)
    if len(targets) == 3:
        if args.set_upstream:
            raise OperationError("USAGE", "Tag pushes cannot set a branch upstream.")
        name = targets[2]
        ref = named_ref(root, name, "tags")
        checked(root, "show-ref", "--verify", ref, code="UNKNOWN_TAG", exit_code=2)
        oid = git_text(checked(root, "rev-parse", "--verify", ref)).strip()
        site_commit = resolve_commit(root, ref)
        publication = False
    else:
        name = targets[1] if len(targets) == 2 else status["branch"]
        if not name or name == "(detached)" or not status["head"]:
            raise OperationError("INVALID_REF", "Select a branch before pushing.")
        ref = named_ref(root, name, "heads")
        site_commit = oid = resolve_commit(root, ref)
        publication = name == workspace.publish_branch
        verify_snapshot(workspace, oid)
    configured_repo = repository_for_remote(root, remote)
    if publication and configured_repo and workspace.repository and configured_repo.casefold() != workspace.repository.casefold():
        raise OperationError("REMOTE_MISMATCH", "The publishing remote differs from the site profile.", exit_code=5)
    drafts = outgoing_drafts(root, site_commit, remote)
    result = {"remote": remote, "ref": ref, "commit": site_commit, "publication": publication,
              "outgoing_drafts": drafts, "dry_run": args.dry_run}
    if not args.dry_run:
        if drafts:
            print("Outgoing Git history contains drafts " + ", ".join(drafts), file=sys.stderr, flush=True)
        # The source object is pinned to the validated snapshot. Git rejects non-fast-forward updates.
        result["output"] = git_text(checked(root, "push", "--porcelain", remote, f"{oid}:{ref}", code="GIT_PUSH_REJECTED"))
        if args.set_upstream:
            checked(root, "branch", f"--set-upstream-to={remote}/{name}", name, code="GIT_UPSTREAM_FAILED")
    return result


def run_git_command(workspace: Workspace, args) -> tuple[dict, list[dict]]:
    root = workspace.root
    command = args.command
    if command == "add" and not args.entities:
        raise OperationError("USAGE", "Select an entity or the current directory.")
    if git_root(root) != root:
        raise OperationError("GIT_ROOT_MISMATCH", "The site profile must be at the Git worktree root.")
    selected = getattr(args, "entity", None)
    entity = Entity(selected) if selected else None
    if command == "add":
        paths = []
        for value in args.entities:
            if value == ".":
                cwd = Path.cwd().resolve()
                paths.append(cwd.relative_to(root).as_posix() if cwd.is_relative_to(root) else ".")
            else:
                target = Entity(value)
                present = [name for name in target.roots if (root / name).exists() or git_paths(root, None, (name,))]
                if not present:
                    raise OperationError("UNKNOWN_ENTITY", f"No working or indexed files match {value!r}.")
                paths.extend(present)
        paths = list(dict.fromkeys(paths))
        if not args.dry_run:
            checked(root, "--literal-pathspecs", "add", "-A", "--", *paths, code="GIT_ADD_FAILED")
        return {"paths": paths, "applied": not args.dry_run}, []
    if command == "commit":
        return validate_index_commit(workspace, args.message), []
    if command == "log":
        items, warnings = commit_records(root, entity)
        return {"commits": items}, warnings
    if command == "diff":
        scope = entity.roots if entity else ()
        options = ("--cached",) if args.staged else ()
        status = read_status(root)
        patch = checked(root, "--literal-pathspecs", "diff", "--no-ext-diff", "--no-textconv", *options, "--", *scope)
        untracked = [item["path"] for item in status["entries"] if item["status"] == "??"
                     and (not scope or matches(item["path"], scope))]
        data = {"diff": git_text(patch), "untracked": untracked, "staged": args.staged}
        if entity:
            tree = index_tree(root)
            current = entity.metadata(root, tree if args.staged else "")
            previous = entity.metadata(root, "HEAD" if args.staged else tree)
            fields = ("state", "projects", "image", "landingUrl", "repoUrl", "demoUrl", "docsUrl")
            data["metadata"] = {key: {"before": (previous or {}).get(key), "after": (current or {}).get(key)}
                                for key in fields if (previous or {}).get(key) != (current or {}).get(key)}
        return data, []
    if command in ("show", "restore", "revert"):
        oid = resolve_commit(root, args.source if command == "restore" else args.revision)
        if command == "restore":
            return restore_entity(workspace, entity, oid, args.apply), []
        if command == "revert":
            data = checked(root, "revert", "--no-edit", oid, code="GIT_REVERT_FAILED")
            return {"commit": resolve_commit(root, "HEAD"), "reverted": oid, "output": git_text(data)}, []
        if entity:
            paths = git_paths(root, oid, entity.roots)
            record = entity.metadata(root, oid) if paths else entity.legacy_record(root, oid)
            if record is None and not paths:
                raise OperationError("UNKNOWN_ENTITY", f"{entity.label} is absent at {oid}.")
            if not paths and entity.old_files:
                paths = git_paths(root, oid, entity.old_files)
            return {"commit": oid, "entity": entity.label, "record": record, "paths": paths}, []
        return {"commit": oid, "output": git_text(checked(root, "show", "--no-ext-diff", "--no-textconv", oid))}, []
    if command == "push":
        return push(workspace, args), []
    if command == "switch":
        named_ref(root, args.branch, "heads")
        flags = ("-c", args.branch) if args.create else ("--", args.branch)
        return {"output": git_text(checked(root, "switch", *flags)), "branch": args.branch}, []
    if command == "fetch":
        remote = configured_remote(root, args.remote or workspace.remote)
        return {"output": git_text(checked(root, "fetch", remote, code="GIT_FETCH_FAILED", exit_code=4))}, []
    if command == "pull":
        return {"output": git_text(checked(root, "pull", "--ff-only", code="GIT_PULL_FAILED"))}, []
    named_ref(root, args.name, "tags")
    checked(root, "tag", "-a", "-m", args.message, "--", args.name)
    return {"tag": args.name, "commit": resolve_commit(root, f"refs/tags/{args.name}")}, []
