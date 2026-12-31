"""Ciphertext-only storage. The 256-bit master key belongs to the isolated vault service."""

import hashlib
import hmac
import json
import secrets
import sqlite3
import string
import struct
import time
from contextlib import closing
from pathlib import Path
from uuid import UUID, uuid4

from cryptography.hazmat.primitives.ciphers.aead import AESGCM


class PrivateSpace:
    def __init__(self, database: Path, master_key: bytes):
        if len(master_key) != 32:
            raise ValueError("Expected a 256-bit vault key")
        self.database = database
        self.cipher = AESGCM(hmac.digest(master_key, b"private-space/content/v1", "sha256"))
        self.passkey_seed = hmac.digest(master_key, b"private-space/login/v1", "sha256")
        with closing(sqlite3.connect(database)) as db, db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, meta BLOB, body BLOB)"
            )

            db.execute("CREATE TABLE IF NOT EXISTS owner_sessions (digest BLOB PRIMARY KEY)")

    def start_session(self) -> str:
        token = secrets.token_urlsafe(32)
        digest = hashlib.sha256(token.encode()).digest()
        with closing(sqlite3.connect(self.database)) as db, db:
            db.execute("INSERT INTO owner_sessions VALUES (?)", (digest,))
        return token

    def has_session(self, token: str) -> bool:
        digest = hashlib.sha256(token.encode()).digest()
        with closing(sqlite3.connect(self.database)) as db:
            return (
                db.execute("SELECT 1 FROM owner_sessions WHERE digest = ?", (digest,)).fetchone()
                is not None
            )

    def end_session(self, token: str) -> None:
        digest = hashlib.sha256(token.encode()).digest()
        with closing(sqlite3.connect(self.database)) as db, db:
            db.execute("DELETE FROM owner_sessions WHERE digest = ?", (digest,))

    def hourly_passkey(self, timestamp: float | None = None) -> str:
        hour = int(time.time() if timestamp is None else timestamp) // 3600
        alphabet = string.ascii_letters + string.digits + "!#$%&*+-=?"
        counter = 0
        while True:
            block = hmac.digest(self.passkey_seed, struct.pack(">QQ", hour, counter), "sha256")
            counter += 1
            value = "".join(alphabet[b % len(alphabet)] for b in block)
            if (
                any(c.isalpha() for c in value)
                and any(c.isdigit() for c in value)
                and any(c in string.punctuation for c in value)
            ):
                return value

    def _seal(self, value: bytes, context: bytes) -> bytes:
        nonce = secrets.token_bytes(12)
        return nonce + self.cipher.encrypt(nonce, value, context)

    def _open(self, sealed: bytes, context: bytes) -> bytes:
        return self.cipher.decrypt(sealed[:12], sealed[12:], context)

    @staticmethod
    def legacy_section(mime: str) -> str:
        if mime.startswith("image/"):
            return "gallery"
        return "secrets" if mime == "text/plain" else "files"

    def save(
        self,
        name: str,
        mime: str,
        content: bytes,
        item: UUID | None = None,
        *,
        section: str | None = None,
        folder: str | None = None,
        revision: int | None = None,
    ) -> UUID:
        item = item or uuid4()
        with closing(sqlite3.connect(self.database)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT meta FROM items WHERE id=?", (str(item),)).fetchone()
            prior = json.loads(self._open(row[0], item.bytes + b"meta")) if row else {}
            current = prior.get("revision", 1 if row else 0)
            if revision is not None and revision != current:
                raise ValueError("private.revision_conflict")
            metadata = {
                "name": name,
                "mime": mime,
                "size": len(content),
                "section": section or prior.get("section") or self.legacy_section(mime),
                "folder": prior.get("folder", "") if folder is None else folder,
                "revision": current + 1,
            }
            db.execute(
                "INSERT OR REPLACE INTO items VALUES (?, ?, ?)",
                (
                    str(item),
                    self._seal(
                        json.dumps(metadata, ensure_ascii=False).encode(), item.bytes + b"meta"
                    ),
                    self._seal(content, item.bytes + b"body"),
                ),
            )
        return item

    def organize(self, item: UUID, name: str, folder: str, revision: int) -> None:
        with closing(sqlite3.connect(self.database)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT meta FROM items WHERE id=?", (str(item),)).fetchone()
            if row is None:
                raise KeyError(item)
            meta = json.loads(self._open(row[0], item.bytes + b"meta"))
            if meta.get("revision", 1) != revision:
                raise ValueError("private.revision_conflict")
            meta.update(name=name, folder=folder, revision=revision + 1)
            sealed = self._seal(json.dumps(meta, ensure_ascii=False).encode(), item.bytes + b"meta")
            db.execute("UPDATE items SET meta=? WHERE id=?", (sealed, str(item)))

    def entries(self) -> list[dict]:
        with closing(sqlite3.connect(self.database)) as db:
            items = []
            for item, meta in db.execute("SELECT id, meta FROM items ORDER BY rowid DESC"):
                data = json.loads(self._open(meta, UUID(item).bytes + b"meta"))
                data.setdefault("section", self.legacy_section(data["mime"]))
                data.setdefault("revision", 1)
                data.setdefault("folder", "")
                items.append({"id": item, **data})
            return items

    def view(self, item: UUID, thumbnail: bool = False) -> dict:
        from base64 import b64encode
        from io import BytesIO

        from PIL import Image, ImageOps

        with closing(sqlite3.connect(self.database)) as db:
            row = db.execute("SELECT meta,body FROM items WHERE id=?", (str(item),)).fetchone()
        if row is None:
            raise KeyError(item)
        meta = json.loads(self._open(row[0], item.bytes + b"meta"))
        mime = meta["mime"]
        content = self._open(row[1], item.bytes + b"body")
        if mime.startswith("image/"):
            try:
                with Image.open(BytesIO(content)) as image:
                    if image.width * image.height > 40_000_000:
                        return {"format": "unavailable"}
                    image.thumbnail((360, 360) if thumbnail else (2400, 2400))
                    rgb = ImageOps.exif_transpose(image).convert("RGBA")
                    rgb.info.clear()
                    output = BytesIO()
                    rgb.save(output, "WEBP", quality=80 if thumbnail else 92)
                return {
                    "format": "image",
                    "mime": "image/webp",
                    "data": b64encode(output.getvalue()).decode(),
                }
            except (OSError, ValueError, Image.DecompressionBombError):
                return {"format": "unavailable"}
        if thumbnail:
            return {"format": "unavailable"}
        if mime.startswith("text/") or mime == "application/json":
            return {"format": "text", "text": content.decode("utf-8-sig", errors="replace")}
        if mime == "application/pdf":
            from pypdf import PdfReader

            try:
                reader = PdfReader(BytesIO(content))
                text = "\n\n".join((page.extract_text() or "") for page in reader.pages[:40])
                if text.strip():
                    return {"format": "text", "text": text[:200000]}
            except Exception:
                pass
        return {"format": "unavailable"}

    def read(self, item: UUID) -> bytes:
        with closing(sqlite3.connect(self.database)) as db:
            row = db.execute("SELECT body FROM items WHERE id=?", (str(item),)).fetchone()
        if row is None:
            raise KeyError(item)
        return self._open(row[0], item.bytes + b"body")

    def delete(self, item: UUID) -> None:
        with closing(sqlite3.connect(self.database)) as db, db:
            db.execute("DELETE FROM items WHERE id=?", (str(item),))


def password_digest(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=2**17, r=8, p=1, maxmem=256 << 20)
