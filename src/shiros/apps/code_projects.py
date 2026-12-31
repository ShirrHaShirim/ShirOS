"""Project hierarchy belongs to the current owner. Paths never come from model output."""

import hashlib
import json
import os
import re
import sys
from collections.abc import Mapping
from pathlib import Path
from typing import Annotated, TypedDict
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Connection, text

from shiros import shircode_workspace as ws
from shiros.ai_models import ModelError


def directory(raw: str) -> Path:
    path = Path(raw)
    try:
        if (
            not path.is_absolute()
            or path == Path(path.anchor)
            or raw.startswith(("\\\\", "//"))
            or path.drive.startswith("\\")
            or ".." in path.parts
            or any(ws._linked(p.lstat()) for p in reversed((path, *path.parents)))
            or path.resolve(strict=True) != path
            or not path.is_dir()
        ):
            raise ValueError()
        return path
    except (ValueError, OSError, RuntimeError):
        raise ValueError("invalid_workspace") from None


class Project(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    workspace: str = Field("", max_length=1024)
    readonly: list[Annotated[str, Field(min_length=1, max_length=1024)]] = Field(
        default_factory=list, max_length=12
    )
    instructions: str = Field("", max_length=32000)

    def validate_paths(self) -> None:
        for raw in [self.workspace, *self.readonly]:
            if raw:
                directory(raw)


def revision(chain: list[tuple[str, Project]]) -> str:
    """Bind a proposal to the authorized folder identities and read-only boundaries."""

    def identity(raw: str) -> tuple[str, int, int]:
        path = directory(raw)
        info = path.lstat()
        if ws._linked(info):
            raise ModelError("project.changed")
        return str(path), info.st_dev, info.st_ino

    try:
        locations = [
            (
                identity(cfg.workspace) if cfg.workspace else None,
                sorted(map(identity, cfg.readonly)),
            )
            for _, cfg in chain
        ]
    except (ValueError, OSError):
        raise ModelError("project.changed") from None
    return hashlib.sha256(json.dumps(locations).encode()).hexdigest()


def ancestry(
    conn: Connection, args: Mapping[str, object], project: UUID | None
) -> list[tuple[str, Project]]:
    if not project:
        return []
    rows = conn.execute(
        text("""
        SELECT id, parent, name, to_jsonb(c)->'configuration' AS config
        FROM assistant_collections c WHERE scope_id=:scope AND actor_id=:actor AND kind='project'
    """),
        args,
    ).mappings()
    nodes = {row["id"]: row for row in rows}
    chain: list[tuple[str, Project]] = []
    while project:
        if project not in nodes or len(chain) >= len(nodes):
            raise PermissionError()
        row = nodes[project]
        chain.append((row["name"], Project.model_validate(row["config"] or {})))
        project = row["parent"]
    return list(reversed(chain))


class ProjectContext(TypedDict):
    instructions: str
    sources: list[str]


def context(chain: list[tuple[str, Project]], query: str) -> ProjectContext | None:
    instructions: list[str] = []
    folders: list[Path] = []
    scanned: set[Path] = set()
    for name, cfg in chain:
        if cfg.instructions:
            instructions.append(f"{name}\n{cfg.instructions}")
        if cfg.workspace:
            root = directory(cfg.workspace)
            if root not in scanned:
                doc = ""
                for filename in ("AGENTS.md", "Agents.md", "agents.md"):
                    try:
                        doc = ws._regular(root / filename, root, 128 * 1024)
                        break
                    except FileNotFoundError:
                        continue
                    except (OSError, ValueError):
                        raise ModelError("project.instructions") from None
                if doc:
                    if ws._sensitive(doc):
                        raise ModelError("project.sensitive")
                    instructions.append(f"{name} · AGENTS.md\n{doc}")
                scanned.add(root)
        folders.extend(directory(raw) for raw in [cfg.workspace, *cfg.readonly] if raw)
    if not (folders or instructions):
        return None
    snapshots = [ws.inspect_authorized(folder, query) for folder in dict.fromkeys(folders)]
    return ProjectContext(instructions="\n\n".join(instructions), sources=snapshots)


def create_source(
    chain: list[tuple[str, Project]],
    filename: str,
    code: str,
    language: str,
    *,
    expected_revision: str | None = None,
) -> dict[str, str]:
    if not chain or not chain[-1][1].workspace:
        raise ModelError("project.workspace")
    try:
        root = directory(chain[-1][1].workspace)
        if any(root.is_relative_to(directory(raw)) for _, cfg in chain for raw in cfg.readonly):
            raise ModelError("project.readonly")
        if any(
            cfg.workspace and directory(cfg.workspace).is_relative_to(root) for _, cfg in chain[:-1]
        ):
            raise ModelError("project.readonly")
    except ValueError:
        raise ModelError("project.changed") from None
    file = root / filename
    suffix = {"python": ".py", "lean": ".lean"}.get(language)
    if (
        not re.fullmatch(r"[\w-][\w .-]{0,120}\.(?:py|lean)", filename)
        or file.suffix != suffix
        or file.parent != root
        or re.fullmatch(
            r"CON|AUX|NUL|PRN|(?:COM|LPT)[0-9¹²³]", filename.split(".", 1)[0].rstrip(), re.I
        )
    ):
        raise ModelError("project.filename")
    try:
        with ws.pinned_directory(root) as fd:
            if expected_revision is not None and revision(chain) != expected_revision:
                raise ModelError("project.changed")
            if sys.platform == "win32":
                target = file.open("x", encoding="utf-8", newline="\n")
            else:
                if fd is None:
                    raise PermissionError("workspace.denied")
                flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW
                handle = os.open(filename, flags, mode=0o600, dir_fd=fd)
                target = os.fdopen(handle, "w", encoding="utf-8", newline="\n")
            with target:
                target.write(code)
    except FileExistsError:
        raise ModelError("project.exists") from None
    except OSError:
        raise ModelError("project.write") from None
    return {"created": filename}
