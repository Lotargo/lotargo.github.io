
from __future__ import annotations

import hashlib
import json
import re
import subprocess
import tempfile
import time
from pathlib import Path

from .adapters.github import repository_name
from .git_cli import OID, named_ref, resolve_commit
from .workspace import OperationError, SLUG_PATTERN, Workspace


RELEASE_WORKFLOW = "deploy-pages.yml"
DELIVERY_LEDGER = "content/site/telegram-deliveries.json"
RELEASE_STATUSES = {"queued", "in_progress", "success", "failure", "skipped", "unknown"}
SHA256 = re.compile(r"[a-f0-9]{64}")


def fingerprint(value) -> str:
    payload = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def direct_request(
    destination: dict, revision: str, *, action: str, body: str | None = None,
    article: dict | None = None, message_id: int | None = None,
) -> dict:
    if not OID.fullmatch(revision):
        raise ValueError("An approved request must identify its source commit.")
    if body is not None:
        if not body.strip() or "\0" in body or len(body.encode("utf-8")) > 65_000:
            raise ValueError("Expected standalone Telegram HTML within the workflow input limit.")
        if action not in ("upsert", "publish"):
            raise ValueError("Standalone Telegram HTML can only request a new message.")
        approved = {"kind": "rich", "action": "publish", "post_id": hashlib.sha256(body.encode("utf-8")).hexdigest()}
    else:
        if article is None or re.fullmatch(SLUG_PATTERN, article["slug"]) is None:
            raise ValueError("Expected a published article slug.")
        if action not in ("upsert", "publish", "edit", "replace"):
            raise ValueError("Unknown Telegram publication action.")
        if action in ("edit", "replace") and (type(message_id) is not int or message_id <= 0):
            raise ValueError("Edit and replace require a previously recorded Telegram message.")
        approved = {"kind": "article", "slug": article["slug"], "action": action,
                    "article_preview_id": article["preview_id"], "message_id": message_id}
    approval = {"version": 1, "source_commit": revision, "destination": destination, **approved}
    return {**approval, "preview_id": fingerprint(approval), **({"body": body} if body is not None else {})}


def gh(workspace: Workspace, *args: str) -> str:
    if not workspace.repository:
        raise OperationError("GITHUB_REQUIRED", "The site profile needs a GitHub repository.")
    repository_name(workspace.repository)
    try:
        result = subprocess.run(
            ["gh", *args], cwd=workspace.root, capture_output=True, encoding="utf-8", errors="replace", timeout=35,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        raise OperationError("GITHUB_UNAVAILABLE", "Cannot read GitHub Actions status.", exit_code=4) from exc
    if result.returncode:
        raise OperationError("GITHUB_UNAVAILABLE", result.stderr.strip() or "GitHub Actions is unavailable.", exit_code=4)
    return result.stdout


def exact_release_status(workspace: Workspace, commit: str) -> dict:
    repo = workspace.repository
    run_fields = "databaseId,headSha,status,conclusion,url,event,attempt"
    # The report supplies the input and installed commits when Actions ran on another head.
    runs = json.loads(gh(
        workspace, "run", "list", "--repo", repo, "--workflow", RELEASE_WORKFLOW,
        "--branch", workspace.publish_branch, "--limit", "25", "--json", run_fields,
    ))
    for run in runs:
        run_id = run.get("databaseId")
        if type(run_id) is not int or run_id < 1:
            continue
        direct = run.get("headSha") == commit and run.get("event") in ("push", "workflow_dispatch", "schedule")
        if run.get("status") != "completed":
            if direct:
                status = "in_progress" if run["status"] == "in_progress" else "queued"
                return {"status": status, "requested_commit": commit, "source_commit": commit,
                        "run_id": run_id, "run_url": run["url"]}
            continue
        with tempfile.TemporaryDirectory(prefix="lotargo-release-status-") as directory:
            attempt = run.get("attempt") or 1
            try:
                gh(workspace, "run", "download", str(run_id), "--repo", repo,
                   "--name", f"lotargo-release-{attempt}", "--dir", directory)
                report = json.loads((Path(directory) / "release.json").read_bytes())
            except (OperationError, OSError, ValueError):
                if direct and run.get("conclusion") in ("failure", "timed_out", "action_required"):
                    return {"status": "failure", "requested_commit": commit, "source_commit": commit,
                            "run_id": run_id, "run_url": run["url"]}
                continue
        if not isinstance(report, dict) or not isinstance(report.get("source_commits", []), list):
            continue
        if (
            report.get("run_id") == run_id and report.get("repository") == repo
            and report.get("branch") == workspace.publish_branch
            and report.get("status") in RELEASE_STATUSES
            and commit in (report.get("source_commit"), report.get("install_commit"), report.get("built_commit"),
                           *report.get("source_commits", []))
        ):
            return {**report, "requested_commit": commit, "run_url": run["url"]}
    imports = json.loads(gh(
        workspace, "run", "list", "--repo", repo, "--workflow", "import-article-assets.yml",
        "--branch", workspace.publish_branch, "--commit", commit, "--limit", "10", "--json", run_fields,
    ))
    for run in imports:
        if run.get("headSha") != commit:
            continue
        if run.get("status") != "completed":
            status = "in_progress" if run["status"] == "in_progress" else "queued"
        elif run.get("conclusion") in ("failure", "timed_out", "action_required"):
            status = "failure"
        else:
            status = "unknown"
        return {"status": status, "requested_commit": commit, "source_commit": commit, "phase": "import",
                "import_run_id": run["databaseId"], "import_run_url": run["url"]}
    return {"status": "unknown", "requested_commit": commit}


def deploy_status(workspace: Workspace, revision: str | None, *, watch: bool = False) -> dict:
    if not workspace.repository:
        raise OperationError("GITHUB_REQUIRED", "The site profile needs a GitHub repository.")
    named_ref(workspace.root, workspace.publish_branch, "heads")
    commit = revision if revision and OID.fullmatch(revision) else resolve_commit(workspace.root, revision or "HEAD")
    result = exact_release_status(workspace, commit)
    while watch and result["status"] in ("queued", "in_progress"):
        time.sleep(8)
        result = exact_release_status(workspace, commit)
    return result
