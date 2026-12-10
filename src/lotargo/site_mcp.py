
"""Expose the local site commands through a separate MCP server."""

from __future__ import annotations

from argparse import Namespace
from contextlib import ExitStack
from threading import Thread

from .adapters.git import read_status, require_git_root
from .article_cli import run_article
from .build import validate
from .git_cli import run_git_command
from .project_cli import get_catalog, record_write, run_project
from .project_writes import apply_writes, revision
from .projects import check_project, check_slug
from .workspace import OperationError, Workspace


def report(command, operation) -> dict:
    try:
        result = operation()
        data, warnings = result if isinstance(result, tuple) else (result, ())
        errors = []
    except OperationError as exc:
        data, warnings, errors = None, (), [exc.diagnostic]
    except (OSError, UnicodeError) as exc:
        data, warnings, errors = None, (), [{"code": "IO_ERROR", "message": str(exc)}]
    return {"api_version": 1, "command": command, "ok": not errors,
            "data": data, "warnings": list(warnings), "errors": errors}


def serve(workspace: Workspace) -> None:
    try:
        from mcp.server.fastmcp import FastMCP
        from mcp.types import ToolAnnotations
    except ImportError as exc:
        raise OperationError("MCP_UNAVAILABLE", "Install the engine with its mcp extra.", exit_code=4) from exc
    from .cli import preview_site, validate_index

    root = workspace.root
    mcp = FastMCP("lotargo-site", log_level="WARNING", instructions=(
        "Manage the current site and its Git history. Use site_push in dry-run mode to review a destination."
        " A real push requires the user's approval for that destination and revision."
    ))
    readonly = ToolAnnotations(readOnlyHint=True)

    def cli_git(command, **args):
        return report(command, lambda: run_git_command(workspace, Namespace(command=command, **args)))

    with ExitStack() as previews:
        @mcp.tool(annotations=readonly)
        def site_status() -> dict:
            """Read the status of the site's Git worktree and index."""
            def status():
                if require_git_root(root) != root:
                    raise OperationError("GIT_ROOT_MISMATCH", "The site profile must be at the Git worktree root.")
                return read_status(root)
            return report("status", status)

        @mcp.tool(annotations=readonly)
        def site_validate(entity: str | None = None, staged: bool = False) -> dict:
            """Validate an entity or the whole site from the worktree or Git index."""
            return report("validate", lambda: validate_index(root, entity) if staged else validate(workspace, entity))

        @mcp.tool()
        def site_preview(entity: str | None = None, drafts: bool = False) -> dict:
            """Serve an isolated preview on a local port for this MCP session."""
            def start():
                server, data = previews.enter_context(preview_site(workspace, entity, 0, include_drafts=drafts))
                worker = Thread(target=server.serve_forever, daemon=True)
                worker.start()
                previews.callback(server.shutdown)
                return data
            return report("preview", start)

        @mcp.tool(annotations=readonly)
        def project_list(include_archived: bool = False) -> dict:
            """List the site's managed projects."""
            return report("project list", lambda: run_project(workspace, Namespace(action="list", all=include_archived)))

        @mcp.tool()
        def project_upsert(project: dict, dry_run: bool = False) -> dict:
            """Validate and write a complete project record in the local worktree."""
            def upsert():
                slug = project.get("slug")
                if not isinstance(slug, str):
                    raise OperationError("INVALID_SLUG", "Use a lowercase kebab-case project slug.", field="slug")
                check_slug(slug)
                expected_revision = revision(root)
                catalog = get_catalog(workspace, recover_pending=not dry_run)
                previous = catalog.projects.get(slug)
                check_project(workspace, project, slug, catalog.categories)
                return {"project": project, **apply_writes(
                    root, [record_write(project, previous)], expected_revision, dry_run=dry_run,
                )}
            return report("project upsert", upsert)

        @mcp.tool()
        def article_draft(slug: str, title: str | None = None, projects: list[str] | None = None,
                          dry_run: bool = False) -> dict:
            """Create the same bilingual draft as the article new command."""
            return report("article new", lambda: run_article(workspace, Namespace(
                action="new", slug=slug, title=title, project=projects or [], dry_run=dry_run,
            )))

        @mcp.tool(annotations=readonly)
        def site_diff(entity: str | None = None, staged: bool = False) -> dict:
            """Show Git changes for the site or one entity."""
            return cli_git("diff", entity=entity, staged=staged)

        @mcp.tool()
        def site_stage(entities: list[str], dry_run: bool = False) -> dict:
            """Stage named entities or the site directory."""
            return cli_git("add", entities=entities, dry_run=dry_run)

        @mcp.tool()
        def site_commit(message: str) -> dict:
            """Validate and commit the existing Git index."""
            return cli_git("commit", message=message)

        @mcp.tool()
        def site_push(remote: str | None = None, branch: str | None = None, dry_run: bool = True) -> dict:
            """Review or push to a named Git remote and branch."""
            targets = [remote or workspace.remote] if remote or branch else []
            if branch:
                targets.append(branch)
            return cli_git("push", targets=targets, set_upstream=False, dry_run=dry_run)

        mcp.run(transport="stdio")
