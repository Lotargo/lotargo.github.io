from __future__ import annotations

import base64
import json
import os
import re
import shutil
import tempfile
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path, PurePosixPath

from .adapters.git import run_git
from .files import ordinary_path, state_directory
from .workspace import OperationError, SLUG_PATTERN


@dataclass(frozen=True)
class Write:
    name: str
    before: bytes | None
    after: bytes


def revision(root: Path) -> tuple[bytes, bytes] | None:
    if shutil.which("git") is None:
        return None
    return (
        run_git(root, "rev-parse", "--verify", "HEAD").stdout,
        run_git(root, "symbolic-ref", "--quiet", "HEAD").stdout,
    )


def project_path(root: Path, name: str) -> Path:
    path = PurePosixPath(name)
    if (
        path.as_posix() != name or path.parts[:2] != ("content", "projects")
        or len(path.parts) < 4 or re.fullmatch(SLUG_PATTERN, path.parts[2]) is None
        or ".." in path.parts or "\\" in name
        or any(any(char in '<>:"|?*' or ord(char) < 32 for char in part) for part in path.parts)
        or not (path.parts[3:] == ("project.json",) or (path.parts[3] == "assets" and len(path.parts) > 4))
    ):
        raise OperationError("UNSAFE_PATH", "Expected a file owned by a project.", path=name)
    target = root.joinpath(*path.parts)
    ordinary_path(target, root)
    return target


def existing(path: Path) -> bytes | None:
    try:
        return path.read_bytes()
    except FileNotFoundError:
        return None


def replace_file(path: Path, data: bytes | None) -> None:
    if data is None:
        path.unlink()
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor, name = tempfile.mkstemp(prefix=".lotargo-", dir=path.parent)
    temporary = Path(name)
    try:
        with os.fdopen(descriptor, "wb") as stream:
            stream.write(data)
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


@contextmanager
def locked_projects(root: Path):
    state = state_directory(root)
    path = state / "projects.lock"
    ordinary_path(path, root)
    with path.open("a+b") as lock:
        try:
            if os.name == "nt":
                import msvcrt

                lock.seek(0)
                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl

                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            raise OperationError("PROJECTS_BUSY", "Another operation is using the project catalog.", exit_code=3) from exc
        yield state


def journal_entries(writes: list[Write]) -> list[dict]:
    return [
        {
            "path": item.name,
            "before": None if item.before is None else base64.b64encode(item.before).decode("ascii"),
            "after": base64.b64encode(item.after).decode("ascii"),
        }
        for item in writes
    ]


def recover(root: Path, journal: Path, *, cause: str) -> None:
    result = []
    record = json.loads(journal.read_bytes())
    for entry in reversed(record["writes"][:record["started"]]):
        path = project_path(root, entry["path"])
        before = None if entry["before"] is None else base64.b64decode(entry["before"])
        after = base64.b64decode(entry["after"])
        actual = existing(path)
        if actual == after:
            replace_file(path, before)
            result.append({"path": entry["path"], "state": "restored"})
        elif actual != before:
            result.append({"path": entry["path"], "state": "conflict"})
    report = {"cause": cause, "paths": result}
    replace_file(journal.with_name("projects-recovery.json"), json.dumps(report, indent=2).encode("utf-8") + b"\n")
    if any(item["state"] == "conflict" for item in result):
        raise OperationError(
            "PROJECT_WRITE_CONFLICT", "Recovery preserved concurrent project edits. See the project recovery report.",
            exit_code=3, path=".lotargo/projects-recovery.json",
        )
    journal.unlink()


@contextmanager
def project_snapshot(root: Path, *, recover_pending: bool = False):
    with locked_projects(root) as state:
        journal = state / "projects-journal.json"
        ordinary_path(journal, root)
        if journal.exists():
            if not recover_pending:
                raise OperationError("PROJECT_RECOVERY_NEEDED", "An interrupted project edit needs recovery.", exit_code=3)
            recover(root, journal, cause="interrupted operation")
        yield journal


def apply_writes(root: Path, writes: list[Write], expected_revision, *, dry_run: bool) -> dict:
    writes = [item for item in writes if item.before != item.after]
    reply = {"paths": [item.name for item in writes], "applied": bool(writes) and not dry_run}
    if dry_run or not writes:
        return reply
    with project_snapshot(root, recover_pending=True) as journal:
        if revision(root) != expected_revision:
            raise OperationError("SOURCE_CHANGED", "The Git revision changed during the project edit.", exit_code=3)
        for item in writes:
            if existing(project_path(root, item.name)) != item.before:
                raise OperationError("SOURCE_CHANGED", "Project files changed during the edit.", exit_code=3, path=item.name)
        entries = journal_entries(writes) if len(writes) > 1 else None
        try:
            for index, item in enumerate(writes, 1):
                target = project_path(root, item.name)
                if existing(target) != item.before:
                    raise OperationError("SOURCE_CHANGED", "Project files changed during the edit.", exit_code=3, path=item.name)
                if entries is not None:
                    replace_file(journal, json.dumps({"writes": entries, "started": index}).encode("utf-8"))
                replace_file(target, item.after)
        except BaseException as exc:
            if journal.exists():
                recover(root, journal, cause=type(exc).__name__)
            raise
        if journal.exists():
            journal.unlink()
    return reply
