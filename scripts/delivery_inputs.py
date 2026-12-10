
"""Recreate approved inputs from Git objects at the requested revision."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

from article_bundle import SLUG_RE
from article_source import pack_bundle

from lotargo.adapters.git import materialize_tree
from lotargo.articles import ARTICLES, ARTICLE_TEMPLATE, PUBLICATIONS
from lotargo.catalog import ARTICLE_SCHEMA
from lotargo.git_cli import OID, blob
from lotargo.workspace import PROFILE_NAME, read_workspace


def installed_article(root: Path, commit: str, slug: str, work: Path, *, output: Path | None = None) -> tuple[dict, dict]:
    from blog_mcp import prepare_article

    if not OID.fullmatch(commit) or not SLUG_RE.fullmatch(slug):
        raise ValueError("The article request has an invalid source commit or slug.")
    target = work.resolve() / "revision"
    prefix = f"{ARTICLES}/{slug}/"
    materialize_tree(
        root, target, commit, lambda name: name in {PROFILE_NAME, ARTICLE_SCHEMA, ARTICLE_TEMPLATE, PUBLICATIONS}
        or name.startswith(prefix),
    )
    entry = json.loads((target / prefix / "entry.json").read_bytes())
    if entry["state"] != "published":
        raise ValueError("Telegram delivery requires a published article at the approved revision.")
    profile = read_workspace(target)
    archive = work / "article.zip"
    pack_bundle(profile, slug, archive)
    result, _ = prepare_article(str(archive), str(output) if output else None, profile=profile)
    state = target / PUBLICATIONS
    prior = json.loads(state.read_bytes())["posts"].get(slug, {}) if state.is_file() else {}
    return result, prior


def approved_bundle(root: Path, request: dict, commit: str, work: Path, *, output: Path | None = None) -> Path:
    from blog_mcp import bundle_request, prepare_article

    slug = request.get("slug")
    if not isinstance(slug, str) or not SLUG_RE.fullmatch(slug) or not OID.fullmatch(commit):
        raise ValueError("The bundle approval has an invalid source commit or slug.")
    prefix = f".article-import/{slug}"
    raw = blob(root, commit, f"{prefix}/request.json")
    bundle = blob(root, commit, f"{prefix}/bundle.zip")
    if raw is None or bundle is None or json.loads(raw) != request:
        raise ValueError("PREVIEW_STALE: The approved bundle request is absent from the source commit.")
    if hashlib.sha256(bundle).hexdigest() != request.get("archive_sha256"):
        raise ValueError("PREVIEW_STALE: The queued archive changed.")
    path = work / f"{slug}.zip"
    path.write_bytes(bundle)
    result, _ = prepare_article(str(path), str(output) if output else None, profile=read_workspace(root))
    if bundle_request(result) != request:
        raise ValueError("PREVIEW_STALE: The archive, renderer or destinations differ from approval.")
    return path
