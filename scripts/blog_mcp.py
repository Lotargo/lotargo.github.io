#!/usr/bin/env python3
"""Prepare and publish on Lotargo's blog and Telegram through GitHub Actions."""

from __future__ import annotations

import argparse
import base64
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
for import_root in (ROOT, ROOT / "scripts"):
    if str(import_root) not in sys.path:
        sys.path.insert(0, str(import_root))

from article_bundle import (
    MAX_FILE_SIZE, SLUG_RE, install_bundle, load_manifest, open_bundle, validate_bundle_tree,
    write_zip_file,
)
from publish_article import prepare_bundle
from lotargo.workspace import PROFILE_NAME, read_workspace
from scripts.publish_telegram_article import load_article, rich_article_payload
from scripts.telegram_preview import validate_bundle_telegram_editions


PROFILE = read_workspace(ROOT) if (ROOT / PROFILE_NAME).is_file() else None
REPOSITORY = PROFILE.repository if PROFILE else "Lotargo/lotargo.github.io"
BRANCH = PROFILE.publish_branch if PROFILE else "main"
SITE = PROFILE.base_url if PROFILE else "https://lotargo.github.io"
CHANNEL = PROFILE.telegram_channel if PROFILE else "@lotargo_blog"
TELEGRAM_ENABLED = PROFILE.telegram_enabled if PROFILE else True
RICH_WORKFLOW = "publish-telegram-rich.yml"
ARTICLE_WORKFLOW = "publish-blog-to-telegram.yml"
RUN_FIELDS = "databaseId,displayTitle,status,conclusion,url,headSha"
ARTICLE_PREVIEW_VERSION = 1
HEAD_QUERY = """
query($owner: String!, $name: String!, $ref: String!, $staged: String!, $publisher: String!) {
  repository(owner: $owner, name: $name) {
    ref(qualifiedName: $ref) { target { oid } }
    staged: object(expression: $staged) { oid }
    publisher: object(expression: $publisher) { oid }
  }
}
"""
COMMIT_QUERY = """
mutation($input: CreateCommitOnBranchInput!) {
  createCommitOnBranch(input: $input) { commit { oid url } }
}
"""


def github(*args: str, data: dict | None = None) -> str:
    if not REPOSITORY:
        raise ValueError("The workspace has no GitHub repository configured.")
    input_options = (
        {"stdin": subprocess.DEVNULL} if data is None else {"input": json.dumps(data)}
    )
    result = subprocess.run(
        ["gh", *args],
        cwd=ROOT,
        capture_output=True,
        encoding="utf-8",
        errors="replace",
        env={**os.environ, "GH_PROMPT_DISABLED": "1"},
        timeout=120,
        **input_options,
    )
    if result.returncode:
        raise RuntimeError(result.stderr.strip() or f"GitHub CLI exited with {result.returncode}")
    return result.stdout.strip()


def telegram_channel() -> str:
    if not TELEGRAM_ENABLED or not CHANNEL:
        raise ValueError("Telegram is disabled in this workspace.")
    return CHANNEL


