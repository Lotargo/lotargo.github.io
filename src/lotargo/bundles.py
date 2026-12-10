"""Read and pack Article Bundle v1 transport files."""

from __future__ import annotations

import base64
import io
import json
import ntpath
import re
import shutil
import tarfile
import tempfile
import unicodedata
import zipfile
from dataclasses import dataclass
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath, PureWindowsPath
from typing import Any, Iterable
from urllib.parse import unquote, urlsplit

from .files import unique_fields
from .manifest import check_article_manifest, schema_validator
from .telegram_editions import validate_bundle_telegram_editions


SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
SUPPORTED_ARCHIVES = (".zip", ".tar.gz", ".tgz", ".b64")
MAX_FILE_SIZE = 95 * 1024 * 1024
MAX_TOTAL_SIZE = 500 * 1024 * 1024
IMAGE_ASSET_SUFFIXES = {".avif", ".webp", ".png", ".jpg", ".jpeg", ".gif", ".svg"}
ALLOWED_ASSET_SUFFIXES = IMAGE_ASSET_SUFFIXES | {
    ".mp4", ".webm", ".mp3", ".ogg", ".wav", ".json", ".txt", ".csv", ".md",
}
is_windows_reserved = getattr(ntpath, "isreserved", lambda name: PureWindowsPath(name).is_reserved())


class BundleError(RuntimeError):
    pass


@dataclass(frozen=True)
class BundleManifest:
    raw: dict[str, Any]
    root: Path
    slug: str
    html_path: Path
    source_paths: dict[str, Path]
    assets_path: Path | None


class TemporaryBundle:
    def __init__(self, path: Path, temporary: tempfile.TemporaryDirectory[str] | None = None):
        self.path = path
        self.temporary = temporary

    def __enter__(self) -> Path:
        return self.path

    def __exit__(self, exc_type, exc, traceback) -> None:
        if self.temporary is not None:
            self.temporary.cleanup()


def fail(message: str) -> "NoReturn":
    raise BundleError(message)


def portable_path(value: str, field: str, *, allow_root: bool = False) -> PurePosixPath:
    path = PurePosixPath(value)
    if path.is_absolute() or (not path.parts and not allow_root):
        fail(f"{field} must be a safe relative path: {value}")
    for part in path.parts:
        if (
            part == ".."
            or part.endswith((".", " "))
            or any(char in '<>:"|?*\\' or ord(char) < 32 for char in part)
            or is_windows_reserved(part)
        ):
            fail(f"{field} must be a safe relative path: {value}")
    return path


def safe_relative_path(value: str, field: str) -> Path:
    return Path(*portable_path(Path(value).as_posix(), field).parts)


def ensure_inside(root: Path, candidate: Path) -> Path:
    resolved_root = root.resolve()
    resolved_candidate = candidate.resolve()
    if resolved_candidate != resolved_root and resolved_root not in resolved_candidate.parents:
        fail(f"Path escapes bundle root: {candidate}")
    return resolved_candidate


def decode_base64_archive(path: Path) -> bytes:
    compact = re.sub(rb"\s+", b"", path.read_bytes())
    try:
        return base64.b64decode(compact, validate=True)
    except Exception as exc:  # noqa: BLE001
        fail(f"Invalid base64 bundle {path}: {exc}")


def validate_tree(
    entries: Iterable[tuple[str, bool, int]], root: Path | None = None,
) -> None:
    members: set[str] = set()
    paths: dict[str, tuple[str, bool]] = {}
    total_size = 0
    for name, directory, size in entries:
        path = portable_path(name, "Bundle entry", allow_root=directory)
        logical_path = path.as_posix()
        if logical_path in members:
            fail(f"Duplicate bundle entry: {name}")
        members.add(logical_path)
        if root is not None:
            ensure_inside(root, root / Path(*path.parts))
        for parent in (*reversed(path.parents), path):
            if not parent.parts:
                continue
            spelling = parent.as_posix()
            key = unicodedata.normalize("NFC", spelling).casefold()
            entry = (spelling, parent != path or directory)
            previous = paths.setdefault(key, entry)
            if previous != entry:
                fail(f"Conflicting bundle paths: {previous[0]} and {spelling}")

        if not 0 <= size <= MAX_FILE_SIZE:
            fail(f"File exceeds GitHub's practical size limit: {name}")
        total_size += size
        if total_size > MAX_TOTAL_SIZE:
            fail("Bundle is larger than the configured 500 MiB limit")


