
from __future__ import annotations

import re
from html import escape
from pathlib import PurePosixPath
from string import Template
from urllib.parse import quote, unquote, urlsplit, urlunsplit

from .articles import read_json
from .catalog import Catalog, invalid, read_text
from .files import PUBLIC_ASSET_TYPES, local_reference, ordinary_path, relative_path
from .workspace import SLUG_PATTERN, Workspace


HOME = "content/site/home.json"
NAVIGATION = "content/site/navigation.json"
THEME_TEMPLATES = {"layout.html", "home.html", "journal.html", "article.html"}
THEME_INPUT = re.compile(rf"themes/({SLUG_PATTERN})/(templates|assets)/(.+)")


def theme_root(workspace: Workspace) -> str | None:
    name = f"themes/{workspace.theme}"
    path = workspace.root / name
    ordinary_path(path, workspace.root)
    if path.is_dir():
        return name
    if workspace.theme == "lotargo" and not path.exists():
        return None
    raise invalid(name, f"Theme {workspace.theme!r} is missing.")


def theme_input(name: str) -> bool:
    match = THEME_INPUT.fullmatch(name)
    if match is None:
        return False
    if match[2] == "templates":
        return match[3] in THEME_TEMPLATES
    return PurePosixPath(match[3]).suffix.lower() in PUBLIC_ASSET_TYPES


def localized(value, source: str, field: str) -> dict[str, str]:
    if not isinstance(value, dict) or set(value) != {"ru", "en"} or any(
        not isinstance(text, str) or not text.strip() for text in value.values()
    ):
        raise invalid(source, f"{field} requires nonempty Russian and English text.")
    return value


def spans(value: dict[str, str]) -> str:
    return "".join(
        f'<span lang="{lang}" data-lang-content="{lang}">{escape(value[lang])}</span>' for lang in ("ru", "en")
    )


def text_blocks(tag: str, value: dict[str, str], css: str = "") -> str:
    attr = f' class="{css}"' if css else ""
    return f"<{tag}{attr}>{spans(value)}</{tag}>"


def friendly_path(path: str) -> str:
    if path == "index.html":
        return ""
    return path.removesuffix("index.html") if path.endswith("/index.html") else path


