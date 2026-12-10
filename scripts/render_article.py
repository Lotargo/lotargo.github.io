#!/usr/bin/env python3
"""Render a bilingual Lotargo blog article from Markdown sources.

The renderer consumes an expanded Article Bundle directory containing
`article.json` and Markdown sources. It writes the deterministic HTML artifact
declared by the manifest, usually `article.html`.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "src") not in sys.path:
    sys.path.insert(0, str(ROOT / "src"))

from lotargo.article_render import RenderError, render_bundle as render, render_markdown


def render_bundle(bundle_root: Path, template_path: Path | None = None) -> Path:
    return render(bundle_root, template_path or ROOT / "templates" / "article.html")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle_dir", type=Path, help="Expanded Article Bundle directory")
    parser.add_argument("--template", type=Path, default=None)
    return parser


def main() -> int:
    args = build_parser().parse_args()
    try:
        output = render_bundle(args.bundle_dir, args.template)
        print(f"Rendered article: {output}")
        return 0
    except RenderError as exc:
        print(f"render-article: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
