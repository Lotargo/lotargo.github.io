
"""Install explicitly approved bundles and resolve Pages release revisions."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

from article_bundle import SLUG_RE
from article_source import import_bundle
from delivery_inputs import approved_bundle, installed_article

from lotargo.build import build
from lotargo.files import ordinary_path, state_directory, unique_fields
from lotargo.git_cli import OID, blob, checked, git_text, resolve_commit
from lotargo.projects import json_bytes
from lotargo.workspace import OperationError, read_workspace


def json_file(path: Path) -> dict:
    data = json.loads(path.read_bytes(), object_pairs_hook=unique_fields)
    if not isinstance(data, dict):
        raise ValueError(f"{path.name} must contain a JSON object.")
    return data


def write_report(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(json_bytes(data))


def push_branch(root: Path, branch: str) -> None:
    checked(root, "push", "--porcelain", "origin", f"HEAD:refs/heads/{branch}", code="GIT_PUSH_REJECTED")


def bot_commit(root: Path, message: str) -> str:
    checked(
        root, "-c", "user.name=github-actions[bot]",
        "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com",
        "-c", "commit.gpgsign=false", "commit", "-m", message,
    )
    return resolve_commit(root, "HEAD")


def within_branch(root: Path, commit: str, tip: str) -> None:
    if not OID.fullmatch(commit) or resolve_commit(root, commit) != commit:
        raise ValueError("The workflow needs a full, available commit SHA.")
    checked(root, "merge-base", "--is-ancestor", commit, tip, code="STALE_RELEASE")


def import_queued(root: Path, trigger: str) -> dict:
    workspace = read_workspace(root)
    tip = resolve_commit(root, "HEAD")
    within_branch(root, trigger, tip)
    receipt = f"content/site/import-receipts/{trigger}.json"
    provenance = {
        "version": 1, "repository": workspace.repository, "branch": workspace.publish_branch,
        "trigger_commit": trigger,
    }
    prior = blob(root, tip, receipt)
    if prior is not None:
        record = json.loads(prior)
        if any(record.get(field) != value for field, value in provenance.items()):
            raise ValueError("The installed import receipt differs from this request.")
        install = git_text(checked(
            root, "--literal-pathspecs", "log", "-1", "--format=%H", tip, "--", receipt,
        )).strip()
        within_branch(root, trigger, install)
        return {**record, "install_commit": install}
    queue = root / ".article-import"
    ordinary_path(queue, root)
    requests = []
    state = state_directory(root)
    with tempfile.TemporaryDirectory(prefix="approved-import-", dir=state) as directory:
        work = Path(directory).resolve()
        pending = []
        for folder in sorted(queue.iterdir()) if queue.is_dir() else ():
            if folder.name == "README.md":
                continue
            ordinary_path(folder, root)
            if not folder.is_dir() or not SLUG_RE.fullmatch(folder.name):
                raise ValueError(f"Unexpected article queue entry {folder.name!r}.")
            path = folder / "request.json"
            if sorted(child.name for child in folder.iterdir()) != ["bundle.zip", "request.json"]:
                raise ValueError(f"PREVIEW_STALE: {folder.name} requires a new preview and an approved request.")
            ordinary_path(path, root)
            ordinary_path(folder / "bundle.zip", root)
            request = json_file(path)
            if request.get("slug") != folder.name:
                raise ValueError("The queue directory and approved article slug differ.")
            relative = path.relative_to(root).as_posix()
            source = git_text(checked(
                root, "--literal-pathspecs", "log", "-1", "--format=%H", tip, "--", relative,
            )).strip()
            archive = approved_bundle(root, request, source, work)
            if hashlib.sha256((folder / "bundle.zip").read_bytes()).hexdigest() != request["archive_sha256"]:
                raise ValueError("PREVIEW_STALE: The archive was changed after approval.")
            pending.append((folder, archive))
            requests.append({"source_commit": source, "request": request})
        for _, archive in pending:
            import_bundle(workspace, archive, update=True, published=True)
        if pending:
            report = build(workspace)
            for record in requests:
                request = record["request"]
                name = f"blog/posts/{request['slug']}.html"
                if report["files"].get(name) != request["html_sha256"]:
                    raise ValueError(f"PREVIEW_STALE: The installed page {name} differs from the approved HTML.")
            for folder, _ in pending:
                shutil.rmtree(folder)
            ordinary_path(root / receipt, root)
            write_report(root / receipt, {**provenance, "requests": requests})
            checked(root, "add", "-A", "--", "content/articles", ".article-import", receipt)
            install = bot_commit(root, "Install approved article sources")
            for record in requests:
                request = record["request"]
                inspection = work / request["slug"]
                inspection.mkdir()
                preview, _ = installed_article(root, install, request["slug"], inspection)
                if preview["preview_id"] != request["preview_id"]:
                    raise ValueError("PREVIEW_STALE: The committed article bytes differ from the approved package.")
            push_branch(root, workspace.publish_branch)
        else:
            install = None
    return {
        **provenance, "install_commit": install, "requests": requests,
    }


def release_context(
    root: Path, event_sha: str, import_report: dict | None = None, import_trigger: str | None = None,
) -> dict:
    workspace = read_workspace(root)
    install = None
    sources = []
    approval_pages = {}
    if import_report is not None:
        if (
            import_report.get("version") != 1
            or import_report.get("repository") != workspace.repository
            or import_report.get("branch") != workspace.publish_branch
            or import_report.get("trigger_commit") != import_trigger
        ):
            raise ValueError("The import report does not match the triggering workflow.")
        install = import_report["install_commit"]
        requests = import_report["requests"]
        if bool(install) != bool(requests):
            raise ValueError("The import report has inconsistent installation provenance.")
        sources = list(dict.fromkeys(item["source_commit"] for item in requests))
        approval_pages = {
            f"blog/posts/{item['request']['slug']}.html": item["request"]["html_sha256"] for item in requests
        }
    tip = resolve_commit(root, f"refs/remotes/origin/{workspace.publish_branch}")
    built = install if import_report is not None else event_sha
    if built:
        within_branch(root, built, tip)
        for source in sources:
            within_branch(root, source, built)
    return {
        "repository": workspace.repository, "branch": workspace.publish_branch,
        "source_commit": sources[0] if sources else (import_trigger or event_sha), "source_commits": sources,
        "install_commit": install, "built_commit": built, "ready": bool(built and built == tip),
        "approval_pages": approval_pages,
    }


def publish_output(context: dict) -> None:
    path = os.environ.get("GITHUB_OUTPUT")
    if path:
        fields = {"commit": context["built_commit"] or "", "ready": str(context["ready"]).lower(),
                  "context": json.dumps(context, ensure_ascii=True, separators=(",", ":"))}
        with Path(path).open("a", encoding="utf-8", newline="\n") as stream:
            for key, value in fields.items():
                stream.write(f"{key}={value}\n")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    importer = commands.add_parser("import")
    importer.add_argument("--trigger", required=True)
    importer.add_argument("--report", type=Path, required=True)
    select = commands.add_parser("select")
    select.add_argument("--sha", required=True)
    select.add_argument("--report", type=Path, required=True)
    select.add_argument("--import-report", type=Path)
    select.add_argument("--import-trigger")
    assembly = commands.add_parser("assemble")
    assembly.add_argument("--context", type=Path, required=True)
    assembly.add_argument("--report", type=Path, required=True)
    args = parser.parse_args()
    root = Path.cwd().resolve()
    try:
        if args.action == "import":
            data = import_queued(root, args.trigger)
        elif args.action == "select":
            data = release_context(root, args.sha, json_file(args.import_report) if args.import_report else None,
                                   args.import_trigger)
            publish_output(data)
        else:
            context = json_file(args.context)
            workspace = read_workspace(root)
            if resolve_commit(root, "HEAD") != context["built_commit"]:
                raise ValueError("The checked-out SHA differs from the release plan.")
            data = build(workspace)
            if data["source_dirty"]:
                raise ValueError("Pages releases require a clean source checkout.")
            for name, digest in context["approval_pages"].items():
                if data["files"].get(name) != digest:
                    raise ValueError("A published article no longer matches the approved HTML.")
            data.update(context, base_url=workspace.base_url, engagement=workspace.engagement)
            if output := os.environ.get("GITHUB_OUTPUT"):
                with Path(output).open("a", encoding="utf-8", newline="\n") as stream:
                    stream.write(f"engagement={str(workspace.engagement).lower()}\n")
        write_report(args.report, data)
    except (OSError, OperationError, RuntimeError, ValueError, KeyError) as exc:
        print(f"lotargo-release: {exc}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
