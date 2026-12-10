from __future__ import annotations

import ntpath
import posixpath
import re
from pathlib import Path, PurePosixPath, PureWindowsPath
from urllib.parse import unquote, urlsplit

from .workspace import OperationError


PUBLIC_ASSET_TYPES = {
    ".avif", ".css", ".csv", ".gif", ".ico", ".jpg", ".jpeg", ".js", ".json", ".md",
    ".mp3", ".mp4", ".ogg", ".png", ".svg", ".ttf", ".txt", ".wav", ".webm", ".webp", ".woff", ".woff2",
}
PRIVATE_NAME = re.compile(r"^(?:gha-creds-|service-account|.*firebase-adminsdk)", re.IGNORECASE)
PRIVATE_CONTENT = re.compile(
    rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|"type"\s*:\s*"service_account"',
)
LOCAL_STATE = ".lotargo"
is_reserved = getattr(ntpath, "isreserved", lambda part: PureWindowsPath(part).is_reserved())


def relative_path(value: object, source: str) -> str:
    if isinstance(value, str):
        path = PurePosixPath(value)
        if path.parts and not path.is_absolute() and path.as_posix() == value and all(
            not part.startswith(".") and not part.endswith((".", " "))
            and not is_reserved(part)
            and not any(char in '<>:"|?*\\' or ord(char) < 32 for char in part)
            for part in path.parts
        ):
            return value
    raise OperationError("UNSAFE_PATH", f"Expected a portable relative path, got {value!r}.", path=source)


def ordinary_path(path: Path, root: Path) -> None:
    resolved = path.resolve()
    if path.is_symlink() or path.is_junction() or resolved != path or not resolved.is_relative_to(root):
        raise OperationError("UNSAFE_PATH", "Expected a path inside the workspace without links.", path=str(path))


def state_directory(root: Path) -> Path:
    state = root / LOCAL_STATE
    ordinary_path(state, root)
    state.mkdir(exist_ok=True)
    return state


def unique_fields(pairs):
    value = {}
    for key, item in pairs:
        if key in value:
            raise ValueError(f"Duplicate key {key!r}.")
        value[key] = item
    return value


def local_reference(document: str, href: str, base_url: str) -> str | None:
    try:
        url = urlsplit(href)
    except ValueError as exc:
        raise OperationError("INVALID_CONTENT", "A site link is malformed.", path=document) from exc
    if url.scheme or url.netloc or not url.path:
        return None
    path = unquote(url.path)
    if path.startswith("/"):
        prefix = unquote(urlsplit(base_url).path).rstrip("/")
        if prefix and path != prefix and not path.startswith(prefix + "/"):
            return None
        path = path.removeprefix(prefix).lstrip("/")
    else:
        path = posixpath.join(posixpath.dirname(document), path)
    normalized = posixpath.normpath(path)
    if normalized == ".." or normalized.startswith("../") or "\\" in normalized:
        raise OperationError("INVALID_CONTENT", "A local link leaves the public site.", path=document)
    return "index.html" if normalized == "." else normalized


def check_public_data(name: str, data: bytes) -> bytes:
    path = PurePosixPath(name)
    if any(PRIVATE_NAME.search(part) for part in path.parts):
        raise OperationError("PRIVATE_ASSET", "A credential filename appears in the public tree.", path=name)
    if path.suffix.lower() in (".html", ".js", ".json", ".md", ".txt") and PRIVATE_CONTENT.search(data):
        raise OperationError("PRIVATE_ASSET", "Credential material appears in a public file.", path=name)
    return data


def public_bytes(root: Path, name: str) -> bytes:
    return check_public_data(name, (root / name).read_bytes())
