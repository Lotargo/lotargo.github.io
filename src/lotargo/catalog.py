from __future__ import annotations

import ast
import json
import posixpath
import re
from dataclasses import dataclass
from datetime import date
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

from .manifest import check_article_manifest, schema_validator
from .workspace import OperationError, SLUG_PATTERN, Workspace


PROJECTS = "assets/js/projects.js"
POSTS = "assets/js/blog-posts.js"
ARTICLE_SCHEMA = "schemas/article-bundle.schema.json"
TELEGRAM_STATE = "blog/content/telegram-publications.json"
LEGACY_TOKENS = re.compile(
    r"""(?P<double>"(?:\\.|[^"\\])*")|(?P<single>'(?:\\.|[^'\\])*')|"""
    r"""(?P<comment>/\*[\s\S]*?\*/|//[^\n]*)|(?P<key>[A-Za-z_$][\w$]*(?=\s*:))|"""
    r"""(?P<trailing>,(?=\s*[}\]]))"""
)


@dataclass(frozen=True)
class Catalog:
    projects: list[dict]
    articles: dict[str, dict]
    notifications: list[dict]

    def matching_projects(self, slug: str) -> list[dict]:
        return [
            project for project in self.projects
            if "-".join(re.findall(r"[a-z0-9]+", project["title"].lower())) == slug
        ]

    def page_for(self, selector: str | None) -> str:
        if selector is None:
            return ""
        kind, _, slug = selector.partition(":")
        if kind == "article" and slug in self.articles:
            return f"blog/posts/{slug}.html"
        if kind == "project" and len(self.matching_projects(slug)) == 1:
            return "#projects"
        raise OperationError("UNKNOWN_ENTITY", f"No installed entity matches {selector!r}.")


def invalid(path: str, message: str) -> OperationError:
    return OperationError("INVALID_CONTENT", message, path=path)


def read_text(root: Path, path: str) -> str:
    try:
        return (root / path).read_text(encoding="utf-8-sig")
    except (OSError, UnicodeError) as exc:
        raise invalid(path, "Cannot read the site input as UTF-8.") from exc


def unique_fields(pairs):
    value = {}
    for key, item in pairs:
        if key in value:
            raise ValueError(f"Duplicate key {key!r}.")
        value[key] = item
    return value


def json_token(match: re.Match) -> str:
    if match.lastgroup == "double":
        return match[0]
    if match.lastgroup == "single":
        return json.dumps(ast.literal_eval(match[0]))
    if match.lastgroup == "key":
        return json.dumps(match[0])
    return ""


def static_array(source: str, name: str, path: str) -> list[dict]:
    # Accept legacy literal arrays, never javascript expressions.
    matches = list(re.finditer(rf"(?m)^[ \t]*window\.{name}[ \t]*=[ \t]*", source))
    if len(matches) != 1:
        raise invalid(path, f"Expected one assignment to window.{name}.")
    try:
        literal = LEGACY_TOKENS.sub(json_token, source[matches[0].end():]).lstrip()
        records, end = json.JSONDecoder(object_pairs_hook=unique_fields).raw_decode(literal)
        if not literal[end:].lstrip().startswith(";"):
            raise ValueError("Expected a complete array assignment.")
    except (ValueError, SyntaxError) as exc:
        raise invalid(path, f"Cannot read the static window.{name} array.") from exc
    if not isinstance(records, list) or not all(isinstance(item, dict) for item in records):
        raise invalid(path, f"window.{name} must be an array of records.")
    return records


def read_catalog(root: Path) -> Catalog:
    projects = static_array(read_text(root, PROJECTS), "PORTFOLIO_PROJECTS", PROJECTS)
    blog = read_text(root, POSTS)
    installed = static_array(blog, "BLOG_POSTS", POSTS)
    notices = static_array(blog, "BLOG_SITE_NOTIFICATIONS", POSTS)
    articles = {}
    for project in projects:
        for field in ("title", "category"):
            if not isinstance(project.get(field), str) or not project[field].strip():
                raise invalid(PROJECTS, f"A project is missing a valid {field}.")
    for post in installed:
        slug = post.get("slug")
        if not isinstance(slug, str) or re.fullmatch(SLUG_PATTERN, slug) is None:
            raise invalid(POSTS, "A blog post has an invalid slug.")
        if slug in articles:
            raise invalid(POSTS, f"Duplicate article slug {slug!r}.")
        articles[slug] = post
    return Catalog(projects, articles, notices)