def prepare_article(bundle: str, output: str | None = None) -> tuple[dict, bytes]:
    with tempfile.TemporaryDirectory(prefix="lotargo-article-") as temporary:
        work = Path(temporary)
        with open_bundle(Path(bundle).expanduser().resolve()) as source:
            draft = work / "bundle"
            shutil.copytree(source, draft, symlinks=True)

        validate_bundle_tree(draft)
        prepare_bundle(draft, verbose=False)
        manifest = load_manifest(draft)
        scratch = work / "preview"
        for directory in ("blog/posts", "blog/content", "blog/assets", "assets/js"):
            (scratch / directory).mkdir(parents=True)
        shutil.copyfile(ROOT / "assets/js/blog-posts.js", scratch / "assets/js/blog-posts.js")
        install_bundle(manifest, scratch)
        telegram = load_article(
            scratch, scratch / "blog/content" / f"{manifest.slug}.article.json", SITE
        )

        files = {
            draft / "article.json",
            manifest.html_path,
            *manifest.source_paths.values(),
            *(entry.source_path for entry in validate_bundle_telegram_editions(draft)),
        }
        distribution = draft / "distribution.json"
        if distribution.is_file():
            files.add(distribution)
        if manifest.assets_path is not None:
            files.update(path for path in manifest.assets_path.rglob("*") if path.is_file())
        file_hashes = {}
        archive = io.BytesIO()
        with zipfile.ZipFile(archive, "w") as zipped:
            for name, path in sorted((path.relative_to(draft).as_posix(), path) for path in files):
                content = path.read_bytes()
                write_zip_file(zipped, name, content)
                file_hashes[name] = hashlib.sha256(content).hexdigest()
        data = archive.getvalue()
        if len(data) > MAX_FILE_SIZE:
            raise ValueError("The packed article exceeds the staging file size limit")

        telegram_html = None
        telegram_cover = None
        telegram_approval = None
        channel = None
        if telegram.enabled:
            channel = telegram_channel()
            telegram_html = telegram.message_html
            if telegram.presentation == "rich-html":
                telegram_html = rich_article_payload(telegram)["html"]
            if telegram.cover_path is not None:
                telegram_cover = telegram.cover_path.name
            telegram_approval = {
                "channel": channel,
                "presentation": telegram.presentation,
                "html_sha256": hashlib.sha256(telegram_html.encode("utf-8")).hexdigest(),
                "cover_sha256": (
                    hashlib.sha256(telegram.cover_path.read_bytes()).hexdigest()
                    if telegram.cover_path is not None else None
                ),
            }
        destination = {"repository": REPOSITORY, "branch": BRANCH, "site_url": SITE}
        approval = {
            "version": ARTICLE_PREVIEW_VERSION,
            "operation": "article_publish",
            "destination": destination,
            "files": list(file_hashes.items()),
            "html_sha256": file_hashes[manifest.html_path.relative_to(draft).as_posix()],
            "telegram": telegram_approval,
        }
        approval_bytes = json.dumps(
            approval, ensure_ascii=False, sort_keys=True, separators=(",", ":")
        ).encode("utf-8")
        result = {
            "slug": manifest.slug,
            "article_url": telegram.article_url,
            **destination,
            "title": telegram.title,
            "telegram_channel": channel,
            "telegram_presentation": telegram.presentation,
            "telegram_html": telegram_html,
            "telegram_cover": telegram_cover,
            "size_bytes": len(data),
            "archive_sha256": hashlib.sha256(data).hexdigest(),
            "preview_id": hashlib.sha256(approval_bytes).hexdigest(),
        }
        if output is not None:
            preview = Path(output).expanduser().resolve()
            preview.mkdir(parents=True, exist_ok=True)
            shutil.copytree(scratch / "blog", preview / "blog", dirs_exist_ok=True)
            for directory in ("assets/css", "assets/js"):
                shutil.copytree(ROOT / directory, preview / directory, dirs_exist_ok=True)
            shutil.copyfile(scratch / "assets/js/blog-posts.js", preview / "assets/js/blog-posts.js")
            favicon = preview / "assets/img/favicon.svg"
            favicon.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / "assets/img/favicon.svg", favicon)
            result["local_preview"] = str(preview / "blog/posts" / f"{manifest.slug}.html")
        return result, data


def article_preview(bundle: str, output: str | None = None) -> dict[str, Any]:
    """Validate an article directory or archive and preview its website and Telegram editions.

    Use a local output directory to write the rendered website preview and its assets.
    """
    result, _ = prepare_article(bundle, output)
    return result


def article_publish(bundle: str, preview_id: str) -> dict[str, Any]:
    """After the user has approved publication, queue that article preview for the site and Telegram."""
    result, data = prepare_article(bundle)
    if result["preview_id"] != preview_id:
        raise ValueError(
            "PREVIEW_STALE: The article changed since preview or has a different destination. "
            "Preview the current bundle first."
        )
    slug = result["slug"]
    repository_name = result["repository"]
    if not repository_name:
        raise ValueError("The workspace has no GitHub repository configured.")
    owner, name = repository_name.split("/", 1)
    branch_name = result["branch"]
    directory = f".article-import/{slug}"
    repository = json.loads(github(
        "api", "graphql", "--input", "-",
        data={
            "query": HEAD_QUERY,
            "variables": {
                "owner": owner,
                "name": name,
                "ref": f"refs/heads/{branch_name}",
                "staged": f"{branch_name}:{directory}",
                "publisher": f"{branch_name}:scripts/blog_mcp.py",
            },
        },
    ))["data"]["repository"]
    if not repository["publisher"]:
        raise RuntimeError(f"The blog publishing integration is awaiting activation on {branch_name}")
    if repository["staged"]:
        raise RuntimeError(f"An import for {slug} is already staged. Check the import run first.")
    commit = json.loads(github(
        "api", "graphql", "--input", "-",
        data={
            "query": COMMIT_QUERY,
            "variables": {
                "input": {
                    "branch": {"repositoryNameWithOwner": repository_name, "branchName": branch_name},
                    "expectedHeadOid": repository["ref"]["target"]["oid"],
                    "message": {"headline": f"Stage article bundle: {slug}"},
                    "fileChanges": {
                        "additions": [{
                            "path": f"{directory}/bundle.zip",
                            "contents": base64.b64encode(data).decode("ascii"),
                        }],
                    },
                },
            },
        },
    ))["data"]["createCommitOnBranch"]["commit"]
    return {
        "state": "queued",
        "slug": slug,
        "preview_id": preview_id,
        "repository": repository_name,
        "branch": branch_name,
        "article_url": result["article_url"],
        "telegram_channel": result["telegram_channel"],
        "commit": commit["oid"],
        "commit_url": commit["url"],
        "runs_url": f"https://github.com/{repository_name}/actions/workflows/import-article-assets.yml",
    }


