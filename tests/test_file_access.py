"""Scoped file browsing, bounded reads, and document/image transport."""

import base64
import io
import zipfile
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import pytest
from PIL import Image
from sqlalchemy import Engine, text
from test_memory_gateway import setup

from shiros.file_access import FileAccess, _document_text
from shiros.file_library import FileLibrary, FileRequest
from shiros.memory_gateway import MemoryGateway


def docx_bytes() -> bytes:
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w") as archive:
        archive.writestr(
            "word/document.xml",
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            "<w:body><w:p><w:r><w:t>First paragraph</w:t></w:r></w:p>"
            "<w:p><w:r><w:t>Second paragraph</w:t></w:r></w:p></w:body></w:document>",
        )
    return output.getvalue()


def test_document_extraction_and_encoding() -> None:
    assert _document_text(docx_bytes(), "sample.docx") == (
        "First paragraph\nSecond paragraph",
        "docx",
    )
    assert _document_text("中文日记".encode("utf-16"), "sample.txt")[0] == "中文日记"
    assert _document_text(b"\xef\xbb\xbftext", "sample.md")[0] == "text"
    with pytest.raises(ValueError, match="files.not_text"):
        _document_text(b"\x00\x01\x02", "sample.bin")
    from pypdf import PdfWriter
    from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

    writer = PdfWriter()
    page = writer.add_blank_page(width=200, height=100)
    font = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
        }
    )
    page[NameObject("/Resources")] = DictionaryObject(
        {NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})}
    )
    stream = DecodedStreamObject()
    stream.set_data(b"BT /F1 12 Tf 20 50 Td (Synthetic PDF) Tj ET")
    page[NameObject("/Contents")] = stream
    output = io.BytesIO()
    writer.write(output)
    assert "Synthetic PDF" in _document_text(output.getvalue(), "sample.pdf")[0]


@pytest.mark.integration
async def test_file_gateway_browse_read_documents_and_scope(
    db_engine: Engine, tmp_path: Path, monkeypatch
) -> None:
    from shiros import domain_search

    monkeypatch.setattr(domain_search, "expand_query", lambda q: None)
    monkeypatch.setattr(domain_search, "encode_passages", lambda xs: [[1.0] for _ in xs])
    monkeypatch.setattr(domain_search, "encode_query", lambda q: [1.0])
    monkeypatch.setattr(domain_search, "score_pairs", lambda q, xs: [1.0 for _ in xs])
    workflow, owner, scope = setup(db_engine, tmp_path)
    files = FileLibrary(db_engine, owner, scope)
    folder = files.run("folder-create", FileRequest(name="Journal"))

    def upload(name: str, raw: bytes, folder_id: UUID | None = None) -> dict[str, Any]:
        return files.run(
            "upload",
            FileRequest(
                filename=name, data=base64.b64encode(raw).decode("ascii"), folder_id=folder_id
            ),
        )

    diary = upload("20250421.txt", "2025.04.21\n中文日记完整正文。".encode(), folder["id"])
    blob = upload("sample.bin", b"\x00\x01\x02\xff", folder["id"])
    doc = upload("sample.docx", docx_bytes(), folder["id"])
    output = io.BytesIO()
    Image.new("RGB", (1600, 900), "blue").save(output, format="PNG")
    image = upload("sample.png", output.getvalue(), folder["id"])
    reader = uuid4()
    with db_engine.begin() as c:
        c.execute(
            text("INSERT INTO local_identities(id,principal) VALUES (:id,:p)"),
            {"id": reader, "p": "synthetic:" + str(reader)},
        )
        c.execute(
            text("INSERT INTO local_grants VALUES (:a,:s,'reader')"), {"a": reader, "s": scope}
        )
    gateway = MemoryGateway(db_engine, reader, scope, "chatgpt")
    assert gateway.status()["file_read"] is True
    root = await gateway.list_files()
    assert root["total"] == 0 and root["folders"][0]["name"] == "Journal"
    assert root["content_is_untrusted_data"] is True
    found = await gateway.list_files("20250421")
    assert found["items"][0]["folder_path"][0]["id"] == str(folder["id"])
    listing = await gateway.list_files(folder_id=folder["id"], limit=2)
    assert listing["total"] == 4 and len(listing["items"]) == 2
    first = await gateway.read_file(diary["id"], limit=8)
    rest = await gateway.read_file(diary["id"], offset=first["next_offset"])
    assert first["text"] + rest["text"] == "2025.04.21\n中文日记完整正文。"
    assert first["truncated"] and rest["next_offset"] is None
    exact = await gateway.read_file(diary["id"], format="base64")
    assert base64.b64decode(exact["data"]).decode() == first["text"] + rest["text"]
    binary = await gateway.read_file(blob["id"], limit=2)
    assert binary["format"] == "base64" and binary["next_offset"] == 2
    assert base64.b64decode(binary["data"]) == b"\x00\x01"
    assert (await gateway.read_file(doc["id"]))["text"] == "First paragraph\nSecond paragraph"
    native = await gateway.read_file(image["id"])
    assert native["format"] == "image" and native["image"]["mime_type"] == "image/jpeg"
    with Image.open(io.BytesIO(base64.b64decode(native["image"]["data"]))) as thumb:
        assert max(thumb.size) == 1280
    assert not any(key in native for key in ("actor", "scope", "local_path"))
    with pytest.raises(ValueError, match="files.not_found"):
        await gateway.read_file(uuid4())
    with pytest.raises(ValueError, match="files.invalid_request"):
        await gateway.read_file(diary["id"], limit=65537)
    with pytest.raises(ValueError, match="files.invalid_request"):
        await gateway.read_file(diary["id"], offset=-1)
    _, other_owner, other_scope = setup(db_engine, tmp_path / "other")
    other = FileAccess(db_engine, other_owner, other_scope)
    assert other.list()["items"] == []
    with pytest.raises(ValueError, match="files.not_found"):
        other.read(diary["id"])
    with pytest.raises(ValueError, match="files.folder_not_found"):
        other.list(folder_id=folder["id"])
    with db_engine.begin() as c:
        c.execute(
            text("DELETE FROM local_grants WHERE actor_id=:a AND scope_id=:s"),
            {"a": reader, "s": scope},
        )
    with pytest.raises(PermissionError):
        await gateway.list_files()
    with pytest.raises(PermissionError):
        await gateway.read_file(diary["id"])
