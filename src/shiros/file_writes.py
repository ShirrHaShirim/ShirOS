"""Revision-aware model and local writes, patches, and folder management for the file archive."""

import base64
import binascii
import codecs
import hashlib
import mimetypes
from typing import Any, Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Connection, Engine, text

from shiros.adapters.database.records import lock_writes
from shiros.evidence_policy import INTERACTIVE_CLIENTS
from shiros.file_library import (
    MAX_FILE_BYTES,
    MAX_FOLDER_NAME,
    file_audit,
    folder_chain,
    safe_filename,
    safe_folder_name,
)
from shiros.identity import DatabasePermissions
from shiros.personal_writes import fingerprint, remember, replay


def actor_label(principal: str | None) -> str:
    if not principal:
        return "unknown"
    if principal.startswith("mcp:"):
        parts = principal.split(":")
        return parts[1] if len(parts) >= 2 and parts[1] else "mcp"
    if principal.startswith(("windows:", "unix:")):
        return "local"
    return principal[:40]


def _set_file_session(
    c: Connection,
    actor: UUID,
    *,
    evidence_rank: int | None,
    origin: str,
    source_locator: str = "",
    summary: str = "",
) -> None:
    c.execute(text("SELECT set_config('shiros.file_actor',:a,true)"), {"a": str(actor)})
    c.execute(
        text(
            "SELECT set_config('shiros.file_evidence_rank',:r,true),"
            "set_config('shiros.file_origin',:o,true),"
            "set_config('shiros.file_source',:l,true),"
            "set_config('shiros.file_summary',:s,true)"
        ),
        {
            "r": "" if evidence_rank is None else str(evidence_rank),
            "o": origin,
            "l": source_locator,
            "s": summary[:500],
        },
    )


def _check_expected(
    old: dict[str, Any], expected_revision: int | None, expected_sha256: str | None
) -> None:
    if expected_revision is None and expected_sha256 is None:
        raise ValueError("files.expected_version_required")
    if (expected_revision is not None and old["revision"] != expected_revision) or (
        expected_sha256 is not None and old["sha256"] != expected_sha256
    ):
        raise ValueError("files.revision_conflict")


