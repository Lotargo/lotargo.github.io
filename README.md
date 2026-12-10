# Lotargo GitHub Profile Landing

This repository contains the static GitHub Pages portfolio and publishing system for Lotargo.

Published site:

```text
https://lotargo.github.io
```

The public pages remain static-first: plain HTML, CSS, JavaScript, Markdown source copies, and ordinary binary assets served by GitHub Pages. Article reading does not require a backend or client-side framework. Shared visitor statistics, likes, and guest comments use Firebase Spark through an optional browser module.

The publishing toolchain can now take bilingual Markdown, metadata, and assets, generate deterministic article HTML, package the result, and install it through GitHub Actions.

## Repository Structure

```text
index.html                         Main portfolio landing page
blog/index.html                    Blog index page
content/articles/                  Article Bundle v1 sources
content/legacy/                    Archived article HTML and Markdown
content/projects/                  Portfolio cards
content/site/                      Categories, notifications, and public message links
blog/posts/                        Installed HTML retained for the rollback build
blog/content/                      Installed sources retained for the rollback build
blog/assets/                       Installed media retained for the rollback build
assets/css/styles.css              Main visual system
assets/css/image-viewer.css        Galleries and fullscreen image viewer
assets/js/site-preferences.js      Theme, language, and dock position before first paint
assets/js/main.js                  Site controls, notifications, and project cards
assets/js/projects.js              Portfolio registry for the rollback build
assets/js/blog-posts.js            Blog registry for the rollback build
assets/js/blog-index.js            Blog index renderer
assets/js/blog-post.js             Article helpers and Previous/Next navigation
assets/js/image-viewer.js          Reusable lightbox and gallery navigation
assets/js/notifications.js         Notification builder from the blog manifest
scripts/render_article.py          Markdown-to-HTML renderer
scripts/publish_article.py         High-level render/validate/pack/install CLI
scripts/article_bundle.py          Low-level bundle validator and installer
scripts/import_asset_bundle.py     Legacy Base64 asset importer
templates/article.html             Shared bilingual article template
requirements-publishing.txt        Pinned publishing-only dependency
schemas/article-bundle.schema.json Machine-readable bundle manifest schema
instructions/                      Task-specific human and AI publishing skills
docs/                              Publishing standards and project documentation
.article-import/                   Temporary CI staging directory, created when needed
PROFILE_README_SNIPPET.md          Snippet for the GitHub profile README
v0_PROMPT.md                       Historical reference prompt
```

## Local Site CLI

Install the engine into a Python 3.12+ environment from the repository root.

```bash
python -m pip install -e ".[mcp]"
lotargo doctor
lotargo status --short
lotargo validate
lotargo preview article:pocket-16bit
lotargo build
```

`python -m lotargo` is an alternative to the installed command. The CLI uses the
nearest `lotargo.toml`, and `--root` selects a specific site. Put `--json` before
the command for machine-readable output. `lotargo validate --staged` reads the
profile and public content from the Git index.

`lotargo build` assembles the installed site in `.pages-source/`. Preview serves
its own temporary tree on loopback with live Firebase disabled. Stop the
preview with Ctrl+C. GitHub Pages snapshot preparation uses the existing
deployment workflow.

### A separate site

Install the engine once, then initialize the site's own directory and local Git
repository.

```bash
lotargo init ../my-journal --theme field --site-id my-journal --base-url https://my-journal.example/notes
lotargo --root ../my-journal preview
```

The new site owns its profile, categories, navigation, content and theme files.
The preview binds to loopback and uses the path from the site's base URL.
Edit home or navigation data with `lotargo site edit`, or edit files directly.
For a separate MCP connection, run `lotargo --root ../my-journal mcp serve`.
See [Directory themes](docs/DIRECTORY_THEMES.md).

### Project cards

Projects are edited in `content/projects/<slug>/project.json`. The local build
generates the project's JavaScript registry from these records in display order.
Category labels and icons come from `content/site/categories.json`.

```bash
lotargo project new weaver --title Weaver --repo Lotargo/Weaver --category RAG
lotargo project edit weaver
lotargo preview --drafts
lotargo project publish weaver
lotargo validate project:weaver
git add -- content/projects/weaver
git commit -m "Add the Weaver project"
```

Set `VISUAL` or `EDITOR` for interactive edits. Use `project edit --from FILE`
with a complete project JSON document for scripted edits. Use
`lotargo asset add project:weaver cover.webp` and set `image` to the returned
`assets/cover.webp` path to give the card its own cover.
`lotargo asset check` reports missing project media and unused attachments.

