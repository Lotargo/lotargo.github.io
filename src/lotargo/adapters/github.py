from __future__ import annotations

import json
import re
from urllib.error import URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from .. import __version__
from ..workspace import OperationError, REPOSITORY_PATTERN


def repository_name(value: str) -> str:
    if re.fullmatch(REPOSITORY_PATTERN, value) is None or value.split("/")[1] in (".", ".."):
        raise OperationError("INVALID_REPOSITORY", "Expected a GitHub repository in OWNER/NAME form.")
    return value


class RepositoryRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        destination = urlsplit(newurl)
        if destination.scheme != "https" or destination.netloc != "api.github.com":
            raise URLError("Unexpected redirect from the GitHub metadata endpoint")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def read_repository(repository: str) -> dict:
    repository_name(repository)
    request = Request(f"https://api.github.com/repos/{repository}", headers={
        "Accept": "application/vnd.github+json",
        "User-Agent": f"lotargo-engine/{__version__}",
        "X-GitHub-Api-Version": "2022-11-28",
    })
    try:
        with build_opener(RepositoryRedirects()).open(request, timeout=15) as response:
            data = json.loads(response.read(1024 * 1024))
    except (OSError, ValueError) as exc:
        raise OperationError(
            "GITHUB_UNAVAILABLE", f"Could not read public GitHub metadata for {repository!r}.", exit_code=4,
        ) from exc
    if not isinstance(data, dict) or data.get("private") is not False or data.get("visibility", "public") != "public":
        raise OperationError("REPOSITORY_NOT_PUBLIC", "Only public GitHub repositories can be imported.", exit_code=4)
    name = data.get("full_name")
    if not isinstance(name, str) or re.fullmatch(REPOSITORY_PATTERN, name) is None:
        raise OperationError("GITHUB_RESPONSE", "GitHub returned an invalid repository name.", exit_code=4)
    metadata = {
        "repository": name,
        "archived": data.get("archived") is True,
        "description": data.get("description") if isinstance(data.get("description"), str) else None,
    }
    if type(data.get("id")) is int and data["id"] > 0:
        metadata["id"] = data["id"]
    return metadata