def safe_tar_members(archive: tarfile.TarFile, destination: Path) -> Iterable[tarfile.TarInfo]:
    members = archive.getmembers()
    for member in members:
        if not (member.isfile() or member.isdir()):
            fail(f"Only regular files and directories are allowed in TAR: {member.name}")
    validate_tree(
        ((member.name, member.isdir(), member.size) for member in members), destination,
    )
    return members


def safe_zip_members(archive: zipfile.ZipFile, destination: Path) -> Iterable[zipfile.ZipInfo]:
    members = archive.infolist()
    for member in members:
        mode = (member.external_attr >> 16) & 0o170000
        if mode not in (0, 0o100000, 0o040000):
            fail(f"Only regular files and directories are allowed in ZIP: {member.filename}")
    validate_tree(
        ((member.orig_filename, member.is_dir(), member.file_size) for member in members),
        destination,
    )
    return members


def extract_archive_bytes(data: bytes, destination: Path) -> None:
    stream = io.BytesIO(data)
    if zipfile.is_zipfile(stream):
        stream.seek(0)
        with zipfile.ZipFile(stream) as archive:
            members = safe_zip_members(archive, destination)
            archive.extractall(destination, members=members)
        return

    stream.seek(0)
    try:
        with tarfile.open(fileobj=stream, mode="r:*") as archive:
            members = safe_tar_members(archive, destination)
            archive.extractall(destination, members=members, filter="data")
        return
    except tarfile.TarError as exc:
        fail(f"Unsupported or damaged archive: {exc}")


def open_bundle(input_path: Path) -> TemporaryBundle:
    input_path = input_path.resolve()
    if input_path.is_dir():
        validate_bundle_tree(input_path)
        return TemporaryBundle(input_path)
    if not input_path.is_file():
        fail(f"Bundle does not exist: {input_path}")

    temporary = tempfile.TemporaryDirectory(prefix="article-bundle-")
    destination = Path(temporary.name)
    lower_name = input_path.name.lower()

    try:
        if lower_name.endswith(".b64"):
            data = decode_base64_archive(input_path)
        else:
            data = input_path.read_bytes()
        extract_archive_bytes(data, destination)
        root = normalize_bundle_root(destination)
    except BaseException:
        temporary.cleanup()
        raise
    return TemporaryBundle(root, temporary)


def normalize_bundle_root(root: Path) -> Path:
    if (root / "article.json").is_file():
        return root
    children = [path for path in root.iterdir() if path.name != "__MACOSX"]
    directories = [path for path in children if path.is_dir()]
    files = [path for path in children if path.is_file()]
    if len(directories) == 1 and not files and (directories[0] / "article.json").is_file():
        return directories[0]
    return root


def manifest_schema_validator(schema_path: Path):
    try:
        return schema_validator(schema_path)
    except ImportError as exc:
        raise BundleError("Install requirements-publishing.txt to validate Article Bundle v1") from exc


def validate_manifest_schema(raw: Any, schema_path: Path) -> None:
    try:
        check_article_manifest(raw, manifest_schema_validator(schema_path))
    except ValueError as exc:
        fail(str(exc))


def read_bundle_manifest(bundle_root: Path, schema_path: Path) -> dict[str, Any]:
    manifest_path = bundle_root / "article.json"
    if not manifest_path.is_file():
        fail("Bundle must contain article.json at its root")

    try:
        raw = json.loads(manifest_path.read_text(encoding="utf-8"), object_pairs_hook=unique_fields)
    except (OSError, ValueError) as exc:
        fail(f"Cannot read article.json: {exc}")
    validate_manifest_schema(raw, schema_path)
    return raw


