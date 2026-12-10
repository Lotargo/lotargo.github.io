
from __future__ import annotations

import json
import re
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date
from pathlib import PurePosixPath

from .article_render import RenderError, render_document
from .catalog import ARTICLE_SCHEMA, POSTS, TELEGRAM_STATE, invalid, read_text
from .files import PUBLIC_ASSET_TYPES, relative_path, unique_fields
from .manifest import check_article_manifest, schema_validator
from .projects import json_bytes
from .workspace import OperationError, SLUG_PATTERN, Workspace


ARTICLES = "content/articles"
LEGACY = "content/legacy"
SHARED_ASSETS = "content/site/blog-assets"
NOTIFICATIONS = "content/site/notifications.json"
PUBLICATIONS = "content/site/telegram-publications.json"
ARTICLE_TEMPLATE = "templates/article.html"
BLOG_CONFIG = {NOTIFICATIONS, PUBLICATIONS, ARTICLE_TEMPLATE}
BLOG_DIRECTORIES = (ARTICLES, LEGACY, SHARED_ASSETS)


def blog_input(name: str) -> bool:
    return name in BLOG_CONFIG or name.startswith(tuple(folder + "/" for folder in BLOG_DIRECTORIES))


def managed_blog(inputs: set[str]) -> bool:
    return NOTIFICATIONS in inputs or any(name.startswith((ARTICLES + "/", LEGACY + "/")) for name in inputs)


def read_json(workspace: Workspace, name: str):
    try:
        return json.loads(read_text(workspace.root, name), object_pairs_hook=unique_fields)
    except ValueError as exc:
        raise invalid(name, str(exc)) from exc


def bundle_post(raw: dict, cover: str | None) -> dict:
    slug = raw["slug"]
    return {
        **raw["post"], "slug": slug, "date": raw["date"], "href": f"./{slug}.html",
        "url": f"./blog/posts/{slug}.html", "notify": raw["post"].get("notify", False),
        **({"image": cover} if cover is not None else {}),
    }


def render_registry(posts: list[dict], notices: list[dict]) -> bytes:
    return (
        b"window.BLOG_POSTS = " + json_bytes(posts).rstrip(b"\n") + b";\n\n"
        b"window.BLOG_SITE_NOTIFICATIONS = " + json_bytes(notices).rstrip(b"\n") + b";\n\n"
        b"if (typeof window.BLOG_BUILD_NOTIFICATIONS === 'function') {\n"
        b"  window.BLOG_BUILD_NOTIFICATIONS();\n}\n"
    )


@dataclass
class BlogPlan:
    posts: list[dict] = field(default_factory=list)
    notifications: list[dict] = field(default_factory=list)
    copies: dict[str, str] = field(default_factory=dict)
    generated: dict[str, bytes] = field(default_factory=dict)
    available_assets: dict[str, str] = field(default_factory=dict)

    def copy(self, source: str, public: str) -> None:
        if public in self.copies or public in self.generated:
            raise OperationError("PATH_CONFLICT", "Two inputs target the same public path.", path=public)
        self.copies[public] = source


def metadata(workspace: Workspace, name: str, legacy: bool) -> dict:
    raw = read_json(workspace, name)
    extra = {"post"} if legacy else {"image", "html_mode"}
    if (
        not isinstance(raw, dict)
        or raw.keys() - ({"schema_version", "state", "order", "projects"} | extra)
        or type(raw.get("schema_version")) is not int or raw["schema_version"] != 1
        or type(raw.get("order")) is not int
        or raw.get("state") not in ("published", "draft", "archived")
        or not isinstance(raw.get("projects"), list)
        or any(not isinstance(slug, str) or not re.fullmatch(SLUG_PATTERN, slug) for slug in raw["projects"])
        or len(set(raw["projects"])) != len(raw["projects"])
        or raw.get("html_mode", "render") not in ("render", "installed")
        or ("image" in raw and not isinstance(raw["image"], str))
    ):
        raise invalid(name, "Invalid article entry metadata.")
    return raw


