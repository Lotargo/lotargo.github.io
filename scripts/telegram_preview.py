#!/usr/bin/env python3
"""Compatibility imports for the publishing scripts."""

import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "src") not in sys.path:
    sys.path.insert(0, str(ROOT / "src"))

from lotargo.telegram_editions import (
    DEFAULT_SOURCES, DISTRIBUTION_FILENAME, LANGUAGE_RE, PRESENTATION_LIMITS,
    PROJECT_CAPTION_LIMIT, PROJECT_TEXT_LIMIT, TELEGRAM_CAPTION_HARD_LIMIT, TELEGRAM_TEXT_HARD_LIMIT,
    TelegramEdition, TelegramPreviewError, markdown_to_visible_text, validate_bundle_telegram_editions,
)
