
# Article import queue

An approved article publication puts two files in a directory named for its
slug.

- bundle.zip contains the previewed Article Bundle v1.
- request.json records its fingerprint, archive hash and approved destinations.

The import workflow checks the archive against the Git commit that queued it.
It installs the package in content/articles and removes the consumed queue
entry. Pages generates the public HTML, Markdown and media paths. Any approved
Telegram edition goes through the delivery workflow after Pages succeeds.

Use lotargo article import for local directory or archive imports. See
[Article Bundle Standard](../docs/ARTICLE_BUNDLE_STANDARD.md).
