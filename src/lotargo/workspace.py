from __future__ import annotations

import re
import tomllib
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import unquote, urlsplit


PROFILE_NAME = "lotargo.toml"
SLUG_PATTERN = r"[a-z0-9]+(?:-[a-z0-9]+)*"
REPOSITORY_PATTERN = r"[A-Za-z0-9-]+/[A-Za-z0-9_.-]+"


class OperationError(Exception):
    def __init__(
        self, code: str, message: str, *, exit_code: int = 2,
        path: str | None = None, field: str | None = None,
    ) -> None:
        super().__init__(message)
        self.exit_code = exit_code
        self.diagnostic = {"code": code, "message": message}
        if path is not None:
            self.diagnostic["path"] = path
        if field is not None:
            self.diagnostic["field"] = field


@dataclass(frozen=True)
class Workspace:
    root: Path
    schema_version: int
    site_id: str
    base_url: str
    theme: str
    languages: tuple[str, ...]
    default_language: str
    dock: str
    color_scheme: str
    remote: str
    publish_branch: str
    repository: str | None
    engagement: bool
    telegram_enabled: bool
    telegram_channel: str | None
    telegram_bot: str | None


def workspace_root(root: Path | None = None) -> Path:
    if root is not None:
        candidate = root.expanduser().resolve()
        if (candidate / PROFILE_NAME).is_file():
            return candidate
    else:
        candidate = Path.cwd().resolve()
        for directory in (candidate, *candidate.parents):
            if (directory / PROFILE_NAME).is_file():
                return directory
    raise OperationError(
        "WORKSPACE_NOT_FOUND", f"Could not find {PROFILE_NAME} from {candidate}.", path=str(candidate),
    )


def read_workspace(root: Path) -> Workspace:
    root = root.resolve()
    path = root / PROFILE_NAME
    if path.is_symlink() or path.is_junction():
        raise OperationError("INVALID_PROFILE", "Expected a regular site profile.", path=PROFILE_NAME)
    try:
        with path.open("rb") as stream:
            profile = tomllib.load(stream)
    except (OSError, ValueError) as exc:
        raise OperationError(
            "INVALID_PROFILE", f"Cannot read {PROFILE_NAME}.", path=PROFILE_NAME,
        ) from exc

    def invalid(field: str) -> OperationError:
        return OperationError(
            "INVALID_PROFILE", f"Invalid or missing setting {field}.", path=PROFILE_NAME, field=field,
        )

    def read(field: str, expected: type, default=None):
        table, name = field.split(".", 1)
        values = profile.get(table, {})
        if not isinstance(values, dict):
            raise invalid(table)
        value = values.get(name, default)
        if value is not None and type(value) is not expected:
            raise invalid(field)
        return value

    version = profile.get("schema_version")
    if type(version) is not int or version != 1:
        raise invalid("schema_version")
    site_id = read("site.id", str)
    if site_id is None or re.fullmatch(SLUG_PATTERN, site_id) is None:
        raise invalid("site.id")
    base_url = read("site.base_url", str)
    try:
        url = urlsplit(base_url or "")
        mount = unquote(url.path)
        valid_url = (
            url.scheme == "https" and url.hostname and
            not (url.username or url.password or url.query or url.fragment) and
            not any(char.isspace() for char in (base_url or "")) and
            not any(char in '<>:"|?*\\' or ord(char) < 32 for char in mount) and
            not any(part in (".", "..") for part in mount.split("/"))
        )
    except ValueError:
        valid_url = False
    if not valid_url:
        raise invalid("site.base_url")
    theme = read("site.theme", str, "lotargo")
    if re.fullmatch(SLUG_PATTERN, theme) is None:
        raise invalid("site.theme")
    languages = read("site.languages", list, ["ru", "en"])
    if tuple(languages) not in (("ru", "en"), ("en", "ru")):
        raise invalid("site.languages")
    default_language = read("site.default_language", str, languages[0])
    if default_language not in languages:
        raise invalid("site.default_language")
    dock = read("ui.dock", str, "top")
    if dock not in ("top", "right", "bottom", "left"):
        raise invalid("ui.dock")
    color_scheme = read("ui.color_scheme", str, "light")
    if color_scheme not in ("light", "dark"):
        raise invalid("ui.color_scheme")
    remote = read("git.remote", str, "origin")
    publish_branch = read("git.publish_branch", str, "main")
    for field, value in (("git.remote", remote), ("git.publish_branch", publish_branch)):
        if not value or value.startswith("-") or any(char.isspace() for char in value):
            raise invalid(field)
    repository = read("github.repository", str)
    if repository is not None and re.fullmatch(REPOSITORY_PATTERN, repository) is None:
        raise invalid("github.repository")
    engagement = read("features.engagement", bool, False)
    telegram_enabled = read("features.telegram", bool, False)
    telegram_channel = read("telegram.channel", str)
    telegram_bot = read("telegram.bot", str)
    for field, value, pattern in (
        ("telegram.channel", telegram_channel, r"@[A-Za-z0-9_]+"),
        ("telegram.bot", telegram_bot, r"[A-Za-z0-9_]+"),
    ):
        if (telegram_enabled or value is not None) and re.fullmatch(pattern, value or "") is None:
            raise invalid(field)
    return Workspace(
        root, version, site_id, base_url.rstrip("/"), theme, tuple(languages), default_language, dock,
        color_scheme, remote, publish_branch, repository, engagement, telegram_enabled,
        telegram_channel, telegram_bot,
    )
