"""Opaque files are never executed, rendered as HTML, or promoted into memories.

Folders only organize the archive; they never alter stored bytes or add review
state. Deleting a folder moves its contents to the parent folder.
"""

import base64
import hashlib
import re
from contextlib import nullcontext
from typing import Any, Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Connection, Engine, text

from shiros.identity import DatabasePermissions

MAX_FILE_BYTES = 50 * 1024 * 1024
MAX_FOLDER_NAME = 120
_FILE_EXTENSIONS = {
    "image": "png|jpe?g|gif|webp|svg|bmp|ico|tiff?|avif|heic|heif",
    "document": (
        "pdf|docx?|docm|xlsx?|xlsm|pptx?|pptm|odt|ods|odp|rtf|txt|md|markdown|mdown|"
        "csv|tsv|tex|bib|epub|json|ya?ml|toml|xml|html?|ini|log|lean|py|[cm]?js|ts|css"
    ),
    "audio": "mp3|flac|wav|m4a|ogg|opus|aac|aiff?|alac|wma|mid|midi",
    "video": "mp4|m4v|mkv|mov|avi|webm|wmv|mpg|mpeg|mts|m2ts",
    "archive": "zip|7z|rar|gz|tar|tgz|bz2|tbz2|xz|txz|zst",
}
_ACTIONS = {
    "list",
    "upload",
    "conversation-import",
    "read",
    "delete",
    "folder-create",
    "folder-rename",
    "folder-delete",
    "folder-move",
    "file-move",
    "folder-tree",
}
_READ_ACTIONS = {"list", "read", "folder-tree"}
_INVALID_FOLDER_NAME = re.compile(r'[\\/:*?"<>|\x00-\x1f\x7f]')


def file_audit(c: Any, actor: UUID, scope: UUID, subject: UUID, action: str) -> None:
    c.execute(
        text(
            "INSERT INTO file_audit(id,scope_id,actor_id,subject_id,action) "
            "VALUES (:id,:scope,:actor,:subject,:action)"
        ),
        {"id": uuid4(), "scope": scope, "actor": actor, "subject": subject, "action": action},
    )


class FileRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID | None = None
    revision: int | None = Field(default=None, ge=1)
    filename: str = Field(default="file.bin", max_length=250)
    data: str = Field(default="", max_length=70_000_000)
    query: str = Field(default="", max_length=250)
    mode: Literal["light", "medium", "deep"] | None = None
    sort_by: Literal["name", "time", "size"] | None = None
    sort_dir: Literal["asc", "desc"] | None = None
    file_type: Literal["all", "image", "document", "audio", "video", "archive", "other"] = "all"
    offset: int = Field(default=0, ge=0)
    limit: int = Field(default=50, ge=1, le=100)
    external_key: str | None = Field(default=None, max_length=300)
    include_files: bool = False
    folder_id: UUID | None = None
    target_folder_id: UUID | None = None
    name: str = Field(default="", max_length=MAX_FOLDER_NAME)


def _writer_label(principal: str | None) -> str:
    if not principal:
        return "local"
    if principal.startswith("mcp:"):
        parts = principal.split(":")
        return parts[1] if len(parts) >= 2 and parts[1] else "mcp"
    if principal.startswith(("windows:", "unix:")):
        return "local"
    return principal[:40]


def safe_filename(name: str) -> str:
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f\x7f]', "_", name).strip(" .")
    return name[:240] or "file.bin"


def safe_folder_name(name: str) -> str:
    name = " ".join(name.split())
    if (
        not name
        or name in {".", ".."}
        or len(name) > MAX_FOLDER_NAME
        or _INVALID_FOLDER_NAME.search(name)
    ):
        raise ValueError("files.invalid_folder_name")
    return name


def folder_chain(
    records: dict[UUID, dict[str, Any]], folder_id: UUID | None
) -> list[dict[str, Any]]:
    """Return root-to-folder path segments without trusting parent links blindly."""
    chain: list[dict[str, Any]] = []
    seen: set[UUID] = set()
    current = folder_id
    while current is not None and current not in seen:
        record = records.get(current)
        if record is None:
            break
        chain.append({"id": record["id"], "name": record["name"]})
        seen.add(current)
        current = record["parent_id"]
    chain.reverse()
    return chain


