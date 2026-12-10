from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
import tempfile
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit

from . import __version__
from .adapters.git import git_root, materialize_index, read_status, repository_for_remote, require_git_root
from .article_cli import add_article_commands, run_article
from .build import build, prepare_tree, source_input, state_directory, validate
from .migrate import migrate
from .git_cli import COMMANDS as GIT_COMMANDS, add_git_commands, run_git_command
from .release import deploy_status
from .files import ordinary_path
from .project_cli import add_project_commands, run_asset, run_project
from .site_cli import add_site_commands, init_site, run_config, run_site
from .workspace import OperationError, Workspace, read_workspace, workspace_root


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise OperationError("USAGE", message)


def parser() -> Parser:
    cli = Parser(prog="lotargo", description="Build and manage a bilingual static site.")
    cli.add_argument("--root", type=Path, help="directory containing lotargo.toml")
    cli.add_argument("--json", action="store_true", help="write a JSON result")
    commands = cli.add_subparsers(dest="command", required=True)
    commands.add_parser("version", help="show the engine version")
    commands.add_parser("doctor", help="check the workspace and available tools")
    status = commands.add_parser("status", help="show local Git changes and upstream state")
    status.add_argument("--short", action="store_true")
    validate_command = commands.add_parser("validate", help="validate installed public content")
    validate_command.add_argument("entity", nargs="?")
    validate_command.add_argument("--staged", action="store_true", help="validate exactly the Git index")
    commands.add_parser("build", help="assemble a local .pages-source directory")
    preview = commands.add_parser("preview", help="serve a separate local public preview")
    preview.add_argument("entity", nargs="?")
    preview.add_argument("--drafts", action="store_true")
    preview.add_argument("--port", type=int, default=0, help="loopback port (default: choose a free port)")
    migration = commands.add_parser("migrate", help="move the installed blog into content")
    actions = migration.add_subparsers(dest="action", required=True)
    actions.add_parser("plan", help="record a migration plan from the checked-out Git revision")
    apply = actions.add_parser("apply", help="apply a verified migration plan locally")
    apply.add_argument("--plan", type=Path, required=True)
    apply.add_argument("--dry-run", action="store_true")
    deploy = commands.add_parser("deploy", help="read Pages release status")
    deploy_status_command = deploy.add_subparsers(dest="action", required=True).add_parser("status")
    deploy_status_command.add_argument("--commit")
    deploy_status_command.add_argument("--watch", action="store_true")
    telegram = commands.add_parser("telegram", help="preview and request Telegram delivery")
    telegram_actions = telegram.add_subparsers(dest="action", required=True)
    for action in ("preview", "publish"):
        entry = telegram_actions.add_parser(action)
        entry.add_argument("source")
        entry.add_argument("--commit")
        entry.add_argument("--action", dest="delivery_action", default="upsert",
                           choices=("upsert", "publish", "edit", "replace"))
        if action == "publish":
            entry.add_argument("--preview-id", required=True)
    add_project_commands(commands)
    add_git_commands(commands)
    add_article_commands(commands)
    add_site_commands(commands)
    mcp = commands.add_parser("mcp", help="serve the site tools over MCP")
    mcp.add_subparsers(dest="action", required=True).add_parser("serve")
    return cli


def doctor(workspace: Workspace) -> tuple[dict, list[dict]]:
    tools = {}
    for name in ("git", "gh", "node"):
        executable = shutil.which(name)
        version = None
        if executable:
            try:
                result = subprocess.run(
                    [executable, "--version"], cwd=workspace.root,
                    capture_output=True, encoding="utf-8", errors="replace", timeout=5,
                )
                if result.returncode == 0:
                    version = next(iter(result.stdout.splitlines()), None)
            except (OSError, subprocess.SubprocessError):
                pass
        tools[name] = {"available": executable is not None, "version": version}
    has_git = tools["git"]["available"]
    worktree = git_root(workspace.root) if has_git else None
    configured = repository_for_remote(workspace.root, workspace.remote) if worktree else None
    warnings = []
    if worktree != workspace.root:
        warnings.append({
            "code": "GIT_WORKTREE",
            "message": "Git status and staged validation require the site profile at the worktree root.",
        })
    if workspace.repository and (configured or "").casefold() != workspace.repository.casefold():
        warnings.append({
            "code": "REMOTE_MISMATCH",
            "message": f"The local Git remote {workspace.remote!r} does not match the site profile.",
        })
    return {
        "root": str(workspace.root), "engine_version": __version__,
        "python": ".".join(map(str, sys.version_info[:3])), "schema_version": workspace.schema_version,
        "site": workspace.site_id, "base_url": workspace.base_url, "theme": workspace.theme,
        "languages": workspace.languages, "default_language": workspace.default_language, "ui": {"dock": workspace.dock, "color_scheme": workspace.color_scheme},
        "git_root": str(worktree) if worktree else None, "remote": workspace.remote,
        "publish_branch": workspace.publish_branch, "repository": workspace.repository,
        "remote_repository": configured,
        "integrations": {
            "engagement": workspace.engagement,
            "telegram": workspace.telegram_enabled,
            "telegram_channel": workspace.telegram_channel if workspace.telegram_enabled else None,
        },
        "tools": tools,
        "offline_commands": ["init", "doctor", "status", "validate", "build", "preview", "migrate", "site", "config"],
    }, warnings


class PreviewHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def list_directory(self, path):
        self.send_error(404)
        return None


@contextmanager
def preview_site(workspace: Workspace, selector: str | None, port: int, *, include_drafts: bool = False):
    if not 0 <= port <= 65535:
        raise OperationError("USAGE", "Preview port must be between 0 and 65535.")
    state = state_directory(workspace.root)
    with tempfile.TemporaryDirectory(prefix="preview-", dir=state) as directory:
        server_root = Path(directory) / "public"
        mount = [part for part in unquote(urlsplit(workspace.base_url).path).split("/") if part]
        target = server_root.joinpath(*mount)
        report = prepare_tree(workspace, target, selector, preview=True, include_drafts=include_drafts)
        handler = partial(PreviewHandler, directory=str(server_root))
        try:
            server = ThreadingHTTPServer(("127.0.0.1", port), handler)
        except OSError as exc:
            raise OperationError("PREVIEW_BIND_FAILED", "Could not open the local preview port.", exit_code=4) from exc
        with server:
            port = server.server_address[1]
            page = "/".join([*(quote(part) for part in mount), report["page"]])
            yield server, {**report, "url": f"http://127.0.0.1:{port}/{page}"}


def validate_index(root: Path | None, selector: str | None) -> dict:
    git_dir = require_git_root(root.expanduser().resolve() if root is not None else Path.cwd())
    with tempfile.TemporaryDirectory(prefix="lotargo-index-") as directory:
        target = Path(directory)
        tree = materialize_index(git_dir, target, source_input)
        report = validate(read_workspace(target), selector)
    return {**report, "source": "index", "tree": tree}


def telegram_command(workspace: Workspace, args) -> dict:
    script = workspace.root / "scripts/blog_mcp.py"
    ordinary_path(script, workspace.root)
    source = args.source if args.source.startswith("article:") else str(Path(args.source).expanduser().resolve())
    flags = [f"telegram-{args.action}", source]
    if args.action == "publish":
        flags.append(args.preview_id)
    flags.extend(("--action", args.delivery_action))
    if args.commit:
        flags.extend(("--commit", args.commit))
    result = subprocess.run(
        [sys.executable, str(script), *flags], cwd=workspace.root,
        capture_output=True, encoding="utf-8", errors="replace", timeout=140,
    )
    if result.returncode:
        message = result.stderr.strip()
        stale = "PREVIEW_STALE:" in message
        raise OperationError("PREVIEW_STALE" if stale else "TELEGRAM_REQUEST_FAILED", message, exit_code=5 if stale else 2)
    return json.loads(result.stdout)