def article_payload(workspace: Workspace, prefix: str, files: set[str], entry: dict, visible: bool):
    legacy = prefix.startswith(LEGACY + "/")
    slug = prefix.rsplit("/", 1)[1]
    if legacy:
        post = entry.get("post")
        if not isinstance(post, dict) or post.get("slug") != slug:
            raise invalid(f"{prefix}/post.json", "Post slug must match the directory.")
        return post, "article.html", {lang: f"content/{lang}.md" for lang in workspace.languages}, "assets", None

    name = f"{prefix}/article.json"
    raw = read_json(workspace, name)
    if not isinstance(raw, dict) or raw.get("slug") != slug:
        raise invalid(name, "Article manifest slug must match the directory.")
    sources = raw.get("sources", {})
    if not isinstance(sources, dict):
        raise invalid(name, "Expected a language map for sources.")
    paths = [relative_path(path, name) for path in sources.values()]
    html = relative_path(raw.get("html", "article.html"), name)
    if len(set(paths)) != len(paths) or html in paths:
        raise invalid(name, "HTML and Markdown files must have distinct paths.")
    assets = raw.get("assets", "assets")
    if assets is not None:
        assets = relative_path(assets, name)
        if assets in files or any(value.startswith(assets + "/") for value in [html, *paths]):
            raise invalid(name, "The assets directory overlaps article content.")
    distribution = raw.get("distribution")
    telegram = distribution.get("telegram") if isinstance(distribution, dict) else None
    edition = telegram.get("ru") if isinstance(telegram, dict) else None
    cover = edition.get("cover") if isinstance(edition, dict) else None
    if isinstance(cover, str) and cover != "auto":
        cover = relative_path(cover, name)
        if visible and cover not in files:
            raise invalid(name, f"Missing Telegram cover {cover!r}.")
    if not visible:
        return None, html, sources, assets, None
    try:
        check_article_manifest(raw, schema_validator(workspace.root / ARTICLE_SCHEMA))
    except (OSError, ValueError) as exc:
        raise invalid(name, str(exc)) from exc
    if entry.get("html_mode") == "installed" and html not in files:
        raise invalid(name, f"Missing installed HTML {html!r}.")
    render = entry.get("html_mode") != "installed" and ("render" in raw or html not in files)
    return bundle_post(raw, entry.get("image")), html, sources, assets, raw if render else None


def check_notifications(workspace: Workspace, posts: list[dict]) -> list[dict]:
    notices = read_json(workspace, NOTIFICATIONS)
    if not isinstance(notices, list):
        raise invalid(NOTIFICATIONS, "Expected an array of site notifications.")
    ids = set()
    for post in posts:
        if post.get("notify"):
            notice_id = post.get("notificationId") or f"{post['date']}-{post['slug']}"
            if not isinstance(notice_id, str) or notice_id in ids:
                raise invalid(NOTIFICATIONS, f"Invalid or duplicate article notification ID for {post['slug']}.")
            ids.add(notice_id)
    for notice in notices:
        if not isinstance(notice, dict):
            raise invalid(NOTIFICATIONS, "Expected a site notification object.")
        notice_id = notice.get("id")
        try:
            if date.fromisoformat(notice["date"]).isoformat() != notice["date"]:
                raise ValueError()
        except (KeyError, TypeError, ValueError) as exc:
            raise invalid(NOTIFICATIONS, "A site notification has an invalid date.") from exc
        if not isinstance(notice_id, str) or not notice_id.strip() or notice_id in ids:
            raise invalid(NOTIFICATIONS, f"Invalid or duplicate site notification ID {notice_id!r}.")
        ids.add(notice_id)
        for field in ("type", "title", "text"):
            value = notice.get(field)
            if not isinstance(value, dict) or any(
                not isinstance(text := value.get(lang), str) or not text.strip() for lang in workspace.languages
            ):
                raise invalid(NOTIFICATIONS, f"Missing localized {field} for notification {notice_id!r}.")
    return notices