class FileLibrary:
    def __init__(self, engine: Engine, actor: UUID, scope: UUID) -> None:
        self.engine, self.actor, self.scope = engine, actor, scope

    def run(
        self, action: str, value: FileRequest, *, connection: Connection | None = None
    ) -> dict[str, Any]:
        if action not in _ACTIONS:
            raise ValueError("files.invalid_action")
        with self.engine.begin() if connection is None else nullcontext(connection) as c:
            DatabasePermissions(c).require(
                self.actor, self.scope, "read" if action in _READ_ACTIONS else "admin"
            )
            if action not in _READ_ACTIONS:
                c.execute(
                    text("SELECT set_config('shiros.file_actor',:a,true)"), {"a": str(self.actor)}
                )
            if action == "list":
                return self._list(c, value)
            if action == "folder-tree":
                return self._folder_tree(c)
            if action in {"upload", "conversation-import"}:
                return self._upload(c, action, value)
            if action == "folder-create":
                return self._folder_create(c, value)
            if action == "folder-rename":
                return self._folder_rename(c, value)
            if action == "folder-delete":
                return self._folder_delete(c, value)
            if action == "folder-move":
                return self._folder_move(c, value)
            if action == "file-move":
                return self._file_move(c, value)
            return self._read_or_delete(c, action, value)

    def _folder_records(self, c: Connection) -> dict[UUID, dict[str, Any]]:
        rows = (
            c.execute(
                text(
                    "SELECT id,name,parent_id,created_at,updated_at "
                    "FROM library_folders WHERE scope_id=:scope"
                ),
                {"scope": self.scope},
            )
            .mappings()
            .all()
        )
        return {row["id"]: dict(row) for row in rows}

    def _require_folder(
        self, records: dict[UUID, dict[str, Any]], folder_id: UUID | None
    ) -> dict[str, Any] | None:
        if folder_id is None:
            return None
        folder = records.get(folder_id)
        if folder is None:
            raise ValueError("files.folder_not_found")
        return folder

    def _find_folder(
        self, records: dict[UUID, dict[str, Any]], folder_id: UUID | None
    ) -> dict[str, Any]:
        folder = self._require_folder(records, folder_id)
        if folder is None:
            raise ValueError("files.folder_not_found")
        return folder

    def _folder_name_taken(
        self,
        c: Connection,
        name: str,
        parent_id: UUID | None,
        *,
        exclude: UUID | None = None,
    ) -> bool:
        parent_condition = "parent_id IS NULL" if parent_id is None else "parent_id=:parent"
        params: dict[str, Any] = {"scope": self.scope, "name": name, "parent": parent_id}
        statement = (
            "SELECT 1 FROM library_folders WHERE scope_id=:scope "
            "AND lower(name)=lower(:name) AND " + parent_condition
        )
        if exclude is not None:
            statement += " AND id<>:exclude"
            params["exclude"] = exclude
        return c.scalar(text(statement), params) is not None

    def _file_page(
        self,
        c: Connection,
        value: FileRequest,
        records: dict[UUID, dict[str, Any]],
        condition: str,
        params: dict[str, Any],
        offset: int,
        limit: int,
        *,
        ranked_recall: bool = False,
    ) -> tuple[list[dict[str, Any]], int]:
        where = "f.scope_id=:scope AND " + condition
        params = {**params, "scope": self.scope, "offset": offset, "limit": limit}
        if value.file_type != "all":
            if value.file_type == "other":
                extensions = "|".join(_FILE_EXTENSIONS.values())
                where += " AND f.filename !~* :extension"
            else:
                extensions = _FILE_EXTENSIONS[value.file_type]
                where += " AND f.filename ~* :extension"
            params["extension"] = rf"\.({extensions})$"

        order = "f.updated_at DESC,f.id"
        if value.sort_by and not ranked_recall:
            column = {"name": "lower(f.filename)", "time": "f.updated_at", "size": "f.size"}[
                value.sort_by
            ]
            direction = value.sort_dir or ("asc" if value.sort_by == "name" else "desc")
            order = f"{column} {direction},f.id"
        total = int(
            c.scalar(text("SELECT count(*) FROM library_files f WHERE " + where), params) or 0
        )
        rows = c.execute(
            text(
                "SELECT f.id,f.filename,f.size,f.sha256,f.revision,f.created_at,"
                "f.updated_at,f.external_key,f.folder_id,coalesce(v.origin,'user_file') AS origin,"
                "coalesce(v.edit_summary,'') AS edit_summary,i.principal AS writer_principal "
                "FROM library_files f LEFT JOIN library_file_versions v "
                "ON v.file_id=f.id AND v.scope_id=f.scope_id AND v.revision=f.revision "
                "LEFT JOIN local_identities i ON i.id=coalesce(v.created_by,f.created_by) WHERE "
                + where
                + " ORDER BY "
                + order
                + " LIMIT :limit OFFSET :offset"
            ),
            params,
        ).mappings()
        items = []
        for row in rows:
            item = dict(row)
            item["last_writer"] = _writer_label(item.pop("writer_principal"))
            if value.query:
                item["folder_path"] = folder_chain(records, item["folder_id"])
            items.append(item)
        return items, total

    def _list(self, c: Connection, value: FileRequest) -> dict[str, Any]:
        records = self._folder_records(c)
        folder = self._require_folder(records, value.folder_id)
        base = {
            "folder": folder,
            "breadcrumb": folder_chain(records, value.folder_id),
            "search": bool(value.query),
        }
        if value.query:

            def fetch(
                term: str,
                offset: int,
                limit: int,
                include: list[UUID] | None,
                exclude: list[UUID],
            ) -> tuple[list[dict[str, Any]], int]:
                condition = "f.filename ILIKE :q"
                if include is not None:
                    condition += " AND f.id = ANY(CAST(:include AS uuid[]))"
                if exclude:
                    condition += " AND f.id <> ALL(CAST(:exclude AS uuid[]))"
                return self._file_page(
                    c,
                    value,
                    records,
                    condition,
                    {"q": "%" + term + "%", "include": include, "exclude": exclude},
                    offset,
                    limit,
                    ranked_recall=bool(value.mode and value.query.strip()),
                )

            if value.mode and value.query.strip():
                from shiros.catalog_search import catalog_page

                def refresh_scope() -> None:
                    nonlocal records
                    DatabasePermissions(c).require(self.actor, self.scope, "read")
                    records = self._folder_records(c)
                    base["folder"] = self._require_folder(records, value.folder_id)
                    base["breadcrumb"] = folder_chain(records, value.folder_id)

                def ordered_page(head_ids: list[UUID]) -> tuple[list[dict[str, Any]], int]:
                    return self._file_page(
                        c,
                        value,
                        records,
                        "(f.filename ILIKE :q OR f.id = ANY(CAST(:ids AS uuid[])))",
                        {"q": "%" + value.query.strip() + "%", "ids": head_ids},
                        value.offset,
                        value.limit,
                    )

                page = catalog_page(
                    value.query,
                    value.mode,
                    value.offset,
                    value.limit,
                    fetch,
                    lambda row: (row["filename"], "/".join(f["name"] for f in row["folder_path"])),
                    refresh_scope,
                    ordered_page=ordered_page if value.sort_by else None,
                )
                return {**base, **page, "folders": []}
            matches, total = fetch(value.query, value.offset, value.limit, None, [])
            return {**base, "items": matches, "folders": [], "total": total}
        params = {"scope": self.scope, "folder": value.folder_id}
        condition = "f.folder_id IS NULL" if value.folder_id is None else "f.folder_id=:folder"
        items, total = self._file_page(
            c, value, records, condition, params, value.offset, value.limit
        )
        parent_condition = (
            "f.parent_id IS NULL" if value.folder_id is None else "f.parent_id=:folder"
        )
        folder_order = "lower(f.name),f.created_at,f.id"
        if value.sort_by in ("name", "time"):
            folder_column = "lower(f.name)" if value.sort_by == "name" else "f.updated_at"
            direction = value.sort_dir or ("asc" if value.sort_by == "name" else "desc")
            folder_order = f"{folder_column} {direction},f.id"
        folders = (
            c.execute(
                text(
                    "SELECT f.id,f.name,f.parent_id,f.created_at,f.updated_at,"
                    "(SELECT count(*) FROM library_files x "
                    " WHERE x.scope_id=f.scope_id AND x.folder_id=f.id) AS file_count,"
                    "(SELECT count(*) FROM library_folders x "
                    " WHERE x.scope_id=f.scope_id AND x.parent_id=f.id) AS folder_count "
                    "FROM library_folders f WHERE f.scope_id=:scope AND "
                    + parent_condition
                    + " ORDER BY " + folder_order
                ),
                params,
            )
            .mappings()
            .all()
        )
        return {
            **base,
            "items": items,
            "folders": [dict(item) for item in folders],
            "total": total,
        }

    def _folder_tree(self, c: Connection) -> dict[str, Any]:
        records = self._folder_records(c)
        items = []
        for record in records.values():
            chain = folder_chain(records, record["id"])
            items.append(
                {
                    "id": record["id"],
                    "name": record["name"],
                    "parent_id": record["parent_id"],
                    "path": " / ".join(part["name"] for part in chain),
                }
            )
        items.sort(key=lambda item: item["path"].casefold())
        return {"folders": items}

    def _upload(self, c: Connection, action: str, value: FileRequest) -> dict[str, Any]:
        records = self._folder_records(c)
        self._require_folder(records, value.folder_id)
        try:
            data = base64.b64decode(value.data, validate=True)
        except ValueError:
            raise ValueError("files.invalid_data") from None
        if len(data) > MAX_FILE_BYTES:
            raise ValueError("files.too_large")
        if action == "conversation-import":
            from shiros.conversation_import import conversation_files

            converted = conversation_files(data, value.filename)
            for name, content in [(safe_filename(value.filename), data), *converted]:
                ident = uuid4()
                c.execute(
                    text(
                        "INSERT INTO library_files "
                        "(id,scope_id,filename,media_type,size,sha256,content,"
                        "created_by,folder_id) "
                        "VALUES (:id,:scope,:name,'application/octet-stream',"
                        ":size,:sha,:data,:actor,:folder)"
                    ),
                    {
                        "id": ident,
                        "scope": self.scope,
                        "name": name,
                        "size": len(content),
                        "sha": hashlib.sha256(content).hexdigest(),
                        "data": content,
                        "actor": self.actor,
                        "folder": value.folder_id,
                    },
                )
                file_audit(c, self.actor, self.scope, ident, "file.conversation-import")
            return {"conversations": len(converted), "files": len(converted) + 1}
        file_id = uuid4()
        row = (
            c.execute(
                text(
                    "INSERT INTO library_files "
                    "(id,scope_id,filename,media_type,size,sha256,content,"
                    "created_by,external_key,folder_id) "
                    "VALUES (:id,:scope,:name,'application/octet-stream',"
                    ":size,:sha,:data,:actor,:key,:folder) "
                    "ON CONFLICT(scope_id,external_key) DO UPDATE SET "
                    "filename=EXCLUDED.filename,size=EXCLUDED.size,sha256=EXCLUDED.sha256,"
                    "content=EXCLUDED.content,updated_at=now() "
                    "RETURNING id,filename,size,sha256,folder_id"
                ),
                {
                    "id": file_id,
                    "scope": self.scope,
                    "name": safe_filename(value.filename),
                    "data": data,
                    "size": len(data),
                    "sha": hashlib.sha256(data).hexdigest(),
                    "actor": self.actor,
                    "key": value.external_key,
                    "folder": value.folder_id,
                },
            )
            .mappings()
            .one()
        )
        file_audit(c, self.actor, self.scope, row["id"], "file.upload")
        return dict(row)

    def _folder_create(self, c: Connection, value: FileRequest) -> dict[str, Any]:
        records = self._folder_records(c)
        self._require_folder(records, value.folder_id)
        name = safe_folder_name(value.name)
        if self._folder_name_taken(c, name, value.folder_id):
            raise ValueError("files.folder_exists")
        folder_id = uuid4()
        row = (
            c.execute(
                text(
                    "INSERT INTO library_folders "
                    "(id,scope_id,parent_id,name,created_by) "
                    "VALUES (:id,:scope,:parent,:name,:actor) "
                    "RETURNING id,name,parent_id,created_at,updated_at"
                ),
                {
                    "id": folder_id,
                    "scope": self.scope,
                    "parent": value.folder_id,
                    "name": name,
                    "actor": self.actor,
                },
            )
            .mappings()
            .one()
        )
        file_audit(c, self.actor, self.scope, folder_id, "folder.create")
        return dict(row)

    def _folder_rename(self, c: Connection, value: FileRequest) -> dict[str, Any]:
        records = self._folder_records(c)
        folder = self._find_folder(records, value.id)
        name = safe_folder_name(value.name)
        if self._folder_name_taken(c, name, folder["parent_id"], exclude=folder["id"]):
            raise ValueError("files.folder_exists")
        row = (
            c.execute(
                text(
                    "UPDATE library_folders SET name=:name,updated_at=now() "
                    "WHERE id=:id AND scope_id=:scope "
                    "RETURNING id,name,parent_id,created_at,updated_at"
                ),
                {"id": folder["id"], "scope": self.scope, "name": name},
            )
            .mappings()
            .one()
        )
        file_audit(c, self.actor, self.scope, folder["id"], "folder.rename")
        return dict(row)

    def _folder_delete(self, c: Connection, value: FileRequest) -> dict[str, Any]:
        records = self._folder_records(c)
        folder = self._find_folder(records, value.id)
        parent = folder["parent_id"]
        moved_files = c.execute(
            text(
                "UPDATE library_files SET folder_id=:parent,updated_at=now() "
                "WHERE scope_id=:scope AND folder_id=:id"
            ),
            {"parent": parent, "scope": self.scope, "id": folder["id"]},
        ).rowcount
        moved_folders = c.execute(
            text(
                "UPDATE library_folders SET parent_id=:parent,updated_at=now() "
                "WHERE scope_id=:scope AND parent_id=:id"
            ),
            {"parent": parent, "scope": self.scope, "id": folder["id"]},
        ).rowcount
        c.execute(
            text("DELETE FROM library_folders WHERE id=:id AND scope_id=:scope"),
            {"id": folder["id"], "scope": self.scope},
        )
        file_audit(c, self.actor, self.scope, folder["id"], "folder.delete")
        return {
            "ok": True,
            "files_moved": max(0, moved_files or 0),
            "folders_moved": max(0, moved_folders or 0),
        }

    def _folder_move(self, c: Connection, value: FileRequest) -> dict[str, Any]:
        records = self._folder_records(c)
        folder = self._find_folder(records, value.id)
        self._require_folder(records, value.target_folder_id)
        ancestors = {part["id"] for part in folder_chain(records, value.target_folder_id)}
        if folder["id"] in ancestors:
            raise ValueError("files.invalid_folder_move")
        c.execute(
            text(
                "UPDATE library_folders SET parent_id=:parent,updated_at=now() "
                "WHERE id=:id AND scope_id=:scope"
            ),
            {"parent": value.target_folder_id, "id": folder["id"], "scope": self.scope},
        )
        file_audit(c, self.actor, self.scope, folder["id"], "folder.move")
        return {"ok": True, "parent_id": value.target_folder_id}

    def _file_move(self, c: Connection, value: FileRequest) -> dict[str, Any]:
        records = self._folder_records(c)
        self._require_folder(records, value.target_folder_id)
        if value.id is None:
            raise ValueError("files.not_found")
        updated = c.execute(
            text(
                "UPDATE library_files SET folder_id=:folder,updated_at=now() "
                "WHERE id=:id AND scope_id=:scope"
            ),
            {"folder": value.target_folder_id, "id": value.id, "scope": self.scope},
        ).rowcount
        if not updated:
            raise ValueError("files.not_found")
        file_audit(c, self.actor, self.scope, value.id, "file.move")
        return {"ok": True, "folder_id": value.target_folder_id}

    def _read_or_delete(self, c: Connection, action: str, value: FileRequest) -> dict[str, Any]:
        query = "SELECT filename,content FROM library_files WHERE id=:id AND scope_id=:scope"
        if action == "read" and value.revision is not None:
            query += (
                " AND revision=:revision UNION ALL SELECT filename,content "
                "FROM library_file_versions WHERE file_id=:id AND scope_id=:scope "
                "AND revision=:revision LIMIT 1"
            )
        found = (
            c.execute(
                text(query),
                {"id": value.id, "scope": self.scope, "revision": value.revision},
            )
            .mappings()
            .first()
        )
        if found is None:
            raise ValueError("files.not_found")
        if action == "read":
            return {"filename": found["filename"], "content": bytes(found["content"])}
        c.execute(
            text("DELETE FROM library_files WHERE id=:id AND scope_id=:scope"),
            {"id": value.id, "scope": self.scope},
        )
        assert value.id is not None
        file_audit(c, self.actor, self.scope, value.id, "file.delete")
        return {"ok": True}
