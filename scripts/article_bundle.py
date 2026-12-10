#!/usr/bin/env python3
"""Validate, pack, and install article bundles for lotargo.github.io.

Supported inputs:
- expanded bundle directory;
- .zip;
- .tar.gz / .tgz;
- .b64 containing a base64-encoded ZIP or TAR.GZ archive.

The installed site remains plain static HTML, Markdown, and binary assets.
"""

from __future__ import annotations

import argparse
import base64
import json
import re
import shutil
import sys
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "src") not in sys.path:
    sys.path.insert(0, str(ROOT / "src"))
from lotargo import bundles
from lotargo.bundles import (
    ALLOWED_ASSET_SUFFIXES, IMAGE_ASSET_SUFFIXES, MAX_FILE_SIZE, MAX_TOTAL_SIZE, SLUG_RE,
    SUPPORTED_ARCHIVES, BundleError, BundleManifest, TemporaryBundle, archive_directory,
    bundle_preview_image, bundle_tree_entries, decode_base64_archive, ensure_inside, extract_archive_bytes,
    fail, normalize_bundle_root, open_bundle, portable_path, safe_relative_path, safe_tar_members,
    safe_zip_members, validate_bundle_tree, validate_html, validate_tree, write_zip_file,
)


def manifest_schema_validator():
    return bundles.manifest_schema_validator(ROOT / "schemas/article-bundle.schema.json")


def validate_manifest_schema(raw: Any) -> None:
    bundles.validate_manifest_schema(raw, ROOT / "schemas/article-bundle.schema.json")


def read_bundle_manifest(bundle_root: Path) -> dict[str, Any]:
    return bundles.read_bundle_manifest(bundle_root, ROOT / "schemas/article-bundle.schema.json")


def load_manifest(bundle_root: Path) -> BundleManifest:
    return bundles.load_manifest(bundle_root, ROOT / "schemas/article-bundle.schema.json")


def build_post_entry(manifest: BundleManifest) -> dict[str, Any]:
    post = manifest.raw["post"]
    entry: dict[str, Any] = {
        "slug": manifest.slug,
        "date": manifest.raw["date"],
        "href": f"./{manifest.slug}.html",
        "url": f"./blog/posts/{manifest.slug}.html",
        "type": post["type"],
        "title": post["title"],
        "shortTitle": post["shortTitle"],
        "description": post["description"],
    }
    image = bundle_preview_image(manifest)
    if image:
        entry["image"] = image
    for field in ("notificationId", "notificationTitle", "notificationText", "notify"):
        if field in post:
            entry[field] = post[field]
    entry.setdefault("notify", False)
    return entry


def split_post_objects(array_body: str) -> list[str]:
    objects: list[str] = []
    depth = 0
    start: int | None = None
    quote: str | None = None
    escaped = False
    line_comment = False
    block_comment = False
    i = 0

    while i < len(array_body):
        char = array_body[i]
        next_char = array_body[i + 1] if i + 1 < len(array_body) else ""

        if line_comment:
            if char == "\n":
                line_comment = False
            i += 1
            continue
        if block_comment:
            if char == "*" and next_char == "/":
                block_comment = False
                i += 2
            else:
                i += 1
            continue
        if quote:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == quote:
                quote = None
            i += 1
            continue
        if char in ("'", '"', "`"):
            quote = char
            i += 1
            continue
        if char == "/" and next_char == "/":
            line_comment = True
            i += 2
            continue
        if char == "/" and next_char == "*":
            block_comment = True
            i += 2
            continue
        if char == "{":
            if depth == 0:
                start = i
            depth += 1
        elif char == "}":
            depth -= 1
            if depth < 0:
                fail("Malformed BLOG_POSTS array")
            if depth == 0 and start is not None:
                objects.append(array_body[start:i + 1].strip())
                start = None
        i += 1

    if depth != 0:
        fail("Malformed BLOG_POSTS array")
    return objects


def object_slug(js_object: str) -> str | None:
    match = re.search(r"(?:^|[,\s])(?:slug|\"slug\")\s*:\s*['\"]([^'\"]+)['\"]", js_object)
    return match.group(1) if match else None


def update_blog_manifest(path: Path, entry: dict[str, Any]) -> None:
    text = path.read_text(encoding="utf-8")
    marker = "window.BLOG_POSTS = ["
    start = text.find(marker)
    if start < 0:
        fail("Cannot find window.BLOG_POSTS in assets/js/blog-posts.js")
    body_start = start + len(marker)
    end = text.find("\n];", body_start)
    if end < 0:
        fail("Cannot find the end of window.BLOG_POSTS")

    objects = split_post_objects(text[body_start:end])
    rendered = json.dumps(entry, ensure_ascii=False, indent=2)
    rendered = "\n".join("  " + line for line in rendered.splitlines())

    replaced = False
    for index, current in enumerate(objects):
        if object_slug(current) == entry["slug"]:
            objects[index] = rendered.strip()
            replaced = True
            break
    if not replaced:
        objects.append(rendered.strip())

    new_body = "\n  " + ",\n  ".join(objects) + "\n"
    path.write_text(text[:body_start] + new_body + text[end:], encoding="utf-8")


