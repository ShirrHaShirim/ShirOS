"""Bounded reads of the scoped file library for connected assistants."""

import base64
import io
import mimetypes
import zipfile
from typing import Any
from uuid import UUID
from xml.etree import ElementTree

from PIL import Image, UnidentifiedImageError
from sqlalchemy import Engine, text

from shiros.file_library import FileLibrary, FileRequest
from shiros.identity import DatabasePermissions

MAX_READ = 65536
MAX_EXTRACTED_CHARS = 2_000_000
MAX_DOCUMENT_BYTES = 20 * 1024 * 1024


def _document_text(raw: bytes, filename: str) -> tuple[str, str]:
    suffix = filename.rsplit(".", 1)[-1].lower()
    if raw.startswith(b"%PDF-") and suffix == "pdf":
        from pypdf import PdfReader

        reader = PdfReader(io.BytesIO(raw))
        if reader.is_encrypted:
            raise ValueError("files.encrypted_document")
        if len(reader.pages) > 200:
            raise ValueError("files.extraction_too_large")
        parts: list[str] = []
        count = 0
        for number, page in enumerate(reader.pages, 1):
            part = f"\n[Page {number}]\n" + (page.extract_text() or "")
            count += len(part)
            if count > MAX_EXTRACTED_CHARS:
                raise ValueError("files.extraction_too_large")
            parts.append(part)
        return "\n".join(parts), "pdf"
    if raw.startswith(b"PK") and suffix == "docx":
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            info = archive.getinfo("word/document.xml")
            if info.file_size > MAX_DOCUMENT_BYTES:
                raise ValueError("files.extraction_too_large")
            document = ElementTree.fromstring(archive.read(info))
        ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
        paragraphs = []
        for paragraph in document.iter(ns + "p"):
            paragraphs.append("".join(node.text or "" for node in paragraph.iter(ns + "t")))
        value = "\n".join(paragraphs)
        if len(value) > MAX_EXTRACTED_CHARS:
            raise ValueError("files.extraction_too_large")
        return value, "docx"
    encoding = "utf-16" if raw.startswith((b"\xff\xfe", b"\xfe\xff")) else "utf-8-sig"
    if b"\x00" in raw[:4096] and encoding != "utf-16":
        raise ValueError("files.not_text")
    try:
        value = raw.decode(encoding)
    except UnicodeDecodeError:
        raise ValueError("files.not_text") from None
    if any(ord(char) < 32 and char not in "\r\n\t\f" for char in value[:4096]):
        raise ValueError("files.not_text")
    return value, encoding


def _image_preview(raw: bytes) -> dict[str, str] | None:
    try:
        with Image.open(io.BytesIO(raw)) as source:
            if source.format not in {"JPEG", "PNG", "WEBP", "GIF", "BMP", "TIFF"}:
                return None
            source.thumbnail((1280, 1280))
            preview = source.convert("RGB")
            output = io.BytesIO()
            preview.save(output, format="JPEG", quality=85)
        return {
            "mime_type": "image/jpeg",
            "data": base64.b64encode(output.getvalue()).decode("ascii"),
        }
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        return None