def say(command: str | None, *, data=None, warnings=(), errors=(), json_mode: bool, short: bool = False) -> None:
    if json_mode:
        print(json.dumps({
            "api_version": 1, "ok": not errors, "command": command, "data": data,
            "warnings": list(warnings), "errors": list(errors),
        }, ensure_ascii=True), flush=True)
        return
    if not errors:
        if command == "version":
            print(data["engine_version"])
        elif command == "init":
            print(f"Initialized {data['id']} at {data['root']}.")
        elif command == "doctor":
            print(f"{data['site']} at {data['root']}")
            print(f"Lotargo {data['engine_version']} on Python {data['python']}")
            print("Offline commands " + ", ".join(data["offline_commands"]))
        elif command == "status":
            branch = data["branch"]
            if data["upstream"]:
                branch = f"{branch}...{data['upstream']}"
            ahead, behind = data["ahead"], data["behind"]
            if ahead or behind:
                branch += f" [ahead {ahead}, behind {behind}]"
            print(f"## {branch}")
            for entry in data["entries"]:
                path = entry["path"]
                if entry["original_path"]:
                    path = f"{entry['original_path']} -> {path}"
                entities = ", ".join(entry["entities"])
                suffix = f" ({entities})" if entities and not short else ""
                print(f"{entry['status']} {path}{suffix}")
        elif command == "validate":
            print(f"Validated {data['projects']} projects, {data['articles']} articles and {data['public_files']} public files.")
        elif command == "build":
            print(f"Built {data['public_files']} public files in {data['output']}.")
            print(data["content_sha256"])
        elif command == "preview":
            print(data["url"], flush=True)
        elif command == "migrate plan":
            print(f"Planned {data['articles']} article bundles and {len(data['legacy'])} legacy pages.")
            print(f"{len(data['conflicts'])} conflicts. Plan saved to {data['plan']}.")
        elif command == "migrate apply":
            count = len(data["written_files"])
            if data["dry_run"]:
                print(f"The migration would write {count} files.")
            else:
                print(f"Migration wrote {count} files.")
        elif command == "project list":
            for project in data["projects"]:
                print(f"{project['slug']}\t{project['state']}\t{project['title']}")
        elif command == "log":
            for item in data["commits"]:
                print(f"{item['abbreviated']} {item['subject']}")
        elif command in ("diff", "restore"):
            print(data["diff"], end="")
            for name in data.get("untracked", ()):
                print(f"?? {name}")
        elif command in GIT_COMMANDS:
            print(data.get("output") or json.dumps(data, ensure_ascii=False, indent=2))
        elif command and command.startswith(("article ", "project ", "asset ", "deploy ", "telegram ", "site ", "config ")):
            print(json.dumps(data, ensure_ascii=False, indent=2))
    for item in (*warnings, *errors):
        location = f" ({item['path']})" if item.get("path") else ""
        print(f"{item['code']} {item['message']}{location}", file=sys.stderr)


def main(argv: list[str] | None = None) -> int:
    arguments = sys.argv[1:] if argv is None else argv
    json_mode = "--json" in arguments
    command = None
    try:
        args = parser().parse_args(arguments)
        command = args.command
        warnings = []
        if command == "version":
            data = {"engine_version": __version__}
        elif command == "init":
            data = init_site(args)
        elif command == "validate" and args.staged:
            data = validate_index(args.root, args.entity)
        else:
            workspace = read_workspace(workspace_root(args.root))
            if command == "doctor":
                data, warnings = doctor(workspace)
            elif command == "status":
                if require_git_root(workspace.root) != workspace.root:
                    raise OperationError("GIT_ROOT_MISMATCH", "The site profile must be at the Git worktree root.")
                data = read_status(workspace.root)
            elif command == "validate":
                data = validate(workspace, args.entity)
            elif command == "build":
                data = build(workspace)
            elif command in GIT_COMMANDS:
                data, warnings = run_git_command(workspace, args)
            elif command == "migrate":
                command = f"migrate {args.action}"
                data = migrate(workspace, getattr(args, "plan", None), dry_run=getattr(args, "dry_run", False))
            elif command == "mcp":
                from .site_mcp import serve
                serve(workspace)
                return 0
            elif command == "site":
                command = f"site {args.action}"
                if args.action == "edit" and json_mode and args.input_file is None:
                    raise OperationError("USAGE", "Use --from FILE to edit in JSON mode.")
                data = run_site(workspace, args)
            elif command == "config":
                command = f"config {args.action}"
                data = run_config(workspace, args)
            elif command == "deploy":
                command = f"deploy {args.action}"
                data = deploy_status(workspace, args.commit, watch=args.watch)
            elif command == "telegram":
                command = f"telegram {args.action}"
                data = telegram_command(workspace, args)
            elif command == "article":
                command = f"article {args.action}"
                if args.action == "edit" and json_mode and args.input_file is None:
                    raise OperationError("USAGE", "Use --from FILE to edit in JSON mode.")
                data = run_article(workspace, args)
            elif command in ("project", "asset"):
                command = f"{command} {args.action}"
                if command.startswith("project "):
                    if args.action == "edit" and json_mode and args.input_file is None:
                        raise OperationError("USAGE", "Use --from FILE to edit in JSON mode.")
                    data, warnings = run_project(workspace, args)
                else:
                    data = run_asset(workspace, args)
            else:
                with preview_site(workspace, args.entity, args.port, include_drafts=args.drafts) as (server, report):
                    say(command, data=report, warnings=warnings, json_mode=json_mode)
                    try:
                        server.serve_forever()
                    except KeyboardInterrupt:
                        pass
                return 0
        say(command, data=data, warnings=warnings, json_mode=json_mode, short=getattr(args, "short", False))
        return 0
    except OperationError as exc:
        say(command, errors=(exc.diagnostic,), json_mode=json_mode)
        return exc.exit_code
    except (OSError, UnicodeError) as exc:
        say(command, errors=({"code": "IO_ERROR", "message": str(exc)},), json_mode=json_mode)
        return 2