def plan_blog(
    workspace: Workspace, inputs: set[str], project_slugs: set[str], *,
    include_drafts: bool = False, revealed: str | None = None, article_template: str | None = None,
) -> BlogPlan:
    plan = BlogPlan()
    groups = defaultdict(set)
    for name in sorted(inputs):
        if name.startswith(SHARED_ASSETS + "/"):
            relative = relative_path(name.removeprefix(SHARED_ASSETS + "/"), name)
            if PurePosixPath(relative).suffix.lower() not in PUBLIC_ASSET_TYPES:
                raise invalid(name, "Unsupported public blog asset.")
            plan.copy(name, f"blog/assets/{relative}")
        if name.startswith((ARTICLES + "/", LEGACY + "/")):
            folder, kind, slug, *parts = name.split("/")
            if not re.fullmatch(SLUG_PATTERN, slug) or not parts:
                raise invalid(name, "Expected an article directory named after its slug.")
            groups[(slug, f"{folder}/{kind}/{slug}")].add(relative_path("/".join(parts), name))
    known = set()
    ranked = []
    template = article_template
    for (slug, prefix), files in groups.items():
        if slug in known:
            raise invalid(prefix, f"Duplicate article slug {slug!r}.")
        known.add(slug)
        legacy = prefix.startswith(LEGACY + "/")
        name = f"{prefix}/{'post' if legacy else 'entry'}.json"
        entry = metadata(workspace, name, legacy)
        visible = entry["state"] == "published" or (include_drafts and entry["state"] == "draft") or slug == revealed
        post, html, sources, assets, render_manifest = article_payload(workspace, prefix, files, entry, visible)
        if assets is not None:
            for relative in sorted(files):
                if not relative.startswith(assets + "/"):
                    continue
                source = f"{prefix}/{relative}"
                if PurePosixPath(relative).suffix.lower() not in PUBLIC_ASSET_TYPES:
                    raise invalid(source, "Unsupported public article asset.")
                public = f"blog/assets/{slug}/{relative.removeprefix(assets + '/')}"
                if visible:
                    plan.copy(source, public)
                else:
                    plan.available_assets[public] = source

        if not visible:
            continue
        if missing := sorted(set(entry["projects"]) - project_slugs):
            raise invalid(name, f"Article {slug!r} refers to unavailable projects: {', '.join(missing)}.")
        if not isinstance(post.get("date"), str):
            raise invalid(name, "Article date must be a string.")
        ranked.append((post["date"], entry["order"], slug, post))
        page = f"blog/posts/{slug}.html"
        for language, relative in sources.items():
            source = f"{prefix}/{relative}"
            if relative not in files:
                raise invalid(source, "Missing declared Markdown source.")
            if language in workspace.languages:
                plan.copy(source, f"blog/content/{slug}.{language}.md")
        if render_manifest is not None:
            texts = {lang: read_text(workspace.root, f"{prefix}/{sources[lang]}") for lang in ("en", "ru")}
            try:
                if template is None:
                    template = read_text(workspace.root, ARTICLE_TEMPLATE)
                plan.generated[page] = render_document(render_manifest, texts, template).encode("utf-8")
            except RenderError as exc:
                raise invalid(f"{prefix}/article.json", str(exc)) from exc
        elif html not in files:
            raise invalid(f"{prefix}/{html}", "Missing installed article HTML.")
        else:
            plan.copy(f"{prefix}/{html}", page)

    plan.posts = [post for _, _, _, post in sorted(ranked)]
    plan.notifications = check_notifications(workspace, plan.posts)
    plan.generated[POSTS] = render_registry(plan.posts, plan.notifications)
    if workspace.telegram_enabled and PUBLICATIONS in inputs:
        state = read_json(workspace, PUBLICATIONS)
        if not isinstance(state, dict) or state.get("format_version") != 1 or not isinstance(state.get("posts"), dict):
            raise invalid(PUBLICATIONS, "Expected Telegram publication state version 1.")
        visible = {post["slug"] for post in plan.posts}
        if state["posts"].keys() <= visible:
            plan.copy(PUBLICATIONS, TELEGRAM_STATE)
        else:
            records = {slug: value for slug, value in state["posts"].items() if slug in visible}
            plan.generated[TELEGRAM_STATE] = json_bytes({**state, "posts": records})
    return plan