def telegram_preview(path: str) -> dict[str, Any]:
    """Preview a standalone Telegram Rich HTML file for the configured channel."""
    channel = telegram_channel()
    body = Path(path).expanduser().read_text(encoding="utf-8-sig").strip()
    if not body or "\0" in body:
        raise ValueError("Telegram HTML must be nonempty UTF-8 text")
    encoded = body.encode("utf-8")
    if len(encoded) > 65_535:
        raise ValueError("Telegram HTML exceeds the GitHub workflow input limit")
    preview_id = hashlib.sha256(encoded).hexdigest()
    return {"channel": channel, "html": body, "preview_id": preview_id}


def dispatch(workflow: str, inputs: dict) -> dict:
    output = github(
        "workflow", "run", workflow, "--repo", REPOSITORY, "--ref", BRANCH, "--json",
        data=inputs,
    )
    return {
        "state": "queued",
        "dispatch_output": output,
        "runs_url": f"https://github.com/{REPOSITORY}/actions/workflows/{workflow}",
    }


def telegram_publish(path: str, preview_id: str) -> dict[str, Any]:
    """After explicit user approval, queue the exact standalone Telegram Rich HTML preview."""
    post = telegram_preview(path)
    if post["preview_id"] != preview_id:
        raise ValueError("The Telegram post changed since preview. Preview the current file first.")
    result = dispatch(RICH_WORKFLOW, {"post_id": preview_id, "body": post["html"]})
    result["post_id"] = preview_id
    result["channel"] = post["channel"]
    return result


def telegram_article(slug: str) -> dict[str, Any]:
    """After explicit user approval, publish or update an already installed article in Telegram."""
    if not SLUG_RE.fullmatch(slug):
        raise ValueError("Invalid article slug")
    telegram_channel()
    return dispatch(ARTICLE_WORKFLOW, {"slug": slug, "dry_run": False, "force": False})


def publication_status(commit: str | None = None) -> dict[str, Any]:
    """List recent GitHub runs, or runs associated with an article staging commit."""
    options = ["--commit", commit] if commit is not None else []
    runs = github(
        "run", "list", "--repo", REPOSITORY, "--branch", BRANCH, "--limit", "15",
        "--json", RUN_FIELDS + ",workflowName", *options,
    )
    return {"runs": json.loads(runs)}


def serve() -> None:
    from mcp.server.fastmcp import FastMCP
    from mcp.types import ToolAnnotations

    mcp = FastMCP(
        "lotargo-blog",
        log_level="WARNING",
        instructions=(
            "Prepare and preview article bundles or standalone Telegram HTML before publication. "
            "Call a publishing tool only when the user explicitly approves the specific draft "
            "and its destinations. A queued result means GitHub Actions is still processing it."
        ),
    )
    for tool in (article_preview, telegram_preview, publication_status):
        # article_preview can also write a local preview if an output path is supplied.
        mcp.tool(annotations=ToolAnnotations(readOnlyHint=tool is not article_preview))(tool)
    for tool in (article_publish, telegram_publish, telegram_article):
        mcp.tool()(tool)
    mcp.run(transport="stdio")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("serve").set_defaults(handler=serve)

    preview = commands.add_parser("article-preview")
    preview.add_argument("bundle")
    preview.add_argument("--output")
    preview.set_defaults(handler=article_preview)
    publish = commands.add_parser("article-publish")
    publish.add_argument("bundle")
    publish.add_argument("preview_id")
    publish.set_defaults(handler=article_publish)

    preview = commands.add_parser("telegram-preview")
    preview.add_argument("path")
    preview.set_defaults(handler=telegram_preview)
    publish = commands.add_parser("telegram-publish")
    publish.add_argument("path")
    publish.add_argument("preview_id")
    publish.set_defaults(handler=telegram_publish)

    article = commands.add_parser("telegram-article")
    article.add_argument("slug")
    article.set_defaults(handler=telegram_article)
    status = commands.add_parser("status")
    status.add_argument("--commit")
    status.set_defaults(handler=publication_status)

    options = vars(parser.parse_args())
    handler = options.pop("handler")
    options.pop("command")
    try:
        result = handler(**options)
    except (OSError, RuntimeError, ValueError, subprocess.SubprocessError) as exc:
        print(f"lotargo-blog: {exc}", file=sys.stderr)
        return 2
    if result is not None:
        sys.stdout.reconfigure(encoding="utf-8")
        print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
