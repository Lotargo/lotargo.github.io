from __future__ import annotations

import os
import re
import subprocess
import unicodedata
from pathlib import Path, PurePosixPath
from typing import Callable

from ..files import relative_path
from ..workspace import OperationError, SLUG_PATTERN


def git_environment() -> dict[str, str]:
    return {
        **os.environ, "GIT_OPTIONAL_LOCKS": "0", "GIT_TERMINAL_PROMPT": "0", "GIT_NO_LAZY_FETCH": "1",
    }


def run_git(root: Path, *args: str) -> subprocess.CompletedProcess:
    try:
        return subprocess.run(
            ["git", *args], cwd=root, env=git_environment(), stdin=subprocess.DEVNULL,
            capture_output=True, timeout=30,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        raise OperationError("GIT_UNAVAILABLE", "Cannot run local Git.", exit_code=4) from exc


def git_root(directory: Path) -> Path | None:
    result = run_git(directory, "rev-parse", "--show-toplevel")
    if result.returncode:
        return None
    return Path(result.stdout.decode("utf-8").rstrip("\r\n")).resolve()


def require_git_root(directory: Path) -> Path:
    root = git_root(directory)
    if root is None:
        raise OperationError("GIT_REQUIRED", "This command requires a Git worktree.", exit_code=4)
    return root


def repository_for_remote(root: Path, remote: str) -> str | None:
    result = run_git(root, "config", "--get", f"remote.{remote}.url")
    if result.returncode:
        return None
    url = result.stdout.decode("utf-8", errors="replace").strip()
    match = re.fullmatch(
        r"(?:https://github\.com/|ssh://git@github\.com/|git@github\.com:)"
        r"([A-Za-z0-9-]+/[A-Za-z0-9_.-]+?)(?:\.git)?/?",
        url, re.IGNORECASE,
    )
    return match[1] if match else None


def entity_for_path(root: Path, path: str) -> str | None:
    content = re.match(rf"content/(articles|legacy|projects)/({SLUG_PATTERN})/", path)
    if content:
        kind = "project" if content[1] == "projects" else "article"
        return f"{kind}:{content[2]}"
    article = re.fullmatch(
        rf"blog/(?:posts/({SLUG_PATTERN})\.html|content/({SLUG_PATTERN})\.(?:[a-z]{{2}}(?:-[A-Z]{{2}})?\.md|article\.json))",
        path,
    )
    if article:
        return "article:" + (article[1] or article[2])
    asset = re.match(rf"blog/assets/({SLUG_PATTERN})/", path)
    if asset and (root / f"blog/posts/{asset[1]}.html").is_file():
        return "article:" + asset[1]
    return None


def read_status(root: Path) -> dict:
    result = run_git(root, "status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all")
    if result.returncode:
        raise OperationError("GIT_STATUS_FAILED", "Git could not read the worktree status.", exit_code=4)
    records = iter(result.stdout.decode("utf-8", errors="surrogateescape").split("\0"))
    headers = {}
    entries = []
    buckets = {key: set() for key in ("staged", "unstaged", "untracked", "conflicts")}
    other_paths = set()
    for record in records:
        if not record:
            continue
        if record.startswith("# "):
            name, _, value = record[2:].partition(" ")
            headers[name] = value
            continue
        kind = record[0]
        original = None
        if kind == "?":
            xy, path = "??", record[2:]
        else:
            fields = record.split(" ", {"1": 8, "2": 9, "u": 10}[kind])
            xy, path = fields[1], fields[-1]
            if kind == "2":
                original = next(records)
        paths = (path,) if original is None else (path, original)
        path_entities = {name: entity_for_path(root, name) for name in paths}
        entities = sorted({entity for entity in path_entities.values() if entity is not None})
        other_paths.update(name for name, entity in path_entities.items() if entity is None)
        labels = entities or [path]
        if kind == "u":
            buckets["conflicts"].update(labels)
        elif kind == "?":
            buckets["untracked"].update(labels)
        else:
            if xy[0] != ".":
                buckets["staged"].update(labels)
            if xy[1] != ".":
                buckets["unstaged"].update(labels)
        entries.append({
            "path": path, "original_path": original, "status": xy, "entities": entities,
        })
    counts = headers.get("branch.ab")
    ahead, behind = (int(value[1:]) for value in counts.split()) if counts else (None, None)
    head = headers.get("branch.oid")
    return {
        "branch": headers.get("branch.head"),
        "head": None if head == "(initial)" else head,
        "upstream": headers.get("branch.upstream"),
        "ahead": ahead,
        "behind": behind,
        **{key: sorted(values) for key, values in buckets.items()},
        "other_paths": sorted(other_paths),
        "entries": entries,
    }


def materialize_index(root: Path, target: Path, include: Callable[[str], bool]) -> str:
    result = run_git(root, "write-tree")
    if result.returncode:
        if run_git(root, "ls-files", "--unmerged", "-z").stdout:
            raise OperationError("GIT_CONFLICT", "The Git index contains unresolved conflicts.", exit_code=3)
        raise OperationError("GIT_INDEX_FAILED", "Git could not snapshot the index.", exit_code=4)
    tree = result.stdout.decode("ascii").strip()
    materialize_tree(root, target, tree, include, error_code="GIT_INDEX_FAILED")
    return tree


def materialize_tree(
    root: Path, target: Path, tree: str, include: Callable[[str], bool], *, error_code: str = "GIT_TREE_FAILED",
) -> None:
    listing = run_git(root, "ls-tree", "-r", "-z", tree)
    if listing.returncode:
        raise OperationError(error_code, "Git could not list the source tree.", exit_code=4)
    files = []
    spellings = {}
    for record in listing.stdout.decode("utf-8").split("\0"):
        if not record:
            continue
        info, _, name = record.partition("\t")
        if not include(name):
            continue
        mode, kind, oid = info.split()
        posix = PurePosixPath(name)
        # Public root files such as .nojekyll may start with a dot.
        if name != ".nojekyll":
            relative_path(name, name)
        if mode not in ("100644", "100755") or kind != "blob":
            raise OperationError("UNSAFE_PATH", "Expected a regular source file.", path=name)
        for component in (posix, *posix.parents):
            spelling = component.as_posix()
            if spellings.setdefault(unicodedata.normalize("NFC", spelling).casefold(), spelling) != spelling:
                raise OperationError("PATH_CONFLICT", "Source paths differ only in case.", path=name)
        files.append((oid, name))
    with subprocess.Popen(
        ["git", "cat-file", "--batch"], cwd=root, env=git_environment(),
        stdin=subprocess.PIPE, stdout=subprocess.PIPE,
    ) as process:
        assert process.stdin is not None and process.stdout is not None
        for oid, name in files:
            process.stdin.write(oid.encode("ascii") + b"\n")
            process.stdin.flush()
            header = process.stdout.readline().split()
            if len(header) != 3 or header[1] != b"blob":
                raise OperationError(error_code, "Could not read source file.", path=name)
            size = int(header[2])
            data = process.stdout.read(size)
            if len(data) != size or process.stdout.read(1) != b"\n":
                raise OperationError(error_code, "Incomplete source file from Git.", path=name)
            output = target / name
            output.parent.mkdir(parents=True, exist_ok=True)
            output.write_bytes(data)
