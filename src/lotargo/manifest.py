from __future__ import annotations

import json
from functools import cache
from pathlib import Path
from typing import Any


@cache
def schema_validator(path: Path):
    from jsonschema import Draft202012Validator
    from jsonschema.exceptions import SchemaError
    from referencing import Registry

    schema = json.loads(path.read_text(encoding="utf-8"))
    try:
        Draft202012Validator.check_schema(schema)
    except SchemaError as exc:
        raise ValueError("Invalid Article Bundle v1 schema.") from exc
    return Draft202012Validator(
        schema, format_checker=Draft202012Validator.FORMAT_CHECKER, registry=Registry(),
    )


def check_article_manifest(raw: Any, validator) -> None:
    from referencing.exceptions import Unresolvable

    if not isinstance(raw, dict):
        raise ValueError("article.json must contain a JSON object")
    normalized = {"html": "article.html", **raw}
    if isinstance(raw.get("post"), dict):
        normalized["post"] = {"notify": False, **raw["post"]}
    try:
        error = next(validator.iter_errors(normalized), None)
    except Unresolvable as exc:
        raise ValueError("The Article Bundle schema has an unresolved reference.") from exc
    if error is not None:
        raise ValueError(f"article.json {error.json_path}: {error.message}")