def local_reference(document: str, href: str, base_url: str) -> str | None:
    try:
        url = urlsplit(href)
    except ValueError as exc:
        raise invalid(document, "A site link is malformed.") from exc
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
        raise invalid(document, "A local link leaves the public site.")
    return "index.html" if normalized == "." else normalized


class PageLinks(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.urls: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        for key, value in attrs:
            if not value:
                continue
            if key in ("src", "poster", "data-full-src") or (key == "href" and tag in ("a", "link")):
                self.urls.append(value)
            if key == "srcset" and not value.startswith("data:"):
                self.urls.extend(item.split()[0] for item in value.split(",") if item.strip())


def validate_site(
    workspace: Workspace, catalog: Catalog, public: set[str], selector: str | None = None,
) -> dict:
    root = workspace.root
    selected_page = catalog.page_for(selector)
    projects = catalog.projects
    articles = catalog.articles
    pages = sorted(name for name in public if name.endswith(".html"))
    if selector is not None:
        kind, _, slug = selector.partition(":")
        projects = catalog.matching_projects(slug) if kind == "project" else []
        articles = {slug: catalog.articles[slug]} if kind == "article" else {}
        pages = [selected_page if kind == "article" else "index.html"]

    def required(path: str, source: str) -> None:
        if path not in public and f"{path}/index.html" not in public:
            raise invalid(source, f"Missing public file {path!r}.")

    def check_link(source: str, document: str, href: str) -> None:
        if (path := local_reference(document, href, workspace.base_url)) is not None:
            required(path, source)

    required("index.html", "index.html")
    required("blog/index.html", "blog/index.html")
    for project in projects:
        for field in ("image", "landingUrl", "repoUrl", "demoUrl", "docsUrl"):
            href = project.get(field)
            if href is not None:
                if not isinstance(href, str):
                    raise invalid(PROJECTS, f"Invalid {field} on a project card.")
                check_link(PROJECTS, "index.html", href)
    for slug, post in articles.items():
        published = post.get("date")
        try:
            if date.fromisoformat(published).isoformat() != published:
                raise ValueError()
        except (TypeError, ValueError) as exc:
            raise invalid(POSTS, f"Article {slug!r} has an invalid date.") from exc
        for field in ("type", "title", "shortTitle", "description"):
            value = post.get(field)
            if not isinstance(value, dict) or any(
                not isinstance(text := value.get(lang), str) or not text.strip()
                for lang in workspace.languages
            ):
                raise invalid(POSTS, f"Article {slug!r} is missing localized {field}.")
        page = f"blog/posts/{slug}.html"
        required(page, POSTS)
        for field, document in (("url", "index.html"), ("href", "blog/posts/index.html")):
            href = post.get(field)
            if not isinstance(href, str) or local_reference(document, href, workspace.base_url) != page:
                raise invalid(POSTS, f"Article {slug!r} has an invalid {field}.")
        for lang in workspace.languages:
            required(f"blog/content/{slug}.{lang}.md", POSTS)
        if isinstance(post.get("image"), str):
            check_link(POSTS, "blog/index.html", post["image"])

        manifest_path = f"blog/content/{slug}.article.json"
        if (root / manifest_path).is_file():
            try:
                raw = json.loads(read_text(root, manifest_path), object_pairs_hook=unique_fields)
                schema = schema_validator(root / ARTICLE_SCHEMA)
                check_article_manifest(raw, schema)
            except (OSError, ValueError) as exc:
                raise invalid(manifest_path, str(exc)) from exc
            if raw["slug"] != slug:
                raise invalid(manifest_path, "Article manifest slug does not match the installed article.")
            for language in raw["sources"]:
                if not (root / f"blog/content/{slug}.{language}.md").is_file():
                    raise invalid(manifest_path, f"Missing installed source for {language}.")
    for source in pages:
        parser = PageLinks()
        parser.feed(read_text(root, source))
        for href in parser.urls:
            check_link(source, source, href)
    return {
        "projects": len(projects), "articles": len(articles),
        "site_notifications": len(catalog.notifications), "public_files": len(public),
        "selected": selector,
    }