def install_bundle(manifest: BundleManifest, repository_root: Path) -> None:
    repository_root = repository_root.resolve()
    posts_dir = repository_root / "blog" / "posts"
    content_dir = repository_root / "blog" / "content"
    assets_root = repository_root / "blog" / "assets"
    posts_manifest = repository_root / "assets" / "js" / "blog-posts.js"

    for required in (posts_dir, content_dir, assets_root, posts_manifest.parent):
        if not required.exists():
            fail(f"Repository structure is missing: {required}")

    shutil.copy2(manifest.html_path, posts_dir / f"{manifest.slug}.html")

    for old_source in content_dir.glob(f"{manifest.slug}.*.md"):
        old_source.unlink()
    for language, source_path in manifest.source_paths.items():
        shutil.copy2(source_path, content_dir / f"{manifest.slug}.{language}.md")

    installed_manifest = content_dir / f"{manifest.slug}.article.json"
    installed_manifest.write_text(
        json.dumps(manifest.raw, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    destination_assets = assets_root / manifest.slug
    if destination_assets.exists():
        shutil.rmtree(destination_assets)
    if manifest.assets_path:
        shutil.copytree(manifest.assets_path, destination_assets)

    update_blog_manifest(posts_manifest, build_post_entry(manifest))


def validate_command(args: argparse.Namespace) -> None:
    with open_bundle(args.bundle) as root:
        manifest = load_manifest(root)
        print(f"Valid article bundle: {manifest.slug}")


def install_command(args: argparse.Namespace) -> None:
    with open_bundle(args.bundle) as root:
        manifest = load_manifest(root)
        install_bundle(manifest, args.root)
        print(f"Installed article bundle: {manifest.slug}")


def pack_command(args: argparse.Namespace) -> None:
    source = args.bundle_dir.resolve()
    manifest = load_manifest(source)
    archive_format = args.archive_format
    data = archive_directory(source, archive_format)

    output = args.output.resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    if args.transport == "b64":
        output.write_text(base64.b64encode(data).decode("ascii") + "\n", encoding="ascii")
    else:
        output.write_bytes(data)
    print(f"Packed {manifest.slug}: {output}")


def discover_staged_bundle(directory: Path) -> Path | None:
    candidates = [
        directory / "bundle.zip",
        directory / "bundle.tar.gz",
        directory / "bundle.tgz",
        directory / "bundle.b64",
    ]
    existing = [path for path in candidates if path.is_file()]
    if len(existing) > 1:
        fail(f"Only one bundle transport is allowed in {directory}")
    if existing:
        return existing[0]
    if (directory / "READY").is_file() and (directory / "article.json").is_file():
        return directory
    return None


def import_staged_command(args: argparse.Namespace) -> None:
    staging_root = args.staging_root.resolve()
    if not staging_root.exists():
        if args.allow_empty:
            print(f"No staging directory: {staging_root}")
            return
        fail(f"Staging directory does not exist: {staging_root}")

    imported = 0
    for directory in sorted(path for path in staging_root.iterdir() if path.is_dir()):
        bundle = discover_staged_bundle(directory)
        if bundle is None:
            continue
        with open_bundle(bundle) as root:
            manifest = load_manifest(root)
            if manifest.slug != directory.name:
                fail(
                    f"Staging directory {directory.name} does not match bundle slug {manifest.slug}"
                )
            install_bundle(manifest, args.root)
            imported += 1
        shutil.rmtree(directory)
        print(f"Imported staged article: {manifest.slug}")

    if imported == 0 and not args.allow_empty:
        fail(f"No ready article bundles found in {staging_root}")
    print(f"Imported {imported} article bundle(s)")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    subparsers = parser.add_subparsers(dest="command", required=True)

    validate = subparsers.add_parser("validate", help="Validate a directory or archive")
    validate.add_argument("bundle", type=Path)
    validate.set_defaults(func=validate_command)

    install = subparsers.add_parser("install", help="Install a bundle into a repository checkout")
    install.add_argument("bundle", type=Path)
    install.add_argument("--root", type=Path, default=Path.cwd())
    install.set_defaults(func=install_command)

    pack = subparsers.add_parser("pack", help="Pack an expanded bundle")
    pack.add_argument("bundle_dir", type=Path)
    pack.add_argument("--archive-format", choices=("zip", "tar.gz"), default="zip")
    pack.add_argument("--transport", choices=("binary", "b64"), default="binary")
    pack.add_argument("--output", type=Path, required=True)
    pack.set_defaults(func=pack_command)

    staged = subparsers.add_parser("import-staged", help="Import all ready bundles in a staging root")
    staged.add_argument("staging_root", type=Path)
    staged.add_argument("--root", type=Path, default=Path.cwd())
    staged.add_argument("--allow-empty", action="store_true")
    staged.set_defaults(func=import_staged_command)

    return parser


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    try:
        args.func(args)
        return 0
    except BundleError as exc:
        print(f"article-bundle: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