class Theme:
    """Render a directory theme with the site's home, navigation and catalog data."""

    def __init__(self, workspace: Workspace, root: str):
        self.workspace = workspace
        self.root = root
        self.mount = urlsplit(workspace.base_url).path + "/"
        self.language = workspace.default_language
        self.templates = {
            name: read_text(workspace.root, f"{root}/templates/{name}") for name in sorted(THEME_TEMPLATES)
        }
        self.home = read_json(workspace, HOME)
        if not isinstance(self.home, dict):
            raise invalid(HOME, "Expected an object for the home page.")
        for field in ("title", "heading", "intro", "projects_title", "journal_title"):
            localized(self.home.get(field), HOME, field)
        self.navigation = read_json(workspace, NAVIGATION)
        if not isinstance(self.navigation, list):
            raise invalid(NAVIGATION, "Expected an array of navigation links.")
        self.menu = [self.link(item, NAVIGATION) for item in self.navigation]
        self.action = self.link(self.home["action"], HOME) if "action" in self.home else None
        self.hero = self.hero_image(self.home["hero"]) if "hero" in self.home else ""

    def local(self, path: str) -> str:
        return self.mount + path

    def href(self, value, source: str, *, external: bool = True) -> str:
        if not isinstance(value, str) or not value or value.strip() != value:
            raise invalid(source, "Expected a site link or an HTTPS URL.")
        try:
            url = urlsplit(value)
            path = unquote(url.path)
            if "\\" in path or any(ord(char) < 32 for char in value + path):
                raise ValueError()
            if url.scheme or url.netloc:
                if external and url.scheme == "https" and url.hostname and not url.username and not url.password:
                    return value
                raise ValueError()
            if path.startswith("/") or any(part == ".." for part in path.split("/")):
                raise ValueError()
        except ValueError as exc:
            raise invalid(source, f"Invalid site link {value!r}.") from exc
        return urlunsplit(("", "", self.local(friendly_path(url.path.removeprefix("./"))), url.query, url.fragment))

    def link(self, item, source: str) -> tuple[str, dict[str, str]]:
        if not isinstance(item, dict):
            raise invalid(source, "Expected an object with href and label.")
        return self.href(item.get("href"), source), localized(item.get("label"), source, "label")

    def hero_image(self, item) -> str:
        if not isinstance(item, dict):
            raise invalid(HOME, "Expected an object for the hero image.")
        source = self.href(item.get("src"), HOME, external=False)
        if not urlsplit(source).path.startswith(self.local("assets/")):
            raise invalid(HOME, "The hero image must be in the site's assets directory.")
        alt = localized(item.get("alt"), HOME, "hero.alt")
        caption = text_blocks("figcaption", localized(item["caption"], HOME, "hero.caption")) if "caption" in item else ""
        return (
            f'<figure class="hero-image"><img src="{escape(source)}" alt="{escape(alt[self.language])}"'
            f' data-alt-ru="{escape(alt["ru"])}" data-alt-en="{escape(alt["en"])}"'
            f' fetchpriority="high">{caption}</figure>'
        )

    def render(self, name: str, **values: str) -> str:
        try:
            return Template(self.templates[name]).substitute(values)
        except (KeyError, ValueError) as exc:
            raise invalid(f"{self.root}/templates/{name}", f"Invalid theme placeholder. {exc}") from exc

    def layout(self, path: str, title: dict, description: dict, body: str) -> bytes:
        return (self.render(
            "layout.html", site_id=escape(self.workspace.site_id), lang=self.language,
            color_scheme=self.workspace.color_scheme, dock=self.workspace.dock,
            canonical=escape(self.workspace.base_url + "/" + friendly_path(path)),
            title_ru=escape(title["ru"]), title_en=escape(title["en"]), meta_title=escape(title[self.language]),
            meta_description=escape(description[self.language]), base_path=escape(self.mount),
            brand=spans(self.home["title"]), content=body,
            navigation="".join(f'<a href="{escape(href)}">{spans(label)}</a>' for href, label in self.menu),
        ).rstrip() + "\n").encode("utf-8")

    def post_link(self, slug: str) -> str:
        return self.local(f"blog/posts/{slug}.html")

    def journal_list(self, posts, *, covers: bool = False) -> str:
        items = []
        for post in posts:
            href = self.post_link(post["slug"])
            title = spans(post["title"])
            image = ""
            if covers and post.get("image"):
                href_image = post["image"]
                path = local_reference("blog/index.html", href_image, self.workspace.base_url)
                if path is None:
                    src = self.href(href_image, HOME)
                else:
                    url = urlsplit(href_image)
                    src = urlunsplit(("", "", self.local(quote(path, safe="/")), url.query, url.fragment))
                image = f'<img src="{escape(src)}" alt="" loading="lazy">'
            items.append(
                '<article class="journal-item">'
                f'{image}<div><time datetime="{escape(post["date"])}">{escape(post["date"])}</time>'
                f'<h3><a href="{escape(href)}">{title}</a></h3>'
                f'{text_blocks("p", post["description"])}'
                f'</div><span class="entry-arrow" aria-hidden="true">→</span></article>'
            )
        return "".join(items)

    def projects(self, cards: dict[str, dict], categories: dict[str, dict]) -> str:
        if not cards:
            return '<div id="projects"></div>'
        active = dict.fromkeys(card["category"] for card in cards.values() if card.get("category") in categories)
        filters = ""
        if len(active) > 1:
            labels = {"all": {"ru": "Все", "en": "All"}, **{code: categories[code] for code in active}}
            filters = '<div class="category-filters">' + "".join(
                f'<button type="button" data-filter="{escape(code)}" aria-pressed="{"true" if code == "all" else "false"}">'
                f'{spans(label)}</button>' for code, label in labels.items()
            ) + "</div>"
        rows = []
        for slug, card in cards.items():
            label = escape(card["title"])
            target = next((card[key] for key in ("landingUrl", "demoUrl", "docsUrl", "repoUrl") if card.get(key)), None)
            label = f'<a href="{escape(self.href(target, HOME))}">{label}</a>' if target else label
            image = f'<img src="{escape(self.href(card["image"], HOME))}" alt="" loading="lazy">' if card.get("image") else ""
            code = card.get("category") or ""
            category = text_blocks("p", categories[code], "collection-category") if code in categories else ""
            summary = text_blocks("p", card["summary"]) if any(card["summary"].values()) else ""
            rows.append(
                f'<article class="collection" id="project-{escape(slug)}" data-category="{escape(code)}">'
                f'{image}<div class="collection-text">{category}<h3>{label}</h3>{summary}</div></article>'
            )
        return (
            '<section id="projects" class="site-section" aria-labelledby="projects-title">'
            f'<div class="section-title"><h2 id="projects-title">{spans(self.home["projects_title"])}</h2>{filters}</div>'
            '<div class="collections">' + "".join(rows) + "</div></section>"
        )

    def notifications(self, notices) -> str:
        if not notices:
            return ""
        items = []
        for notice in reversed(notices):
            title = spans(notice["title"])
            if notice.get("url"):
                title = f'<a href="{escape(self.href(notice["url"], HOME))}">{title}</a>'
            items.append(f'<li><strong>{title}</strong>{text_blocks("p", notice["text"])}</li>')
        label = spans({"ru": "Обновления", "en": "Updates"})
        return f'<details class="site-news"><summary>{label}</summary><ul>{"".join(items)}</ul></details>'

    def previous_next(self, posts: list[dict], index: int) -> str:
        links = []
        for direction, position, label in (
            ("previous", index - 1, {"ru": "Предыдущая запись", "en": "Previous entry"}),
            ("next", index + 1, {"ru": "Следующая запись", "en": "Next entry"}),
        ):
            if 0 <= position < len(posts):
                post = posts[position]
                links.append(
                    f'<a class="entry-{direction}" href="{escape(self.post_link(post["slug"]))}">'
                    f'{text_blocks("small", label)}{text_blocks("strong", post["shortTitle"])}</a>'
                )
        return '<nav class="entry-nav" data-i18n-label="entry-nav">' + "".join(links) + "</nav>" if links else ""

    def pages(self, catalog: Catalog, cards: dict[str, dict], categories: dict[str, dict], generated: dict) -> dict:
        title = self.home["title"]
        tagline = self.home["intro"]
        posts = list(catalog.articles.values())
        action = ""
        if self.action:
            href, label = self.action
            action = f'<a class="primary-link" href="{escape(href)}">{spans(label)}<span aria-hidden="true"> ↗</span></a>'
        journal = ""
        if posts:
            journal = (
                f'<section class="site-section journal-section"><h2>{spans(self.home["journal_title"])}</h2>'
                f'{self.journal_list(posts[::-1][:3])}</section>'
            )
        home = self.render(
            "home.html", heading=spans(self.home["heading"]), intro=spans(tagline), action=action, hero=self.hero,
            projects=self.projects(cards, categories), journal=journal, notifications=self.notifications(catalog.notifications),
        )
        listing = self.render(
            "journal.html", heading=spans(self.home["journal_title"]),
            entries=self.journal_list(posts[::-1], covers=True) or text_blocks("p", {"ru": "Записей пока нет.", "en": "No entries yet."}),
        )
        journal_title = {lang: f"{self.home['journal_title'][lang]} · {title[lang]}" for lang in ("ru", "en")}
        output = {"index.html": self.layout("index.html", title, tagline, home),
                  "blog/index.html": self.layout("blog/index.html", journal_title, tagline, listing)}
        for index, post in enumerate(posts):
            path = f"blog/posts/{post['slug']}.html"
            if path in generated:
                body = generated[path].decode("utf-8") + self.previous_next(posts, index)
                full_title = {lang: f"{post['title'][lang]} · {title[lang]}" for lang in ("ru", "en")}
                output[path] = self.layout(path, full_title, post["description"], body)
        return output

    def public_assets(self, inputs: set[str]) -> dict[str, str]:
        prefix = self.root + "/assets/"
        return {
            "assets/" + relative_path(name.removeprefix(prefix), name): name
            for name in sorted(inputs) if name.startswith(prefix)
        }
