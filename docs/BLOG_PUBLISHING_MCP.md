# Blog publishing CLI and MCP

The `lotargo-blog` MCP server and its CLI share the repository's [Article Bundle Standard](ARTICLE_BUNDLE_STANDARD.md). GitHub Actions uses the existing Telegram bot credential to publish through [@lotargo_github_io_bot](https://t.me/lotargo_github_io_bot) in [@lotargo_blog](https://t.me/lotargo_blog). Local clients use the signed-in GitHub CLI account.

Publishing requires explicit approval for the specific draft and destinations. Deployment depends on the publishing code being present on GitHub `main`.

## Setup

Install Python 3.12 or newer and authenticate the GitHub CLI with repository and workflow access. From the repository root on Windows, run:

```powershell
python -m venv .venv-publishing
.\.venv-publishing\Scripts\python.exe -m pip install -r requirements-blog-mcp.txt
gh auth status
```

With uv, the equivalent is `uv venv .venv-publishing` followed by `uv pip install --system-certs --python .venv-publishing/Scripts/python.exe -r requirements-blog-mcp.txt`.

In the examples below, `$python` is the environment's Python executable.

```powershell
$python = (Resolve-Path .venv-publishing/Scripts/python.exe).Path
$entry = (Resolve-Path scripts/blog_mcp.py).Path
codex mcp add lotargo-blog -- $python -B $entry serve
agy mcp add lotargo-blog -- $python -B $entry serve
```

For OpenCode 1.x add a project or user entry. Set both paths to their absolute values. On Windows, forward slashes are valid in the JSON file.

```json
{
  "mcp": {
    "lotargo-blog": {
      "type": "local",
      "enabled": true,
      "command": ["C:/path/to/repo/.venv-publishing/Scripts/python.exe", "-B", "C:/path/to/repo/scripts/blog_mcp.py", "serve"]
    }
  }
}
```

For an MCP client with a `mcpServers` settings object, use the same Python executable in `command` and use `["-B", "<absolute path>/scripts/blog_mcp.py", "serve"]` in `args`. On macOS and Linux, the environment executable is `.venv-publishing/bin/python`. The CLI commands also work directly from a terminal.

## Article with assets

1. Copy [the sample bundle](../examples/article-bundle/), set the slug and metadata, and write the Russian and English Markdown sources. Put images and the other article assets in the bundle's `assets/` directory and reference them in Markdown.
2. Run `article_preview`, or run the CLI equivalent. Use `--output` to place a browser preview in a dedicated local directory. Its files can be served with `python -m http.server --bind 127.0.0.1 --directory <preview-directory>`.
3. After the site and any Telegram edition are approved, call `article_publish` with that preview ID. It stages the bundle in GitHub and returns the commit and Actions link. A change to a submitted source, generated page, or asset changes the ID.
4. Follow the staging commit in Actions. The importer installs the bundle, processes the Telegram edition, and triggers GitHub Pages after a successful import run.

```powershell
& $python -B $entry article-preview F:/drafts/my-article --output F:/drafts/preview
& $python -B $entry article-publish F:/drafts/my-article <preview-id>
& $python -B $entry status --commit <staging-commit>
```

To opt into Rich Messages, add a dedicated Telegram Markdown source and a presentation to `article.json`. The filenames below are examples.

```json
{
  "sources": {
    "ru": "content/ru.md",
    "en": "content/en.md",
    "tg-RU": "content/telegram.md"
  },
  "distribution": {
    "telegram": {
      "ru": {
        "presentation": "rich-html",
        "cover": "assets/cover.png"
      }
    }
  }
}
```

Use `"cover": "auto"` to select the article's existing cover or `"cover": null` for text and a button. The publisher uploads a bundled cover with the Rich Message and adds a URL button to the full article. Choose a JPEG, PNG, or WebP cover. For a website-only article set `distribution.telegram.ru.enabled` to `false`. An already installed article can be processed through the `telegram_article` tool or the `telegram-article` CLI command using its slug.

## Standalone Telegram post

Write a UTF-8 HTML file using [Telegram Rich HTML](https://core.telegram.org/bots/api#rich-html-style). For example:

```html
<h1>Заметка о новой статье</h1>
<p>Короткий анонс и один повод открыть статью.</p>
<tg-button-row>
  <tg-button type="url" style="primary" url="https://lotargo.github.io/blog/">Открыть блог</tg-button>
</tg-button-row>
```

Standalone posts can reference media at public HTTPS URLs. Bundled cover uploads are available through the article route. Preview the HTML and, after approval, queue it with the returned ID. The Actions run records the resulting Telegram message link.

```powershell
& $python -B $entry telegram-preview F:/drafts/announcement.html
& $python -B $entry telegram-publish F:/drafts/announcement.html <preview-id>
```
