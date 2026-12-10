from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from urllib.parse import quote, unquote, urlsplit

from referencing.exceptions import Unresolvable

from .files import PUBLIC_ASSET_TYPES, local_reference, ordinary_path, unique_fields
from .manifest import schema_validator
from .workspace import OperationError, REPOSITORY_PATTERN, SLUG_PATTERN, Workspace


PROJECT_DIRECTORY = "content/projects"
CATEGORIES_FILE = "content/site/categories.json"
PROJECT_SCHEMA = "schemas/project.schema.json"
PROJECT_REGISTRY = "assets/js/projects.js"
ASSET_DIRECTORY = "assets/projects"
PROJECT_FILE = re.compile(rf"{PROJECT_DIRECTORY}/[^/]+/project\.json")
PROJECT_ASSET = re.compile(rf"{PROJECT_DIRECTORY}/({SLUG_PATTERN})/assets/(.+)")
CARD_FIELDS = frozenset({
    "title", "category", "summary", "description", "status", "proof", "stack",
    "image", "imageFit", "landingUrl", "repoUrl", "demoUrl", "docsUrl",
})
LINK_FIELDS = ("image", "landingUrl", "repoUrl", "demoUrl", "docsUrl")
CATEGORY_CODE = re.compile(r"[A-Z0-9]+(?:-[A-Z0-9]+)*")
SVG_PATH = re.compile(r"[MmLlHhVvCcSsQqTtAaZzEe0-9., +\-]+")