class FileAccess:
    def __init__(self, engine: Engine, actor: UUID, scope: UUID) -> None:
        self.engine, self.actor, self.scope = engine, actor, scope

    def list(
        self, query: str = "", folder_id: UUID | None = None, offset: int = 0,
        limit: int = 50, mode: str = "deep",
    ) -> dict[str, Any]:
        value = FileRequest.model_validate({
            "query": query, "folder_id": folder_id, "offset": offset, "limit": limit, "mode": mode,
        })
        return FileLibrary(self.engine, self.actor, self.scope).run("list", value)

    def read(
        self,
        file_id: UUID,
        offset: int = 0,
        limit: int = 20000,
        format: str = "auto",
        revision: int | None = None,
    ) -> dict[str, Any]:
        if offset < 0 or not 1 <= limit <= MAX_READ or format not in {"auto", "text", "base64"}:
            raise ValueError("files.invalid_request")
        with self.engine.connect() as connection:
            DatabasePermissions(connection).require(self.actor, self.scope, "read")
            row = (
                connection.execute(
                    text(
                        "SELECT "
                        "id,filename,media_type,size,sha256,content,folder_id,updated"
                        "_at,revision "
                        "FROM library_files WHERE scope_id=:scope AND id=:id"
                    ),
                    {"scope": self.scope, "id": file_id},
                )
                .mappings()
                .one_or_none()
            )
            if row is None:
                raise ValueError("files.not_found")
            if revision is not None and revision != row["revision"]:
                row = (
                    connection.execute(
                        text(
                            "SELECT file_id AS "
                            "id,filename,media_type,size,sha256,content,folder_id,"
                            "created_at AS updated_at,revision FROM library_file_versions "
                            "WHERE file_id=:id AND scope_id=:s AND revision=:r"
                        ),
                        {"id": file_id, "s": self.scope, "r": revision},
                    )
                    .mappings()
                    .first()
                )
                if row is None:
                    raise ValueError("files.version_not_found")
            info = dict(row)
            info["locator"] = f"shiros://file/{file_id}/v/{info['revision']}"
            source_row = (
                connection.execute(
                    text(
                        "SELECT evidence_rank,origin,source_locator FROM library_file_versions "
                        "WHERE file_id=:id AND scope_id=:s AND revision=:r"
                    ),
                    {"id": file_id, "s": self.scope, "r": info["revision"]},
                )
                .mappings()
                .first()
            )
            source: dict[str, Any]
            if source_row is None:
                rank = (
                    connection.scalar(
                        text(
                            "SELECT CASE WHEN g.role IN ('owner','reviewer') THEN 3 ELSE 0 END "
                            "FROM library_files f LEFT JOIN local_grants g "
                            "ON g.actor_id=f.created_by "
                            "AND g.scope_id=f.scope_id WHERE f.id=:id AND f.scope_id=:s"
                        ),
                        {"id": file_id, "s": self.scope},
                    )
                    or 0
                )
                source = {"evidence_rank": rank, "origin": "user_file", "source_locator": ""}
            else:
                source = dict(source_row)
            info["origin"] = source["origin"]
            info["source_locator"] = source["source_locator"]
            info["evidence"] = {"ev": f"E{source['evidence_rank']}", "basis": "file_revision"}
        raw = bytes(info.pop("content"))
        info["media_type"] = mimetypes.guess_type(info["filename"])[0] or info["media_type"]
        if format == "base64":
            return self._bytes(info, raw, offset, limit)
        if format == "auto" and offset == 0 and info["media_type"].startswith("image/"):
            preview = _image_preview(raw)
            if preview is not None:
                return {**info, "format": "image", "preview": True, "image": preview}
        try:
            content, encoding = _document_text(raw, info["filename"])
        except ValueError as error:
            if str(error) == "files.not_text" and format == "auto":
                return self._bytes(info, raw, offset, limit)
            raise
        except (KeyError, zipfile.BadZipFile, ElementTree.ParseError):
            raise ValueError("files.invalid_document") from None
        chunk = content[offset : offset + limit]
        end = offset + len(chunk)
        return {
            **info,
            "format": "text",
            "encoding": encoding,
            "text": chunk,
            "offset": offset,
            "limit": limit,
            "total_chars": len(content),
            "truncated": end < len(content),
            "next_offset": end if end < len(content) else None,
        }

    @staticmethod
    def _bytes(info: dict[str, Any], raw: bytes, offset: int, limit: int) -> dict[str, Any]:
        chunk = raw[offset : offset + limit]
        end = offset + len(chunk)
        return {
            **info,
            "format": "base64",
            "data": base64.b64encode(chunk).decode("ascii"),
            "offset": offset,
            "limit": limit,
            "total_bytes": len(raw),
            "truncated": end < len(raw),
            "next_offset": end if end < len(raw) else None,
        }