`project publish` changes the card's visibility in the next local build.
`project import github:OWNER/NAME` reads public repository metadata and starts
a draft. `project sync` reports metadata changes and `--apply` writes them.
[GitHub repository metadata endpoint](https://docs.github.com/en/rest/repos/repos?apiVersion=2022-11-28#get-a-repository)

### Blog sources

Edit bundle manifests and their Markdown in `content/articles/<slug>/`. The
`entry.json` next to each manifest holds local visibility, display order,
related projects, and any cover carried over from the old index. The seven
older articles use the archived HTML and Markdown in `content/legacy/`.
The Sonata learning report also uses its installed HTML to preserve its
published layout and metadata.

Local builds generate the blog index and its notifications from these
records and `content/site/notifications.json`. The existing message links
come from `content/site/telegram-publications.json`. The migration and local
build do not send Telegram messages.

To repeat the migration from an installed blog revision, run these commands
from the same local migration branch.

```bash
lotargo migrate plan
lotargo migrate apply --plan .lotargo/migration-plan.json
lotargo validate
lotargo build
```

The plan records the Git revision, source and destination paths, file
hashes, and HTML comparisons. Reapplying the same plan writes zero files
when the migrated content matches. The Pages workflow assembles the same public
tree from the checked-out release commit.

### Git history

Use the Git index to assemble a release commit. An edit made after staging stays
in the working copy.

```bash
lotargo article import examples/article-bundle
lotargo article publish example-article
lotargo add article:example-article
lotargo diff --staged
lotargo commit -m "Add the example article"
lotargo push --dry-run
```

`lotargo log article:example-article` and `lotargo show <rev> article:example-article`
include installed history from before the migration. `lotargo restore article:example-article
--source <rev>` previews the change. Add `--apply` to restore only that article
in the working copy.

## The Blog As A Publishing Engine

Markdown is the semantic source of an article. HTML is a generated publication artifact.

```text
article.json + ru.md + en.md + assets
                  ↓
        deterministic renderer
                  ↓
       styled bilingual article.html
                  ↓
      bundle validation and import
                  ↓
        plain GitHub Pages output
```

The renderer applies the existing site design and automatically creates:

- the article shell, toolbar, header, footer, and metadata;
- Russian and English content blocks;
- the canonical H1 from `article.json`;
- a lead paragraph from the first Markdown paragraph;
- headings, lists, blockquotes, tables, fenced code, links, and footnotes;
- editorial figures from standalone Markdown images;
- lightbox galleries from consecutive standalone images;
- article asset URLs from simple `assets/<file>` Markdown paths;
- fallback Previous/Next navigation later normalized by the shared manifest.

A source file may still contain frontmatter or its own H1. The renderer removes those duplicate presentation elements and uses `article.json` as the canonical metadata source.

Legacy hand-authored HTML remains supported. A bundle is rendered automatically when it contains a `render` object or when its declared HTML file is missing.

## Install Publishing Dependencies

The dependency is used only by the publishing tools, not by the public website:

```bash
python -m pip install -r requirements-publishing.txt
```

The renderer uses the pinned Python-Markdown package with its maintained extensions for tables, fenced code, footnotes, attribute lists, and related Markdown features.

## Article Bundle Standard

Use the [Blog Publishing CLI and MCP](docs/BLOG_PUBLISHING_MCP.md) to preview bundles, publish articles with assets, and send Rich Messages to the Telegram channel.

A complete article can be transported as:

```text
expanded directory
bundle.zip
bundle.tar.gz
bundle.tgz
bundle.b64
```

Base64 remains supported for text-only tools. When normal binary upload is possible, ZIP or TAR.GZ is preferred.

Canonical Markdown-first layout:

```text
my-article/
├── article.json
├── content/
│   ├── ru.md
│   └── en.md
└── assets/
    ├── cover.avif
    ├── gallery-01.avif
    └── diagram.svg
```

`article.html` is generated before validation, packing, or installation.

Minimal render configuration:

```json
{
  "html": "article.html",
  "render": {
    "engine": "markdown",
    "template": "default"
  }
}
```

Full standard and example:

```text
docs/ARTICLE_BUNDLE_STANDARD.md
schemas/article-bundle.schema.json
examples/article-bundle/
```

## Publishing CLI

Render an expanded bundle:

```bash
python scripts/publish_article.py render ./my-article
```

Render when needed and validate:

```bash
python scripts/publish_article.py validate ./my-article
python scripts/publish_article.py validate ./bundle.zip
python scripts/publish_article.py validate ./bundle.b64
```

Pack ZIP:

```bash
python scripts/publish_article.py pack ./my-article \
  --archive-format zip \
  --transport binary \
  --output ./bundle.zip
```

Pack TAR.GZ:

```bash
python scripts/publish_article.py pack ./my-article \
  --archive-format tar.gz \
  --transport binary \
  --output ./bundle.tar.gz
```

Pack Base64 for a text-only transport:

```bash
python scripts/publish_article.py pack ./my-article \
  --archive-format zip \
  --transport b64 \
  --output ./bundle.b64
```

Install directly into a local checkout:

```bash
python scripts/publish_article.py install ./bundle.zip --root .
```

The lower-level `scripts/article_bundle.py` remains available for legacy bundles that already contain final HTML and do not need rendering.

## Automated Bundle Publishing

Use `article_preview` to review the article and any Telegram edition. After
approval, `article_publish` stages the verified ZIP and its request in
`.article-import/<slug>/`. The workflow rechecks the approval against the exact
source commit, installs the package in `content/articles/<slug>/`, and records
the installation commit used for Pages.

Ordinary content pushes request a Pages build. An approved bundle requests
Telegram delivery only after its Pages deployment succeeds. For a separate
message or an installed article, use `lotargo telegram preview FILE` or
`lotargo telegram preview article:SLUG`, then use the exact preview ID with
`lotargo telegram publish`. Review the channel, content and action before
requesting delivery.

## Markdown Image Rules

Use ordinary Markdown and keep images where they belong in the narrative:

```md
## Visual direction

The first screen should immediately feel like a game.

![Main screen concept](assets/main-screen.avif "Main screen concept")
```

One standalone image becomes an editorial figure. Consecutive standalone images become a responsive gallery:

```md
![Apartment](assets/apartment.avif "Evening apartment")

![Classroom](assets/classroom.avif "Daytime classroom")

![Park](assets/park.avif "Park at sunset")
```

The optional Markdown image title becomes the visible caption. When no title is supplied, alt text is used as the caption.

Store real binary images in the bundle. Do not embed large raster images as Base64 inside published HTML or SVG.

## Publishing Skills

Human- and AI-readable task instructions live in:

```text
instructions/skills/
```

Available skills:

```text
render-markdown-article Render Markdown into the shared bilingual article template
publish-binary-bundle  Package and upload ZIP/TAR.GZ/TGZ/Base64
publish-with-cli       Work from a terminal or coding-agent checkout
publish-manually       Edit repository files without the importer
write-blog-article     Draft and structure the actual article
prepare-article-images Generate, export, name, and integrate visual assets
review-publication     Perform editorial, desktop, mobile, and lightbox QA
```

Start with:

```text
instructions/README.md
```

The repository intentionally does not use `AGENTS.md`. Task-specific skills provide narrower operational context.

## Blog Metadata Automation

The build generates `assets/js/blog-posts.js` from the published entries and
`content/site/notifications.json`. The output drives the blog cards,
previous and next links, and the landing-page notification center. Edit
article metadata in `content/articles/<slug>/article.json` and order in
`entry.json`. See [Adding Blog Articles](docs/ADDING_BLOG_ARTICLES.md).

## Firebase Engagement

The shared site script loads visits, per-article views, likes, and moderated guest comments from Firebase. Data belongs to the Firebase project and survives website deployments. Anonymous Authentication provides a browser session without a reader registration form.

Configuration is in `assets/js/firebase-config.js`; rules and the comment index are in `firebase/`. The runtime is in `assets/js/engagement/`. `tools/firebase/` contains emulator checks; its GitHub Actions workflow only tests the demo project and does not deploy Firebase changes.

Setup, metric definitions, moderation, free-plan limits, verification and remaining acceptance steps: [Firebase engagement](docs/FIREBASE_ENGAGEMENT.md).

Pages build snapshots, temporary read credentials and scheduled publication: [Pages snapshots](docs/PAGES_SNAPSHOTS.md).

## Image Galleries

Blog images open in a reusable fullscreen viewer with keyboard controls, captions, counters, and gallery navigation.

Documentation:

```text
docs/IMAGE_GALLERIES.md
instructions/skills/prepare-article-images/SKILL.md
```

## Editing Project Cards

Project card data lives in:

```text
assets/js/projects.js
```

Each project entry can define:

```js
title
category
status
description
proof
stack
image
landingUrl
repoUrl
demoUrl
docsUrl
```

Project images are normally stored in `assets/img/` and use relative paths from the site root.

## Local Preview And Testing

A local static server catches path, asset, caching, and browser-loading problems.

```powershell
python -m http.server 4173
```

Windows launcher:

```powershell
py -m http.server 4173
```

Or Node.js:

```powershell
npx --yes http-server . -p 4173 -c-1
```

Open:

```text
http://127.0.0.1:4173/
http://127.0.0.1:4173/blog/
http://127.0.0.1:4173/blog/posts/<slug>.html
```

Use the full review procedure in `instructions/skills/review-publication/SKILL.md`.

## Deployment Through GitHub Pages

In the repository's Pages settings, use **GitHub Actions** as the source.
`deploy-pages.yml` assembles `.pages-source/` from a specific commit of the
publication branch, prepares the snapshot and deploys the resulting artifact.
`lotargo deploy status --commit SHA` reports the source, installation and build
commits, with the run and result when GitHub has a matching release report.

The publication switch and the steps for reverting it are documented in
[Pages Release and Rollback](docs/PAGES_RELEASE.md).

## Profile README Button

`PROFILE_README_SNIPPET.md` contains the badge/snippet intended for the `Lotargo/Lotargo` profile README.

## Future Migration Note

`v0_PROMPT.md` is kept only as a historical reference. The current site does not depend on Next.js, Vite, Astro, Vercel, or another application framework.
