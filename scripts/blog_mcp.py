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

from article_bundle import MAX_FILE_SIZE, SLUG_RE, install_bundle, load_manifest, open_bundle
from publish_article import prepare_bundle
from scripts.publish_telegram_article import load_article, rich_article_payload
from scripts.telegram_preview import validate_bundle_telegram_editions


REPOSITORY = "Lotargo/lotargo.github.io"
BRANCH = "main"
SITE = "https://lotargo.github.io"
CHANNEL = "@lotargo_blog"
RICH_WORKFLOW = "publish-telegram-rich.yml"
ARTICLE_WORKFLOW = "publish-blog-to-telegram.yml"
RUN_FIELDS = "databaseId,displayTitle,status,conclusion,url,headSha"
HEAD_QUERY = """
query($ref: String!, $staged: String!, $publisher: String!) {
  repository(owner: "Lotargo", name: "lotargo.github.io") {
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


def prepare_article(bundle: str, output: str | None = None) -> tuple[dict, bytes]:
    with tempfile.TemporaryDirectory(prefix="lotargo-article-") as temporary:
        work = Path(temporary)
        with open_bundle(Path(bundle).expanduser().resolve()) as source:
            if any(path.is_symlink() for path in source.rglob("*")):
                raise ValueError("The article bundle contains symbolic links")
            draft = work / "bundle"
            shutil.copytree(source, draft)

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
        archive = io.BytesIO()
        with zipfile.ZipFile(archive, "w") as zipped:
            for path in sorted(files):
                # The default ZipInfo timestamp keeps approval IDs stable over time.
                entry = zipfile.ZipInfo(path.relative_to(draft).as_posix())
                zipped.writestr(
                    entry, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED
                )
        data = archive.getvalue()
        if len(data) > MAX_FILE_SIZE:
            raise ValueError("The packed article exceeds the staging file size limit")

        telegram_html = telegram.message_html
        if telegram.presentation == "rich-html":
            telegram_html = rich_article_payload(telegram)["html"]
        result = {
            "slug": manifest.slug,
            "article_url": telegram.article_url,
            "title": telegram.title,
            "telegram_channel": CHANNEL if telegram.enabled else None,
            "telegram_presentation": telegram.presentation,
            "telegram_html": telegram_html if telegram.enabled else None,
            "telegram_cover": (
                telegram.cover_path.name if telegram.enabled and telegram.cover_path else None
            ),
            "size_bytes": len(data),
            "preview_id": hashlib.sha256(data).hexdigest(),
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
        raise ValueError("The article changed since preview. Preview the current bundle first.")
    slug = result["slug"]
    directory = f".article-import/{slug}"
    branch = f"refs/heads/{BRANCH}"
    repository = json.loads(github(
        "api", "graphql", "--input", "-",
        data={
            "query": HEAD_QUERY,
            "variables": {
                "ref": branch,
                "staged": f"{BRANCH}:{directory}",
                "publisher": f"{BRANCH}:scripts/blog_mcp.py",
            },
        },
    ))["data"]["repository"]
    if not repository["publisher"]:
        raise RuntimeError("The blog publishing integration is awaiting activation on GitHub main")
    if repository["staged"]:
        raise RuntimeError(f"An import for {slug} is already staged. Check the import run first.")
    commit = json.loads(github(
        "api", "graphql", "--input", "-",
        data={
            "query": COMMIT_QUERY,
            "variables": {
                "input": {
                    "branch": {"repositoryNameWithOwner": REPOSITORY, "branchName": BRANCH},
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
        "article_url": result["article_url"],
        "telegram_channel": result["telegram_channel"],
        "commit": commit["oid"],
        "commit_url": commit["url"],
        "runs_url": f"https://github.com/{REPOSITORY}/actions/workflows/import-article-assets.yml",
    }


def telegram_preview(path: str) -> dict[str, Any]:
    """Preview a standalone Telegram Rich HTML file for @lotargo_blog."""
    body = Path(path).expanduser().read_text(encoding="utf-8-sig").strip()
    if not body or "\0" in body:
        raise ValueError("Telegram HTML must be nonempty UTF-8 text")
    encoded = body.encode("utf-8")
    if len(encoded) > 65_535:
        raise ValueError("Telegram HTML exceeds the GitHub workflow input limit")
    preview_id = hashlib.sha256(encoded).hexdigest()
    return {"channel": CHANNEL, "html": body, "preview_id": preview_id}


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
    result["channel"] = CHANNEL
    return result


def telegram_article(slug: str) -> dict[str, Any]:
    """After explicit user approval, publish or update an already installed article in Telegram."""
    if not SLUG_RE.fullmatch(slug):
        raise ValueError("Invalid article slug")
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