class FileWrite(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    request_id: UUID
    filename: str = Field(min_length=1, max_length=250)
    content: str = Field(max_length=70_000_000)
    format: Literal["text", "base64"] = "text"
    file_id: UUID | None = None
    expected_revision: int | None = Field(default=None, ge=1)
    expected_sha256: str | None = Field(default=None, pattern=r"^[0-9a-f]{64}$")
    folder_id: UUID | None = None
    origin: Literal["model_generated", "user_file"] = "model_generated"
    source_locator: str = Field(default="", max_length=1000)
    summary: str = Field(default="", max_length=500)


class FileEditOperation(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    op: Literal["replace", "append", "prepend", "replace_lines"]
    old_text: str | None = Field(default=None, max_length=2_000_000)
    new_text: str = Field(default="", max_length=5_000_000)
    replace_all: bool = False
    start_line: int | None = Field(default=None, ge=1)
    end_line: int | None = Field(default=None, ge=1)


class FilePatch(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    request_id: UUID
    file_id: UUID
    expected_revision: int | None = Field(default=None, ge=1)
    expected_sha256: str | None = Field(default=None, pattern=r"^[0-9a-f]{64}$")
    operations: list[FileEditOperation] = Field(min_length=1, max_length=50)
    filename: str | None = Field(default=None, min_length=1, max_length=250)
    summary: str = Field(default="", max_length=500)


class FileManageRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    request_id: UUID
    action: Literal["folder-create", "folder-rename", "file-rename", "file-move", "restore-version"]
    file_id: UUID | None = None
    folder_id: UUID | None = None
    target_folder_id: UUID | None = None
    name: str = Field(default="", max_length=MAX_FOLDER_NAME)
    filename: str = Field(default="", max_length=250)
    target_revision: int | None = Field(default=None, ge=1)
    expected_revision: int | None = Field(default=None, ge=1)
    expected_sha256: str | None = Field(default=None, pattern=r"^[0-9a-f]{64}$")
    summary: str = Field(default="", max_length=500)


def apply_text_operations(text_value: str, operations: list[FileEditOperation]) -> str:
    """Apply deterministic, atomic text patch operations to UTF-8 file text."""
    current = text_value
    for op in operations:
        if op.op == "replace":
            if not op.old_text:
                raise ValueError("files.invalid_edit")
            count = current.count(op.old_text)
            if count == 0:
                raise ValueError("files.match_not_found")
            if count > 1 and not op.replace_all:
                raise ValueError("files.match_not_unique")
            current = current.replace(op.old_text, op.new_text)
        elif op.op == "append":
            current = current + op.new_text
        elif op.op == "prepend":
            current = op.new_text + current
        elif op.op == "replace_lines":
            if op.start_line is None or op.end_line is None or op.start_line > op.end_line:
                raise ValueError("files.invalid_line_range")
            lines = current.splitlines(keepends=True)
            if not lines:
                if op.start_line == 1 and op.end_line == 1:
                    current = op.new_text
                    continue
                raise ValueError("files.invalid_line_range")
            if op.end_line > len(lines):
                raise ValueError("files.invalid_line_range")
            replacement = op.new_text
            if (
                replacement
                and not replacement.endswith(("\n", "\r"))
                and lines[op.end_line - 1].endswith("\n")
            ):
                replacement += "\r\n" if lines[op.end_line - 1].endswith("\r\n") else "\n"
            lines[op.start_line - 1 : op.end_line] = [replacement] if replacement else []
            current = "".join(lines)
    return current


def write_file(
    engine: Engine,
    actor: UUID,
    scope: UUID,
    value: FileWrite,
    client: str | None = None,
    *,
    preserve_text_encoding: bool = False,
) -> dict[str, Any]:
    try:
        raw = (
            value.content.encode("utf-8")
            if value.format == "text"
            else base64.b64decode(value.content, validate=True)
        )
    except (UnicodeError, binascii.Error, ValueError):
        raise ValueError("files.invalid_data") from None
    if len(raw) > MAX_FILE_BYTES:
        raise ValueError("files.too_large")
    if value.file_id and value.expected_revision is None and value.expected_sha256 is None:
        raise ValueError("files.expected_version_required")
    if not value.file_id and (
        value.expected_revision is not None or value.expected_sha256 is not None
    ):
        raise ValueError("files.invalid_request")
    digest = fingerprint(value.model_dump(mode="json"))
    with engine.begin() as c:
        p = DatabasePermissions(c)
        p.require(actor, scope, "read")
        p.require(actor, scope, "file_write")
        is_local_owner = client is None and p.has(actor, scope, "admin")
        if value.origin == "user_file" and not is_local_owner:
            if not value.source_locator.strip() or client not in INTERACTIVE_CLIENTS:
                raise ValueError("files.user_source_required")
        lock_writes(c, scope)
        previous = replay(c, actor, scope, "files", value.request_id, digest)
        if previous is not None:
            return previous
        _set_file_session(
            c,
            actor,
            evidence_rank=3 if value.origin == "user_file" else 0,
            origin=value.origin,
            source_locator=value.source_locator,
            summary=value.summary,
        )
        if value.folder_id is not None:
            if not c.scalar(
                text("SELECT 1 FROM library_folders WHERE id=:id AND scope_id=:s"),
                {"id": value.folder_id, "s": scope},
            ):
                raise ValueError("files.folder_not_found")
        ident = value.file_id or uuid4()
        name = safe_filename(value.filename)
        sha = hashlib.sha256(raw).hexdigest()
        media = mimetypes.guess_type(name)[0] or "application/octet-stream"
        if value.file_id:
            old = (
                c.execute(
                    text("SELECT * FROM library_files WHERE id=:id AND scope_id=:s FOR UPDATE"),
                    {"id": ident, "s": scope},
                )
                .mappings()
                .first()
            )
            if old is None:
                raise ValueError("files.not_found")
            _check_expected(dict(old), value.expected_revision, value.expected_sha256)
            if preserve_text_encoding and value.format == "text":
                prefix = bytes(old["content"][:3])
                for bom, encoding in (
                    (codecs.BOM_UTF16_LE, "utf-16-le"),
                    (codecs.BOM_UTF16_BE, "utf-16-be"),
                    (codecs.BOM_UTF8, "utf-8"),
                ):
                    if prefix.startswith(bom):
                        raw = bom + value.content.encode(encoding)
                        if len(raw) > MAX_FILE_BYTES:
                            raise ValueError("files.too_large")
                        sha = hashlib.sha256(raw).hexdigest()
                        break
            c.execute(
                text(
                    "UPDATE library_files SET filename=:n,media_type=:m,size=:z,sha256=:h,"
                    "content=:b,folder_id=:f WHERE id=:id AND scope_id=:s"
                ),
                {
                    "n": name,
                    "m": media,
                    "z": len(raw),
                    "h": sha,
                    "b": raw,
                    "f": value.folder_id
                    if "folder_id" in value.model_fields_set
                    else old["folder_id"],
                    "id": ident,
                    "s": scope,
                },
            )
        else:
            c.execute(
                text(
                    "INSERT INTO library_files "
                    "(id,scope_id,filename,media_type,size,sha256,content,created_by,folder_id) "
                    "VALUES (:id,:s,:n,:m,:z,:h,:b,:a,:f)"
                ),
                {
                    "id": ident,
                    "s": scope,
                    "n": name,
                    "m": media,
                    "z": len(raw),
                    "h": sha,
                    "b": raw,
                    "a": actor,
                    "f": value.folder_id,
                },
            )
        file_audit(c, actor, scope, ident, "file.upload")
        row = (
            c.execute(
                text(
                    "SELECT id,filename,size,sha256,revision,folder_id FROM "
                    "library_files WHERE id=:id AND scope_id=:s"
                ),
                {"id": ident, "s": scope},
            )
            .mappings()
            .one()
        )
        result = {k: str(v) if isinstance(v, UUID) else v for k, v in row.items()}
        result["locator"] = f"shiros://file/{row['id']}/v/{row['revision']}"
        result.update(status="applied", created=value.file_id is None)
        return remember(c, actor, scope, "files", value.request_id, digest, result)


def patch_file(
    engine: Engine, actor: UUID, scope: UUID, value: FilePatch, client: str | None = None
) -> dict[str, Any]:
    """Incrementally patch a UTF-8 text file in the scoped file library."""
    if value.expected_revision is None and value.expected_sha256 is None:
        raise ValueError("files.expected_version_required")
    digest = fingerprint(["patch", value.model_dump(mode="json")])
    with engine.begin() as c:
        p = DatabasePermissions(c)
        p.require(actor, scope, "read")
        p.require(actor, scope, "file_write")
        lock_writes(c, scope)
        previous = replay(c, actor, scope, "files", value.request_id, digest)
        if previous is not None:
            return previous
        old = (
            c.execute(
                text("SELECT * FROM library_files WHERE id=:id AND scope_id=:s FOR UPDATE"),
                {"id": value.file_id, "s": scope},
            )
            .mappings()
            .first()
        )
        if old is None:
            raise ValueError("files.not_found")
        old_dict = dict(old)
        _check_expected(old_dict, value.expected_revision, value.expected_sha256)
        raw_old = bytes(old_dict["content"])
        if b"\x00" in raw_old[:4096]:
            raise ValueError("files.not_text")
        try:
            decoded = raw_old.decode("utf-8")
        except UnicodeDecodeError:
            raise ValueError("files.not_text") from None
        updated_text = apply_text_operations(decoded, value.operations)
        raw_new = updated_text.encode("utf-8")
        if len(raw_new) > MAX_FILE_BYTES:
            raise ValueError("files.too_large")
        name = safe_filename(value.filename) if value.filename else old_dict["filename"]
        media = mimetypes.guess_type(name)[0] or old_dict["media_type"]
        sha = hashlib.sha256(raw_new).hexdigest()
        is_local_owner = client is None and p.has(actor, scope, "admin")
        _set_file_session(
            c,
            actor,
            evidence_rank=3 if is_local_owner else 0,
            origin="user_file" if is_local_owner else "model_generated",
            source_locator="",
            summary=value.summary or f"patch ({len(value.operations)} ops)",
        )
        c.execute(
            text(
                "UPDATE library_files SET filename=:n,media_type=:m,size=:z,sha256=:h,content=:b "
                "WHERE id=:id AND scope_id=:s"
            ),
            {
                "n": name,
                "m": media,
                "z": len(raw_new),
                "h": sha,
                "b": raw_new,
                "id": value.file_id,
                "s": scope,
            },
        )
        file_audit(c, actor, scope, value.file_id, "file.edit")
        row = (
            c.execute(
                text(
                    "SELECT id,filename,size,sha256,revision,folder_id FROM "
                    "library_files WHERE id=:id AND scope_id=:s"
                ),
                {"id": value.file_id, "s": scope},
            )
            .mappings()
            .one()
        )
        result = {k: str(v) if isinstance(v, UUID) else v for k, v in row.items()}
        result["locator"] = f"shiros://file/{row['id']}/v/{row['revision']}"
        result["operations_applied"] = len(value.operations)
        result["changed"] = sha != old_dict["sha256"] or name != old_dict["filename"]
        result["status"] = "applied"
        return remember(c, actor, scope, "files", value.request_id, digest, result)


def manage_file(
    engine: Engine, actor: UUID, scope: UUID, value: FileManageRequest, client: str | None = None
) -> dict[str, Any]:
    """Authorized folder/file organization and version restoration for chatbots and workbench."""
    digest = fingerprint(["manage", value.model_dump(mode="json")])
    with engine.begin() as c:
        p = DatabasePermissions(c)
        p.require(actor, scope, "read")
        p.require(actor, scope, "file_write")
        lock_writes(c, scope)
        previous = replay(c, actor, scope, "files", value.request_id, digest)
        if previous is not None:
            return previous
        is_local_owner = client is None and p.has(actor, scope, "admin")
        folder_rows = (
            c.execute(
                text(
                    "SELECT id,name,parent_id,created_at,updated_at "
                    "FROM library_folders WHERE scope_id=:s"
                ),
                {"s": scope},
            )
            .mappings()
            .all()
        )
        folders = {row["id"]: dict(row) for row in folder_rows}

        def _require_folder(fid: UUID | None) -> dict[str, Any] | None:
            if fid is None:
                return None
            found = folders.get(fid)
            if found is None:
                raise ValueError("files.folder_not_found")
            return found

        def _folder_taken(name: str, parent: UUID | None, exclude: UUID | None = None) -> bool:
            cond = "parent_id IS NULL" if parent is None else "parent_id=:p"
            params: dict[str, Any] = {"s": scope, "n": name, "p": parent}
            sql = (
                "SELECT 1 FROM library_folders WHERE scope_id=:s AND lower(name)=lower(:n) AND "
                + cond
            )
            if exclude is not None:
                sql += " AND id<>:ex"
                params["ex"] = exclude
            return c.scalar(text(sql), params) is not None

        result: dict[str, Any]
        if value.action == "folder-create":
            _require_folder(value.folder_id)
            name = safe_folder_name(value.name)
            if _folder_taken(name, value.folder_id):
                raise ValueError("files.folder_exists")
            fid = uuid4()
            row = (
                c.execute(
                    text(
                        "INSERT INTO library_folders(id,scope_id,parent_id,name,created_by) "
                        "VALUES (:id,:s,:p,:n,:a) RETURNING id,name,parent_id"
                    ),
                    {"id": fid, "s": scope, "p": value.folder_id, "n": name, "a": actor},
                )
                .mappings()
                .one()
            )
            file_audit(c, actor, scope, fid, "folder.create")
            result = {
                "status": "applied",
                "folder": {k: str(v) if isinstance(v, UUID) else v for k, v in row.items()},
            }
        elif value.action == "folder-rename":
            if value.folder_id is None:
                raise ValueError("files.folder_not_found")
            folder = _require_folder(value.folder_id)
            assert folder is not None
            name = safe_folder_name(value.name)
            if _folder_taken(name, folder["parent_id"], exclude=folder["id"]):
                raise ValueError("files.folder_exists")
            row = (
                c.execute(
                    text(
                        "UPDATE library_folders SET name=:n,updated_at=now() "
                        "WHERE id=:id AND scope_id=:s RETURNING id,name,parent_id"
                    ),
                    {"id": folder["id"], "s": scope, "n": name},
                )
                .mappings()
                .one()
            )
            file_audit(c, actor, scope, folder["id"], "folder.rename")
            result = {
                "status": "applied",
                "folder": {k: str(v) if isinstance(v, UUID) else v for k, v in row.items()},
            }
        elif value.action in {"file-rename", "file-move", "restore-version"}:
            if value.file_id is None:
                raise ValueError("files.not_found")
            old = (
                c.execute(
                    text("SELECT * FROM library_files WHERE id=:id AND scope_id=:s FOR UPDATE"),
                    {"id": value.file_id, "s": scope},
                )
                .mappings()
                .first()
            )
            if old is None:
                raise ValueError("files.not_found")
            old_dict = dict(old)
            _check_expected(old_dict, value.expected_revision, value.expected_sha256)

            if value.action == "file-rename":
                if not value.filename.strip():
                    raise ValueError("files.invalid_request")
                name = safe_filename(value.filename)
                media = mimetypes.guess_type(name)[0] or old_dict["media_type"]
                _set_file_session(
                    c,
                    actor,
                    evidence_rank=None,
                    origin="user_file" if is_local_owner else "model_generated",
                    summary=value.summary or f"rename -> {name}",
                )
                c.execute(
                    text(
                        "UPDATE library_files SET filename=:n,media_type=:m "
                        "WHERE id=:id AND scope_id=:s"
                    ),
                    {"n": name, "m": media, "id": value.file_id, "s": scope},
                )
                file_audit(c, actor, scope, value.file_id, "file.rename")
            elif value.action == "file-move":
                _require_folder(value.target_folder_id)
                _set_file_session(
                    c,
                    actor,
                    evidence_rank=None,
                    origin="user_file" if is_local_owner else "model_generated",
                    summary=value.summary or "move folder",
                )
                c.execute(
                    text(
                        "UPDATE library_files SET folder_id=:f WHERE id=:id AND scope_id=:s"
                    ),
                    {"f": value.target_folder_id, "id": value.file_id, "s": scope},
                )
                file_audit(c, actor, scope, value.file_id, "file.move")
            else:
                if value.target_revision is None:
                    raise ValueError("files.invalid_request")
                ver = (
                    c.execute(
                        text(
                            "SELECT filename,media_type,size,sha256,content,evidence_rank,origin,"
                            "source_locator FROM library_file_versions "
                            "WHERE file_id=:id AND scope_id=:s AND revision=:r"
                        ),
                        {"id": value.file_id, "s": scope, "r": value.target_revision},
                    )
                    .mappings()
                    .first()
                )
                if ver is None:
                    raise ValueError("files.version_not_found")
                restored_rank = int(ver["evidence_rank"]) if is_local_owner else 0
                restored_origin = str(ver["origin"]) if is_local_owner else "model_generated"
                restored_source = str(ver["source_locator"]) if is_local_owner else ""
                _set_file_session(
                    c,
                    actor,
                    evidence_rank=restored_rank,
                    origin=restored_origin,
                    source_locator=restored_source,
                    summary=value.summary or f"restore from v{value.target_revision}",
                )
                c.execute(
                    text(
                        "UPDATE library_files SET filename=:n,media_type=:m,size=:z,sha256=:h,"
                        "content=:b WHERE id=:id AND scope_id=:s"
                    ),
                    {
                        "n": ver["filename"],
                        "m": ver["media_type"],
                        "z": ver["size"],
                        "h": ver["sha256"],
                        "b": bytes(ver["content"]),
                        "id": value.file_id,
                        "s": scope,
                    },
                )
                file_audit(c, actor, scope, value.file_id, "file.restore")

            row = (
                c.execute(
                    text(
                        "SELECT id,filename,size,sha256,revision,folder_id FROM "
                        "library_files WHERE id=:id AND scope_id=:s"
                    ),
                    {"id": value.file_id, "s": scope},
                )
                .mappings()
                .one()
            )
            result = {k: str(v) if isinstance(v, UUID) else v for k, v in row.items()}
            result["locator"] = f"shiros://file/{row['id']}/v/{row['revision']}"
            result["folder_path"] = [
                {"id": str(part["id"]), "name": part["name"]}
                for part in folder_chain(folders, row["folder_id"])
            ]
            result["status"] = "applied"
        else:
            raise ValueError("files.invalid_action")
        return remember(c, actor, scope, "files", value.request_id, digest, result)


def file_versions(
    engine: Engine, actor: UUID, scope: UUID, file_id: UUID, offset: int = 0, limit: int = 20
) -> dict[str, Any]:
    if offset < 0 or not 1 <= limit <= 100:
        raise ValueError("files.invalid_request")
    with engine.connect() as c:
        DatabasePermissions(c).require(actor, scope, "read")
        current = (
            c.execute(
                text(
                    "SELECT f.id AS file_id,f.revision,f.filename,f.size,f.sha256,"
                    "f.updated_at AS created_at,i.principal FROM library_files f "
                    "LEFT JOIN local_identities i ON i.id=f.created_by "
                    "WHERE f.id=:id AND f.scope_id=:s"
                ),
                {"id": file_id, "s": scope},
            )
            .mappings()
            .first()
        )
        if current is None:
            raise ValueError("files.not_found")
        rows = [
            {
                "file_id": r["file_id"],
                "revision": r["revision"],
                "filename": r["filename"],
                "size": r["size"],
                "sha256": r["sha256"],
                "created_at": r["created_at"],
                "origin": r["origin"],
                "source_locator": r["source_locator"],
                "evidence_rank": r["evidence_rank"],
                "edit_summary": r["edit_summary"],
                "actor_label": actor_label(r["principal"]),
            }
            for r in c.execute(
                text(
                    "SELECT v.file_id,v.revision,v.filename,v.size,v.sha256,v.created_at,"
                    "v.origin,v.source_locator,v.evidence_rank,v.edit_summary,i.principal "
                    "FROM library_file_versions v "
                    "LEFT JOIN local_identities i ON i.id=v.created_by "
                    "WHERE v.file_id=:id AND v.scope_id=:s ORDER BY v.revision DESC"
                ),
                {"id": file_id, "s": scope},
            ).mappings()
        ]
        if not any(r["revision"] == current["revision"] for r in rows):
            rows.insert(
                0,
                {
                    "file_id": current["file_id"],
                    "revision": current["revision"],
                    "filename": current["filename"],
                    "size": current["size"],
                    "sha256": current["sha256"],
                    "created_at": current["created_at"],
                    "origin": "user_file",
                    "source_locator": "",
                    "evidence_rank": 3 if actor_label(current["principal"]) == "local" else 0,
                    "edit_summary": "",
                    "actor_label": actor_label(current["principal"]),
                },
            )
        return {
            "items": rows[offset : offset + limit],
            "total": len(rows),
            "offset": offset,
            "limit": limit,
        }
