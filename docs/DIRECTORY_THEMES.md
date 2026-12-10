# Directory themes

Install Lotargo Engine in a Python environment, then initialize a site in an
empty directory. The bundled Field theme is copied into the site's worktree.

```bash
lotargo init ./field-journal --theme field --site-id field-journal \
  --base-url https://field-journal.example/notes
cd field-journal
lotargo validate
lotargo build
lotargo preview --port 4186
```

Open [the local preview](http://127.0.0.1:4186/notes/). The public build is in `.pages-source`.
The base URL gives the site its public canonical address and the preview its
path. An example domain is suitable for local development.

## Site data

| File | Purpose |
| --- | --- |
| lotargo.toml | Site ID, base URL, theme, default language, colors and integrations |
| content/site/home.json | Titles, introduction, optional hero image and primary link |
| content/site/navigation.json | Ordered navigation links and labels |
| content/site/categories.json | Collection categories and bilingual labels |
| content/site/notifications.json | Site announcements |
| content/articles/ | Article Bundle v1 manifests, entries and Markdown |
| content/projects/ | Project records |

Home and link labels carry ru and en strings. Local navigation targets are
relative to the site root. Use blog/ for the journal and #projects for the
collections section. The hero image goes under assets/ with alt text in both
languages. Place public media under assets or inside a project or article.

Use site edit followed by home, navigation, categories or notifications to
change a JSON file. The --from FILE option accepts a complete record or list.
To change the default dock, use lotargo config set ui.dock left. Rebuild or
restart the preview after editing.

## Theme files

Set site.theme in the profile to the name of a directory under themes.
That directory contains four UTF-8 templates under templates.

| Template | Role |
| --- | --- |
| layout.html | HTML document, metadata, menus and page content |
| home.html | Hero, collections, recent articles and announcements |
| journal.html | Journal index |
| article.html | Bilingual article content rendered from Markdown |

The Field theme shows the placeholders available to each template. The
templates use Python's string.Template dollar placeholders. A double dollar
sign gives a literal dollar sign. Theme assets are copied from the theme's
assets directory to the public assets directory. Site media can be stored in
the site's own assets directory.

For an existing Lotargo checkout, the installed layout supplies the theme
when themes/lotargo is absent. New profiles start with both integrations
disabled. The Field theme uses local assets and site-scoped browser
preferences.

## MCP

Start the site server with lotargo --root PATH mcp serve. It exposes
validation, local preview, project edits, article drafts and scoped Git
operations for that site. A preview created through MCP runs on loopback
while that MCP server is open. site_push defaults to a dry run.