def json_bytes(data: object) -> bytes:
    return (json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode("utf-8")


def slug_from_title(title: str) -> str:
    return "-".join(re.findall(r"[a-z0-9]+", title.lower()))


def check_slug(slug: str) -> str:
    if re.fullmatch(SLUG_PATTERN, slug) is None:
        raise OperationError("INVALID_SLUG", "Use a lowercase kebab-case project slug.", field="slug")
    return slug


def project_name(slug: str) -> str:
    return f"{PROJECT_DIRECTORY}/{check_slug(slug)}/project.json"


def github_repository(link: str | None) -> str | None:
    if not link:
        return None
    url = urlsplit(link)
    name = url.path.strip("/").removesuffix(".git")
    if url.scheme == "https" and url.netloc.lower() == "github.com" and re.fullmatch(REPOSITORY_PATTERN, name):
        return name
    return None


def project_input(name: str) -> bool:
    return bool(PROJECT_FILE.fullmatch(name) or (
        PROJECT_ASSET.fullmatch(name) and PurePosixPath(name).suffix.lower() in PUBLIC_ASSET_TYPES
    ))


def invalid_project(name: str, message: str, field: str | None = None) -> OperationError:
    return OperationError("INVALID_PROJECT", message, path=name, field=field)


def read_json(path: Path, label: str):
    try:
        raw = path.read_bytes()
        return raw, json.loads(raw.decode("utf-8-sig"), object_pairs_hook=unique_fields)
    except (OSError, UnicodeError, ValueError) as exc:
        raise invalid_project(label, f"Cannot read JSON. {exc}") from exc


def read_categories(root: Path) -> dict[str, dict]:
    path = root / CATEGORIES_FILE
    ordinary_path(path, root)
    _, entries = read_json(path, CATEGORIES_FILE)
    if not isinstance(entries, list):
        raise invalid_project(CATEGORIES_FILE, "Expected an array of project categories.")
    categories = {}
    for entry in entries:
        if not isinstance(entry, dict) or set(entry) - {"code", "en", "ru", "icon"}:
            raise invalid_project(CATEGORIES_FILE, "Expected a category code, labels and optional icon.")
        code = entry.get("code")
        if not isinstance(code, str) or not CATEGORY_CODE.fullmatch(code) or code == "ALL" or code in categories:
            raise invalid_project(CATEGORIES_FILE, "Category codes must be unique and ALL is reserved.")
        labels = {key: entry.get(key) for key in ("en", "ru")}
        if any(not isinstance(value, str) or not value.strip() for value in labels.values()):
            raise invalid_project(CATEGORIES_FILE, f"Category {code!r} requires both labels.")
        icon = entry.get("icon")
        if icon is not None:
            if not isinstance(icon, str) or SVG_PATH.fullmatch(icon) is None:
                raise invalid_project(CATEGORIES_FILE, f"Category {code!r} has an invalid SVG path.")
            labels["icon"] = icon
        categories[code] = labels
    return categories


def owned_asset(href: str) -> str | None:
    path = urlsplit(href).path
    return unquote(path) if path.startswith("assets/") else None


def check_project(
    workspace: Workspace, data, slug: str, categories: dict[str, dict], *, require_assets: bool = True,
) -> None:
    name = project_name(slug)
    try:
        error = next(schema_validator(workspace.root / PROJECT_SCHEMA).iter_errors(data), None)
    except (OSError, ValueError, Unresolvable) as exc:
        raise invalid_project(PROJECT_SCHEMA, str(exc)) from exc
    if error is not None:
        raise invalid_project(name, error.message, error.json_path)
    if data["slug"] != slug:
        raise invalid_project(name, "The project slug must match its directory.", "slug")
    category = data["category"]
    if category is not None and category not in categories:
        raise invalid_project(name, f"Unknown category {category!r}.", "category")
    if data["state"] == "published":
        if category is None:
            raise invalid_project(name, "A published project needs a category.", "category")
        for lang in workspace.languages:
            if not data["summary"][lang].strip():
                raise invalid_project(name, "A published project needs a summary in each language.", f"summary.{lang}")
            description = data["description"][lang]
            paragraphs = [description] if isinstance(description, str) else description
            if not paragraphs or any(not paragraph.strip() for paragraph in paragraphs):
                raise invalid_project(name, "A published project needs a description in each language.", f"description.{lang}")

    for field in LINK_FIELDS:
        href = data.get(field)
        if href is None:
            continue
        try:
            url = urlsplit(href)
            path = unquote(url.path)
            if any(ord(char) < 32 or char == "\\" for char in href + path) or href != href.strip():
                raise ValueError()
            if url.scheme or url.netloc:
                if url.scheme != "https" or not url.hostname or url.username or url.password:
                    raise ValueError()
                continue
            if not path or ".." in PurePosixPath(path).parts:
                raise ValueError()
        except ValueError as exc:
            raise invalid_project(name, "Expected an HTTPS URL or a safe local path.", field) from exc
        if asset := owned_asset(href):
            relative = f"{PROJECT_DIRECTORY}/{slug}/{asset}"
            if not project_input(relative):
                raise invalid_project(name, "The referenced asset type is unsupported.", field)
            candidate = workspace.root / relative
            ordinary_path(candidate, workspace.root)
            if require_assets and not candidate.is_file():
                raise invalid_project(name, f"Missing project asset {asset!r}.", field)
        elif field == "image":
            reference = local_reference("index.html", href, workspace.base_url)
            if reference is None or not reference.startswith(("assets/", "blog/assets/")):
                raise invalid_project(name, "Use a local public image or a project asset.", field)
            candidate = workspace.root / reference
            ordinary_path(candidate, workspace.root)
            if require_assets and not candidate.is_file():
                raise invalid_project(name, f"Missing public image {reference!r}.", field)


@dataclass(frozen=True)
class Project:
    data: dict
    original: bytes

    @property
    def slug(self) -> str:
        return self.data["slug"]

    @property
    def name(self) -> str:
        return project_name(self.slug)

    def card(self) -> dict:
        card = {key: value for key, value in self.data.items() if key in CARD_FIELDS}
        for field in LINK_FIELDS:
            href = card.get(field)
            if href and (asset := owned_asset(href)):
                url = urlsplit(href)
                target = quote(asset.removeprefix("assets/"), safe="/")
                query = f"?{url.query}" if url.query else ""
                fragment = f"#{url.fragment}" if url.fragment else ""
                card[field] = f"./{ASSET_DIRECTORY}/{self.slug}/{target}{query}{fragment}"
        return card


@dataclass(frozen=True)
class ProjectCatalog:
    categories: dict[str, dict]
    projects: dict[str, Project]

    def get(self, slug: str) -> Project:
        if check_slug(slug) not in self.projects:
            raise OperationError("UNKNOWN_ENTITY", f"No project matches {slug!r}.")
        return self.projects[slug]

    def visible(self, drafts: bool = False) -> dict[str, Project]:
        states = ("published", "draft") if drafts else ("published",)
        return {slug: project for slug, project in self.projects.items() if project.data["state"] in states}


def read_projects(workspace: Workspace, *, require_assets: bool = True) -> ProjectCatalog | None:
    root = workspace.root
    directory = root / PROJECT_DIRECTORY
    if not (root / CATEGORIES_FILE).exists() and not directory.exists():
        return None
    ordinary_path(directory, root)
    categories = read_categories(root)
    projects = []
    for path in directory.glob("*/project.json"):
        name = path.relative_to(root).as_posix()
        ordinary_path(path, root)
        slug = path.parent.name
        if re.fullmatch(SLUG_PATTERN, slug) is None:
            raise invalid_project(name, "The project directory must use a lowercase kebab-case slug.", "slug")
        raw, data = read_json(path, name)
        check_project(workspace, data, slug, categories, require_assets=require_assets)
        projects.append(Project(data, raw))
    return ProjectCatalog(categories, {
        project.slug: project for project in sorted(projects, key=lambda project: (project.data["order"], project.slug))
    })


def render_registry(projects: dict[str, Project], categories: dict[str, dict]) -> bytes:
    cards = [project.card() for project in projects.values()]
    array = json.dumps(cards, ensure_ascii=False, indent=2, allow_nan=False)
    definitions = json.dumps(categories, ensure_ascii=False, indent=2, allow_nan=False)
    return f"window.PORTFOLIO_PROJECTS = {array};\nwindow.PORTFOLIO_CATEGORIES = {definitions};\n".encode("utf-8")
