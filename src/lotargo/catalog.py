from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass
from datetime import date
from html.parser import HTMLParser
from pathlib import Path

from .files import local_reference, unique_fields
from .manifest import check_article_manifest, schema_validator
from .projects import PROJECT_REGISTRY, slug_from_title
from .workspace import OperationError, SLUG_PATTERN, Workspace


PROJECTS = PROJECT_REGISTRY
POSTS = "assets/js/blog-posts.js"
ARTICLE_SCHEMA = "schemas/article-bundle.schema.json"
TELEGRAM_STATE = "blog/content/telegram-publications.json"


@dataclass(frozen=True)
class Catalog:
    projects: list[dict]
    articles: dict[str, dict]
    notifications: list[dict]
    project_cards: dict[str, dict] | None = None

    def matching_projects(self, slug: str) -> list[dict]:
        if self.project_cards is not None:
            return [self.project_cards[slug]] if slug in self.project_cards else []
        return [
            project for project in self.projects
            if slug_from_title(project["title"]) == slug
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


def literal(node):
    if node.type == "Literal" and node.regex is None:
        if not isinstance(node.value, float) or math.isfinite(node.value):
            return node.value
    if node.type == "UnaryExpression" and node.operator == "-" and node.argument.type == "Literal":
        value = literal(node.argument)
        if type(value) in (int, float):
            return -value
    if node.type == "ArrayExpression" and None not in node.elements:
        return [literal(element) for element in node.elements]
    if node.type == "ObjectExpression":
        items = []
        for prop in node.properties:
            if prop.type != "Property" or prop.kind != "init" or prop.computed or prop.method or prop.shorthand:
                break
            key = prop.key.name if prop.key.type == "Identifier" else literal(prop.key)
            if not isinstance(key, str) or key == "__proto__":
                break
            items.append((key, literal(prop.value)))
        else:
            return unique_fields(items)
    raise ValueError("Expected a JavaScript data literal.")


def global_assignment(statement, name: str) -> bool:
    if statement.type != "ExpressionStatement":
        return False
    expr = statement.expression
    if expr.type != "AssignmentExpression" or expr.operator != "=":
        return False
    lhs = expr.left
    return (
        lhs.type == "MemberExpression" and not lhs.computed
        and lhs.object.type == "Identifier" and lhs.object.name == "window"
        and lhs.property.type == "Identifier" and lhs.property.name == name
    )


def static_array(source: str, name: str, path: str) -> list[dict]:
    from esprima import Error, parseScript

    try:
        tree = parseScript(source)
        matches = [node for node in tree.body if global_assignment(node, name)]
        if len(matches) != 1:
            raise ValueError(f"Expected one assignment to window.{name}.")
        records = literal(matches[0].expression.right)
    except (Error, ValueError, RecursionError) as exc:
        raise invalid(path, f"Cannot read the static window.{name} array. {exc}") from exc
    if not isinstance(records, list) or not all(isinstance(item, dict) for item in records):
        raise invalid(path, f"window.{name} must be an array of records.")
    return records


def read_catalog(
    root: Path, project_cards: dict[str, dict] | None = None,
    blog: tuple[list[dict], list[dict]] | None = None,
) -> Catalog:
    if project_cards is None:
        projects = static_array(read_text(root, PROJECTS), "PORTFOLIO_PROJECTS", PROJECTS)
        for project in projects:
            for field in ("title", "category"):
                if not isinstance(project.get(field), str) or not project[field].strip():
                    raise invalid(PROJECTS, f"A project is missing a valid {field}.")
    else:
        projects = list(project_cards.values())
    if blog is None:
        source = read_text(root, POSTS)
        blog = (static_array(source, "BLOG_POSTS", POSTS), static_array(source, "BLOG_SITE_NOTIFICATIONS", POSTS))
    installed, notices = blog
    articles = {}
    for post in installed:
        slug = post.get("slug")
        if not isinstance(slug, str) or re.fullmatch(SLUG_PATTERN, slug) is None:
            raise invalid(POSTS, "A blog post has an invalid slug.")
        if slug in articles:
            raise invalid(POSTS, f"Duplicate article slug {slug!r}.")
        articles[slug] = post
    return Catalog(projects, articles, notices, project_cards)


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
    *, copies: dict[str, str], generated: dict[str, bytes], managed_blog: bool, available_assets: dict[str, str],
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
        if path in public or f"{path}/index.html" in public:
            return
        if path in available_assets:
            copies[path] = available_assets[path]
            public.add(path)
            return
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
        if not managed_blog and (root / manifest_path).is_file():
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
        text = generated[source].decode("utf-8") if source in generated else read_text(root, copies[source])
        parser.feed(text)
        for href in parser.urls:
            check_link(source, source, href)
    return {
        "projects": len(projects), "articles": len(articles),
        "site_notifications": len(catalog.notifications), "public_files": len(public),
        "selected": selector,
    }
