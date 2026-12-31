"""Import a chosen native session without running the CLI against the user's data."""

from __future__ import annotations

import json
import os
import re
import shutil
import sqlite3
import subprocess
import tempfile
import threading
from contextlib import closing, contextmanager
from pathlib import Path

from shiros import agent_transport as transport
from shiros.agent_transport import AgentError
from shiros.native_agents import stamp

_lock = threading.Lock()


def source():
    data = Path(os.getenv("XDG_DATA_HOME") or Path.home() / ".local/share")
    return data / "opencode" / "opencode.db"


def _stat(path):
    if not path.is_file():
        return None
    s = path.stat()
    return s.st_size, s.st_mtime_ns, s.st_ino


@contextmanager
def _snapshot(original):
    """SQLite may recover the WAL or create SHM files. Only open a stable private copy."""
    if not original.is_file():
        raise AgentError("no_archive")
    transport.ROOT.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(prefix="import-", dir=transport.ROOT) as tmp:
        home = Path(tmp)
        directory = home / "opencode"
        directory.mkdir()
        paths = [original, Path(str(original) + "-wal"), Path(str(original) + "-journal")]
        before = [_stat(p) for p in paths]
        for path, info in zip(paths, before, strict=True):
            if info:
                shutil.copyfile(path, directory / path.name)
        if before != [_stat(p) for p in paths]:
            raise AgentError("archive_busy")
        yield home


def _records(home, profile):
    with closing(sqlite3.connect(home / "opencode/opencode.db")) as db:
        db.execute("pragma trusted_schema=OFF")
        db.execute("pragma query_only=ON")
        for sid, title, updated in db.execute(
            "SELECT id,title,time_updated FROM session WHERE time_archived IS NULL "
            "AND parent_id IS NULL ORDER BY time_updated DESC"
        ):
            if re.fullmatch(r"ses_[a-zA-Z0-9_-]+", sid):
                yield dict(
                    id=sid,
                    title=(title or "未命名会话")[:140],
                    updated=updated / 1000,
                    handle=stamp("opencode-import", profile, sid, title, updated),
                )


def _run(program, env, cwd, *args):
    proc = subprocess.run(
        [program, *args],
        cwd=cwd,
        env=env,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        timeout=100,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    if proc.returncode:
        raise AgentError("import_failed")
    return proc.stdout


def history(req, *, copy=False):
    # Archived copies are rewritten to the private, local Gemma model. Never
    # route those messages through a remote provider on an unrelated login.
    if req.profile != "opencode" or (copy and not req.confirm):
        raise AgentError("confirm")
    with _lock, _snapshot(source()) as home:
        entries = list(_records(home, req.profile))
        if not copy:
            return {"items": entries}
        if not any(item["id"] == req.session and item["handle"] == req.handle for item in entries):
            raise AgentError("changed")
        args, env, cwd = transport.launch(req.profile)
        managed = Path(env["XDG_DATA_HOME"]) / "opencode/opencode.db"
        if managed.exists():
            with closing(sqlite3.connect(managed.as_uri() + "?mode=ro", uri=True)) as db:
                if db.execute("SELECT 1 FROM session WHERE id=?", (req.session,)).fetchone():
                    raise AgentError("imported")
        raw = _run(args[0], {**env, "XDG_DATA_HOME": str(home)}, cwd, "export", req.session)
        data = json.loads(raw)
        info = data["info"]
        if info["id"] != req.session or not data.get("messages"):
            raise AgentError("import_failed")
        # No upstream shares, permissions or external provider selection survive the copy.
        for field in ("share", "workspaceID", "permission", "parentID", "path", "agent"):
            info.pop(field, None)
        info.update(
            directory=str(cwd),
            projectID="global",
            model={"id": "gemma", "providerID": "shiros"},
            title="副本 · " + (info.get("title") or "未命名会话"),
        )
        for msg in data["messages"]:
            meta = msg["info"]
            if meta.get("sessionID") != req.session:
                raise AgentError("import_failed")
            if meta.get("role") == "user":
                meta["model"] = {"modelID": "gemma", "providerID": "shiros"}
                meta["agent"] = "build"
        file = home / "selected.json"
        file.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        response = _run(args[0], env, cwd, "import", str(file))
        if req.session.encode() not in response:
            raise AgentError("import_failed")
        return {"id": req.session}