def load_manifest(bundle_root: Path, schema_path: Path, *, require_installed_html: bool = True) -> BundleManifest:
    validate_bundle_tree(bundle_root)
    raw = read_bundle_manifest(bundle_root, schema_path)
    slug = raw["slug"]
    if not SLUG_RE.fullmatch(slug):
        fail("slug must use lowercase kebab-case")

    html_rel = safe_relative_path(raw.get("html", "article.html"), "html")
    html_path = ensure_inside(bundle_root, bundle_root / html_rel)
    if html_path.suffix.lower() != ".html" or (html_path.exists() and not html_path.is_file()):
        fail(f"Invalid rendered HTML path: {html_rel}")
    if require_installed_html and not html_path.is_file():
        fail(f"Rendered HTML is missing: {html_rel}")

    source_paths: dict[str, Path] = {}
    for language, value in raw["sources"].items():
        source_rel = safe_relative_path(value, f"sources.{language}")
        source_path = ensure_inside(bundle_root, bundle_root / source_rel)
        if not source_path.is_file() or source_path.suffix.lower() != ".md":
            fail(f"Markdown source is missing for {language}: {source_rel}")
        source_paths[language] = source_path

    assets_path: Path | None = None
    assets_value = raw.get("assets", "assets")
    if assets_value is not None:
        assets_rel = safe_relative_path(assets_value, "assets")
        candidate = ensure_inside(bundle_root, bundle_root / assets_rel)
        if candidate.exists() and not candidate.is_dir():
            fail("assets must point to a directory")
        if candidate.is_dir():
            assets_path = candidate

    if assets_path:
        for path in assets_path.rglob("*"):
            if path.is_file() and path.suffix.lower() not in ALLOWED_ASSET_SUFFIXES:
                fail(f"Unsupported asset extension: {path.relative_to(bundle_root)}")
    if require_installed_html:
        validate_html(html_path, slug)

    return BundleManifest(raw, bundle_root, slug, html_path, source_paths, assets_path)


def bundle_tree_entries(bundle_root: Path) -> Iterable[tuple[str, bool, int]]:
    for path in bundle_root.rglob("*"):
        name = path.relative_to(bundle_root).as_posix()
        if path.is_symlink() or path.is_junction():
            fail(f"Links are forbidden in an article bundle: {name}")
        if path.is_dir():
            yield name, True, 0
        elif path.is_file():
            yield name, False, path.stat().st_size
        else:
            fail(f"Only regular files and directories are allowed in a bundle: {name}")


def validate_bundle_tree(bundle_root: Path) -> None:
    validate_tree(bundle_tree_entries(bundle_root))


def validate_html(path: Path, slug: str) -> None:
    text = path.read_text(encoding="utf-8")
    required_fragments = (
        "<!doctype html>",
        "post-article",
        "../../assets/js/main.js",
        "../../assets/js/blog-post.js",
    )
    for fragment in required_fragments:
        if fragment.lower() not in text.lower():
            fail(f"Rendered HTML for {slug} is missing required fragment: {fragment}")


class ImageSources(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.sources: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "img":
            source = dict(attrs).get("src")
            if source:
                self.sources.append(source.strip())


def bundle_preview_image(manifest: BundleManifest, html_text: str | None = None) -> str | None:
    if not manifest.assets_path:
        return None

    prefix = f"../assets/{manifest.slug}/"
    parser = ImageSources()
    parser.feed(html_text if html_text is not None else manifest.html_path.read_text(encoding="utf-8"))
    parser.close()

    for source in parser.sources:
        if not source.startswith(prefix):
            continue
        relative = Path(unquote(urlsplit(source).path[len(prefix):]))
        if relative.anchor or ".." in relative.parts or relative.suffix.lower() not in IMAGE_ASSET_SUFFIXES:
            continue
        if (manifest.assets_path / relative).is_file():
            return f"./assets/{manifest.slug}/{source[len(prefix):]}"
    return None


def write_zip_file(archive: zipfile.ZipFile, name: str, data: bytes) -> None:
    entry = zipfile.ZipInfo(name)
    entry.create_system = 3  # Store the same Unix permissions on every platform.
    entry.external_attr = 0o100644 << 16
    archive.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)


def archive_directory(source: Path, archive_format: str) -> bytes:
    if archive_format == "zip":
        output = io.BytesIO()
        files = sorted(
            (path.relative_to(source).as_posix(), path)
            for path in source.rglob("*")
            if path.is_file()
        )
        with zipfile.ZipFile(output, "w") as archive:
            for name, path in files:
                write_zip_file(archive, name, path.read_bytes())
        return output.getvalue()

    output = io.BytesIO()
    with tarfile.open(fileobj=output, mode="w:gz") as archive:
        for path in sorted(source.rglob("*")):
            archive.add(path, arcname=path.relative_to(source).as_posix(), recursive=False)
    return output.getvalue()



def copy_declared_files(manifest: BundleManifest, target: Path, *, include_html: bool) -> None:
    bundle = manifest.root
    files = {bundle / "article.json", *manifest.source_paths.values()}
    if include_html:
        files.add(manifest.html_path)
    if manifest.assets_path:
        files.update(path for path in manifest.assets_path.rglob("*") if path.is_file())
    if (bundle / "distribution.json").is_file():
        files.add(bundle / "distribution.json")
    files.update(item.source_path for item in validate_bundle_telegram_editions(bundle))
    for file in sorted(files):
        path = target / file.relative_to(bundle)
        path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(file, path)
