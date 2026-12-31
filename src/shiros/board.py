"""Owner-local task rooms. Only confirmed, addressed messages start model work."""

from __future__ import annotations

import base64
import binascii
import hashlib
import json
import sqlite3
import threading
from collections import deque
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Any, Literal, Self
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, model_validator

from shiros.apps.native_accounts import registered
from shiros.board_runner import BoardError
from shiros.knowledge_base import _check_no_secrets

Row = dict[str, Any]
MAX_MEMBERS = 16
MAX_ACTIVE = 8
MAX_PENDING = 64
MAX_TEXT_BYTES = 256 * 1024
MAX_FILE_BYTES = 4 * 1024 * 1024
MAX_REPLY = 512 * 1024
ID = Annotated[str, Field(pattern=r"^[0-9a-f]{32}$")]
Label = Annotated[str, Field(max_length=40, pattern=r"^[^\x00-\x1f\x7f]*$")]


class Invalid(ValueError):
    """A stable error code, independent of the caller's content."""


def safe(*values: str) -> None:
    try:
        if any("\0" in v for v in values):
            raise Invalid("invalid")
        _check_no_secrets(*values)
    except PermissionError:
        raise Invalid("sensitive") from None


class Config(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, hide_input_in_errors=True)
    name: Label
    kind: Literal["api", "native"]
    profile: str = Field(min_length=1, max_length=64)
    model: str = Field(min_length=1, max_length=200)
    effort: str = Field("", max_length=48)
    identity: str = Field("", max_length=96)
    settings_revision: str = Field("", max_length=96)
    admin: bool = False
    count: int = Field(1, ge=1, le=MAX_MEMBERS)
    orchestrator: (
        dict[Literal["planner", "executor"], Annotated[str, Field(pattern=r"^[a-z0-9.-]{1,120}$")]]
        | None
    ) = Field(None, min_length=2, max_length=2)

    @model_validator(mode="after")
    def checked(self) -> Self:
        self.name = self.name.strip()
        if not self.name:
            raise Invalid("invalid")
        if self.kind == "native":
            if not self.identity or not registered(self.profile):
                raise Invalid("member")
        elif not self.settings_revision:
            raise Invalid("member")
        if self.orchestrator and (self.profile != "antigravity" or self.kind != "native"):
            raise Invalid("invalid")
        safe(
            self.name, self.profile, self.model, self.effort, self.identity, self.settings_revision
        )
        return self


class Request(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, hide_input_in_errors=True)
    room: ID | None = None
    revision: str = Field("", pattern=r"^(?:[0-9a-f]{64})?$")
    name: str = Field("", max_length=200)
    nickname: Label = ""
    notice: str = Field("", max_length=4000)
    members: list[Config] = Field(default_factory=list, max_length=MAX_MEMBERS)
    member: ID | None = None
    request: ID | None = None
    config: Config | None = None
    admin: bool | None = None
    job: ID | None = None
    mentions: list[ID] = Field(default_factory=list, max_length=MAX_MEMBERS)
    target: str = Field("", pattern=r"^([a-f0-9]{32})?$")
    files: list[ID] = Field(default_factory=list, max_length=6)
    text: str = Field("", max_length=24000)
    file: ID | None = None
    content: str | None = Field(None, max_length=MAX_TEXT_BYTES)
    data: str | None = Field(None, max_length=5_592_408)
    confirm: bool = False


def now() -> str:
    return datetime.now(UTC).isoformat()


def uid() -> str:
    return uuid4().hex


def revision(room: Row) -> str:
    """Bind the send dialog to the exact group roster and settings the owner reviewed."""
    saved = {key: room[key] for key in ("id", "name", "nickname", "notice", "members", "closed")}
    return hashlib.sha256(json.dumps(saved, sort_keys=True).encode()).hexdigest()


def active(room: Row) -> dict[str, Row]:
    return {m["id"]: m for m in room["members"] if m["active"]}


def binding(member: Row) -> Row:
    return {k: v for k, v in member.items() if k not in {"id", "name", "admin", "active"}}


def rename(room: Row, label: str, skip: str = "") -> str:
    name = " ".join(label.split())
    if not name or len(name) > 40:
        raise Invalid("name")
    safe(name)
    used = {m["name"].casefold() for k, m in active(room).items() if k != skip}
    if skip != "me":
        used.add(room["nickname"].casefold())
    result = name
    seq = 1
    while result.casefold() in used:
        seq += 1
        tail = f" {seq}"
        result = name[: 40 - len(tail)] + tail
    return result


def add(room: Row, spec: Row) -> Row:
    if len(active(room)) >= MAX_MEMBERS:
        raise Invalid("full")
    member = {**spec, "id": uid(), "name": rename(room, spec["name"]), "active": True}
    room["members"].append(member)
    return member


def post(
    db: sqlite3.Connection,
    room: Row,
    author: str,
    text: str,
    *,
    target: str = "",
    mentions: list[str] | None = None,
    files: list[Row] | None = None,
) -> Row:
    safe(text)
    name = (
        room["nickname"]
        if author == "me"
        else ("系统" if author == "system" else active(room)[author]["name"])
    )
    item = dict(
        id=uid(),
        author=author,
        name=name,
        target=target,
        text=text,
        created=now(),
        mentions=mentions or [],
        files=files or [],
    )
    row = db.execute(
        "INSERT INTO posts(room,author,target,body) VALUES(?,?,?,?)",
        (room["id"], author, target, json.dumps(item, ensure_ascii=False)),
    )
    return dict(item, seq=row.lastrowid)


def history(
    db: sqlite3.Connection,
    room: str,
    member: str = "",
    target: str = "",
    before: int | None = None,
    after: int = 0,
) -> list[Row]:
    # Filter before applying a limit. Traffic between two other members must never
    # contaminate a public prompt, even when one of those members is the planner.
    where = "room=?"
    args: list[Any] = [room]
    if not member:
        where += " AND (target='' OR author='me' OR target='me')"
    elif target:
        where += " AND ((author=? AND target=?) OR (author=? AND target=?))"
        args.extend((member, target, target, member))
    else:
        where += " AND target=''"
    if before is not None:
        where += " AND seq<?"
        args.append(before)
    if after:
        where += " AND seq>?"
        args.append(after)
    rows = db.execute(
        "SELECT body FROM posts WHERE " + where + " ORDER BY seq DESC LIMIT 300", args
    )
    return [json.loads(row[0]) for row in rows][::-1]


def upload(db: sqlite3.Connection, room: str, req: Request) -> None:
    name = req.name.strip()
    if (
        not name
        or any(c in name for c in "/\\:\r\n")
        or name in {".", ".."}
        or (req.content is not None) == (req.data is not None)
    ):
        raise Invalid("file")
    safe(name)
    if req.content is not None:
        safe(req.content)
        raw = req.content.encode("utf-8")
        if len(raw) > MAX_TEXT_BYTES:
            raise Invalid("file")
    else:
        try:
            raw = base64.b64decode(req.data or "", validate=True)
        except (ValueError, binascii.Error):
            raise Invalid("file") from None
        # Do not bypass the credential check by sending a text document as binary.
        if b"\x00" not in raw:
            try:
                safe(raw.decode("utf-8"))
            except UnicodeDecodeError:
                pass
    if not raw or len(raw) > MAX_FILE_BYTES:
        raise Invalid("file")
    db.execute(
        "INSERT INTO files(id,room,name,created,text,body) VALUES(?,?,?,?,?,?)",
        (uid(), room, name, now(), req.content is not None, raw),
    )


def attached(db: sqlite3.Connection, room: str, ids: list[str]) -> list[Row]:
    result = []
    size = 0
    for fid in dict.fromkeys(ids):
        row = db.execute(
            "SELECT name,body FROM files WHERE id=? AND room=? AND text=1", (fid, room)
        ).fetchone()
        if not row:
            raise Invalid("file")
        size += len(row[1])
        if size > MAX_TEXT_BYTES:
            raise Invalid("file")
        result.append(dict(id=fid, name=row[0], content=row[1].decode("utf-8")))
    return result


@dataclass
class Chain:
    """Limit follow-ups to the provider configurations the owner confirmed."""

    allowed: dict[str, Row]
    remaining: int = 8


@dataclass
class Job:
    room: str
    member: str
    source: Row
    chain: Chain
    depth: int = 0
    id: str = field(default_factory=uid)
    created: str = field(default_factory=now)
    stop: threading.Event = field(default_factory=threading.Event)
    state: str = "queued"
    text: str = ""
    error: str = ""
    reply_id: str = ""
    events: list[Row] = field(default_factory=list)
    event_size: int = 0
    requests: set[str] = field(default_factory=set)

    @property
    def visible(self) -> bool:
        return not self.source["target"] or self.source["author"] == "me"

    def public(self) -> Row:
        return dict(
            id=self.id,
            member=self.member,
            target=self.member if self.source["target"] else "",
            state=self.state,
            text=self.text if self.state == "running" else "",
            error=self.error,
            created=self.created,
        )

    def detail(self) -> Row:
        # Exclusive to the owner detail route. Never stored or added to model input.
        return dict(
            self.public(),
            message_id=self.source["id"],
            reply_id=self.reply_id,
            source={k: v for k, v in self.source.items() if k != "seq"},
            answer=self.text,
            events=[dict(event) for event in self.events],
        )


class Board:
    def __init__(self, path: Path, runner: Callable[..., list[Row]]) -> None:
        self.path = path
        self.runner = runner
        self.lock = threading.RLock()
        self.queue: dict[str, Job] = {}
        self.recent: deque[tuple[str, Row]] = deque(maxlen=128)
        self.details: deque[tuple[str, Row]] = deque(maxlen=64)
        self.started = False

    @contextmanager
    def db(self) -> Iterator[sqlite3.Connection]:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.lock:
            db = sqlite3.connect(self.path, timeout=10)
            try:
                if not self.started:
                    db.executescript("""
                    CREATE TABLE IF NOT EXISTS rooms(
                       id TEXT PRIMARY KEY, name TEXT, updated TEXT, body TEXT);
                    CREATE TABLE IF NOT EXISTS posts(
                       seq INTEGER PRIMARY KEY,room TEXT,author TEXT,target TEXT,body TEXT);
                    CREATE INDEX IF NOT EXISTS posts_room ON posts(room,seq);
                    CREATE TABLE IF NOT EXISTS files(
                       id TEXT PRIMARY KEY,room TEXT,name TEXT,created TEXT,text INTEGER,body BLOB);
                    CREATE INDEX IF NOT EXISTS files_room ON files(room);
                    """)
                    self.started = True
                with db:
                    yield db
            finally:
                db.close()

    @staticmethod
    def read(db: sqlite3.Connection, room_id: str | None) -> Row:
        row = db.execute("SELECT body FROM rooms WHERE id=?", (room_id,)).fetchone()
        if not row:
            raise Invalid("room")
        return {"parent": "", "closed": False, "requests": [], **json.loads(row[0])}

    @staticmethod
    def save(db: sqlite3.Connection, room: Row) -> None:
        db.execute(
            "INSERT OR REPLACE INTO rooms VALUES(?,?,?,?)",
            (room["id"], room["name"], now(), json.dumps(room, ensure_ascii=False)),
        )

    def snapshot(self, room_id: str | None) -> Row:
        with self.db() as db:
            rooms = [
                dict(id=i, name=n, updated=t, parent=p or "", closed=bool(c))
                for i, n, t, p, c in db.execute(
                    "SELECT id,name,updated,json_extract(body,'$.parent'),"
                    "json_extract(body,'$.closed') FROM rooms ORDER BY updated DESC,rowid DESC"
                )
            ]
            if room_id is None:
                if not rooms:
                    return dict(rooms=[], room=None)
                room_id = rooms[0]["id"]
            room = self.read(db, room_id)
            room["revision"] = revision(room)
            room["messages"] = history(db, room_id)
            room["files"] = [
                dict(id=i, name=n, size=s, text=bool(t), created=c)
                for i, n, s, t, c in db.execute(
                    "SELECT id,name,length(body),text,created FROM files "
                    "WHERE room=? ORDER BY created DESC,rowid DESC",
                    (room_id,),
                )
            ]
            room["jobs"] = [data for rid, data in self.recent if rid == room_id] + [
                j.public() for j in self.queue.values() if j.room == room_id and j.visible
            ]
            return dict(rooms=rooms, room=room)

    def detail(self, room: Row, req: Request) -> Row:
        ids = {m["id"] for m in room["members"]}
        if req.member not in ids or (req.target and req.target not in ids):
            raise Invalid("member")

        def matches(job: Row) -> bool:
            source = job["source"]
            other = source["author"] if source["target"] and source["author"] != "me" else ""
            return job["member"] == req.member and other == req.target

        past = [data for rid, data in self.details if rid == room["id"] and matches(data)]
        live = [
            j.detail()
            for j in self.queue.values()
            if j.room == room["id"] and j.member == req.member
        ]
        return {"jobs": past + [data for data in live if matches(data)]}

    @staticmethod
    def propose(room: Row, job: Job, name: str, others: object) -> None:
        if (
            room["parent"]
            or not isinstance(others, list)
            or not others
            or len(others) > MAX_MEMBERS
            or any(not isinstance(i, str) for i in others)
        ):
            raise Invalid("invalid")
        participants = list(dict.fromkeys([job.member, *others]))
        members = active(room)
        if len(participants) < 2 or any(
            k not in members or binding(members[k]) != job.chain.allowed.get(k)
            for k in participants
        ):
            raise Invalid("member")
        if not name or len(name) > 64 or any(c in name for c in "\r\n"):
            raise Invalid("name")
        pending = [r for r in room["requests"] if r["status"] == "pending"]
        if len(pending) >= 16 or any(
            set(r["participants"]) == set(participants) and r["name"] == name for r in pending
        ):
            raise Invalid("busy")
        # Bound the decisions retained on the main room without expiring pending requests.
        room["requests"] = [r for r in room["requests"] if r["status"] != "pending"][-64:] + pending
        room["requests"].append(
            dict(
                id=uid(),
                author=job.member,
                name=name,
                participants=participants,
                status="pending",
                child="",
                created=now(),
            )
        )

    def decide(
        self, db: sqlite3.Connection, room: Row, actor: str, key: str | None, approve: bool
    ) -> str:
        members = active(room)
        proposal = next((r for r in room["requests"] if r["id"] == key), None)
        if room["parent"] or not proposal or proposal["status"] != "pending":
            raise Invalid("proposal")
        if actor != "me" and (
            not members.get(actor, {}).get("admin") or actor == proposal["author"]
        ):
            raise Invalid("denied")
        if not set(proposal["participants"]) <= members.keys():
            raise Invalid("member")
        proposal["status"] = "approved" if approve else "rejected"
        proposal["reviewer"] = actor
        if approve:
            child = dict(
                id=uid(),
                parent=room["id"],
                closed=False,
                name=proposal["name"],
                nickname=room["nickname"],
                notice="",
                requests=[],
                members=[members[k] for k in proposal["participants"]],
            )
            self.save(db, child)
            proposal["child"] = child["id"]
        return str(proposal["child"])

    def revoke(
        self, db: sqlite3.Connection, room: Row, key: str, stop: list[Job], *, demote: bool = False
    ) -> None:
        """Removal or rebinding revokes pending and delegated access under this identity."""
        revoked = {room["id"]}
        for req in room["requests"]:
            if not demote and req["status"] == "pending" and key in req["participants"]:
                req["status"] = "rejected"
        if not room["parent"]:
            children = db.execute(
                "SELECT body FROM rooms WHERE json_extract(body,'$.parent')=? "
                "AND json_extract(body,'$.closed')=0",
                (room["id"],),
            ).fetchall()
            for row in children:
                child = json.loads(row[0])
                member = active(child).get(key)
                if member and demote and member["admin"]:
                    member["admin"] = False
                    self.save(db, child)
                elif member and not demote:
                    member["active"] = False
                    revoked.add(child["id"])
                    post(db, child, "system", member["name"] + " 已移出子群")
                    self.save(db, child)
        if not demote:
            stop.extend(
                j
                for j in self.queue.values()
                if j.room in revoked
                and (j.member == key or (j.source["target"] and j.source["author"] == key))
            )

    def handle(self, action: str, req: Request) -> Row:
        if action == "state":
            return self.snapshot(req.room)
        launch: list[Job] = []
        stop: list[Job] = []
        child = ""
        with self.lock:
            with self.db() as db:
                if action == "create":
                    room: Row = dict(
                        id=uid(),
                        parent="",
                        closed=False,
                        requests=[],
                        members=[],
                        nickname=req.nickname.strip() or "我",
                    )
                else:
                    room = self.read(db, req.room)
                rid = room["id"]
                members = active(room)
                if action == "detail":
                    return self.detail(room, req)
                if action == "audit":
                    posts = db.execute(
                        "SELECT body FROM posts WHERE room=? AND target NOT IN ('','me') "
                        "AND author!='me' ORDER BY seq",
                        (rid,),
                    )
                    return {"messages": [json.loads(row[0]) for row in posts]}
                if room["closed"] and action != "download":
                    raise Invalid("closed")
                if room["parent"] and (action == "invite" or req.config):
                    raise Invalid("denied")
                if action in {"create", "settings"}:
                    name = req.name.strip()
                    if not name or len(name) > 64:
                        raise Invalid("name")
                    safe(name, req.notice, req.nickname)
                    room.update(
                        name=name,
                        notice=req.notice.strip(),
                        nickname=rename(room, req.nickname or room["nickname"], "me"),
                    )
                if action in {"invite", "create"}:
                    if action == "invite" and not req.members:
                        raise Invalid("member")
                    for spec in req.members:
                        for _ in range(spec.count):
                            invited = add(room, spec.model_dump(exclude={"count"}))
                            if action == "invite":
                                post(db, room, "system", invited["name"] + " 加入群聊")
                elif action in {"approve", "reject"}:
                    child = self.decide(db, room, "me", req.request, action == "approve")
                elif action == "close":
                    if not room["parent"]:
                        raise Invalid("invalid")
                    room["closed"] = True
                    stop = [j for j in self.queue.values() if j.room == rid]
                elif action in {"member", "kick"}:
                    if not req.member or req.member not in members:
                        raise Invalid("member")
                    agent = members[req.member]
                    if action == "kick" or req.config:
                        self.revoke(db, room, req.member, stop)
                    if action == "kick":
                        agent["active"] = False
                        post(db, room, "system", agent["name"] + " 已移出群聊")
                    else:
                        if req.config:
                            agent.update(req.config.model_dump(exclude={"count", "name", "admin"}))
                            # Keep the owner's transcript, never replay it to a new identity.
                            agent["history_after"] = db.execute(
                                "SELECT coalesce(max(seq),0) FROM posts WHERE room=?", (rid,)
                            ).fetchone()[0]
                        if req.name:
                            agent["name"] = rename(room, req.name, req.member)
                        if req.admin is not None:
                            if agent["admin"] and not req.admin and not req.config:
                                self.revoke(db, room, req.member, stop, demote=True)
                            agent["admin"] = req.admin
                elif action == "file":
                    upload(db, rid, req)
                elif action == "download":
                    row = db.execute(
                        "SELECT name,body FROM files WHERE room=? AND id=?", (rid, req.file)
                    ).fetchone()
                    if not row:
                        raise Invalid("file")
                    return {"name": row[0], "data": base64.b64encode(row[1]).decode("ascii")}
                elif action == "remove-file":
                    if not db.execute(
                        "DELETE FROM files WHERE id=? AND room=?", (req.file, rid)
                    ).rowcount:
                        raise Invalid("file")
                elif action == "stop":
                    if not (req.job or req.member):
                        raise Invalid("invalid")
                    stop = [
                        j
                        for j in self.queue.values()
                        if j.room == rid
                        and (not req.job or j.id == req.job)
                        and (not req.member or j.member == req.member)
                    ]
                elif action == "say":
                    if not req.confirm:
                        raise Invalid("confirm")
                    if req.revision and req.revision != revision(room):
                        raise Invalid("changed")
                    text = req.text.strip()
                    if not text or (req.target and req.mentions):
                        raise Invalid("invalid")
                    agents = list(dict.fromkeys(req.mentions))
                    targets = (
                        [req.target]
                        if req.target
                        else agents
                        or [k for k, m in members.items() if m["admin"]]
                        or list(members)
                    )
                    if not set(targets) <= members.keys():
                        raise Invalid("member")
                    if len(targets) + len(self.queue) > MAX_PENDING:
                        raise Invalid("busy")
                    refs = attached(db, rid, req.files)
                    source = post(
                        db,
                        room,
                        "me",
                        text,
                        target=req.target,
                        mentions=agents,
                        files=[dict(id=f["id"], name=f["name"]) for f in refs],
                    )
                    chain = Chain({key: binding(member) for key, member in members.items()})
                    launch = [Job(rid, key, source, chain) for key in targets]
                elif action != "settings":
                    raise Invalid("invalid")
                self.save(db, room)
            self.schedule(stop, launch)
            return self.snapshot(child or rid)

    def finish(self, job: Job, state: str, error: str = "") -> None:
        job.state = state
        job.error = error
        self.details.append((job.room, job.detail()))
        job.text = ""
        self.queue.pop(job.id, None)
        if job.visible:
            self.recent.append((job.room, job.public()))

    def schedule(self, stop: list[Job], launch: list[Job]) -> None:
        """Hold one slot per member so simultaneous messages retain their ordering."""
        for job in stop:
            job.stop.set()
            if job.state == "queued":
                self.finish(job, "stopped")
            else:
                job.state = "stopped"
        for job in launch:
            self.queue[job.id] = job
        busy = {j.member for j in self.queue.values() if j.state != "queued"}
        for job in self.queue.values():
            if len(busy) >= MAX_ACTIVE:
                break
            if job.state != "queued" or job.member in busy:
                continue
            busy.add(job.member)
            job.state = "running"
            threading.Thread(target=self.execute, args=(job,), daemon=True).start()

    def context(self, job: Job) -> tuple[Row, Row]:
        with self.db() as db:
            room = self.read(db, job.room)
            member = active(room).get(job.member)
            if (
                not member
                or room["closed"]
                or job.stop.is_set()
                or binding(member) != job.chain.allowed.get(job.member)
            ):
                raise Invalid("stopped")
            source = job.source
            private = source["author"] if source["target"] else ""
            after = max(
                member.get("history_after", 0),
                active(room).get(private, {}).get("history_after", 0),
            )
            prior = history(db, job.room, job.member, private, source["seq"], after)
            files = attached(db, job.room, [f["id"] for f in source["files"]])
            people = [dict(id="me", name=room["nickname"], admin=True)]
            people.extend(
                dict(id=k, name=m["name"], admin=m["admin"])
                for k, m in active(room).items()
                if binding(m) == job.chain.allowed.get(k)
            )
            if private:
                people = [person for person in people if person["id"] in {private, job.member}]
            can_subgroup = not room["parent"] and not private
            proposals = []
            if can_subgroup and member["admin"]:
                allowed = {p["id"] for p in people}
                proposals = [
                    r
                    for r in room["requests"]
                    if r["status"] == "pending"
                    and r["author"] != job.member
                    and set(r["participants"]) <= allowed
                ]
                job.requests = {r["id"] for r in proposals}
            return member, dict(
                room_name=room["name"],
                announcement=room["notice"] if not private else "",
                members=people,
                history=prior,
                files=files,
                message={k: v for k, v in source.items() if k != "seq"},
                user_id="me",
                authorized=True,
                requests=proposals,
                temporary=bool(room["parent"]),
                can_subgroup=can_subgroup,
            )

    def actions(
        self,
        db: sqlite3.Connection,
        room: Row,
        job: Job,
        commands: list[Row],
        stop: list[Job],
        launch: list[Job],
    ) -> None:
        """The model proposes operations, never supplies identity, roles or provider config."""
        if job.source["target"] or job.depth >= 2:
            return
        sender = job.member
        author = active(room)[sender]
        for action in commands[:8]:
            if job.chain.remaining <= 0:
                break
            kind = action.get("kind")
            target = action.get("target")
            text = action.get("text", "")
            if not isinstance(text, str) or not isinstance(target, str):
                continue
            text = text.strip()
            if (
                (not text and kind not in {"kick", "notice", "approve", "reject"})
                or len(text) > 24000
                or (kind not in {"dm", "subgroup"} and not author["admin"])
            ):
                continue
            if kind not in {
                "assign",
                "dm",
                "invite",
                "rename",
                "kick",
                "notice",
                "subgroup",
                "approve",
                "reject",
            }:
                continue
            if room["parent"] and kind in {"invite", "subgroup", "approve", "reject"}:
                continue
            recipient = active(room).get(target)
            if kind not in {"notice", "subgroup", "approve", "reject"} and not (
                kind == "dm" and target == "me"
            ):
                if (
                    not recipient
                    or binding(recipient) != job.chain.allowed.get(target)
                    or (target == sender and kind not in {"invite", "rename"})
                ):
                    continue
            try:
                safe(text)
                if kind == "subgroup":
                    self.propose(room, job, text, action.get("members"))
                elif kind in {"approve", "reject"}:
                    if target not in job.requests:
                        continue
                    self.decide(db, room, sender, target, kind == "approve")
                elif kind in {"assign", "dm"}:
                    if len(self.queue) + len(launch) >= MAX_PENDING:
                        break
                    direct = kind == "dm"
                    source = post(
                        db,
                        room,
                        sender,
                        text,
                        target=target if direct else "",
                        mentions=[] if direct else [target],
                    )
                    if target != "me":
                        launch.append(Job(job.room, target, source, job.chain, job.depth + 1))
                elif kind == "notice" and len(text) <= 4000:
                    room["notice"] = text
                    post(db, room, "system", author["name"] + " 更新了群公告")
                elif recipient and kind == "invite":
                    newcomer = add(room, {**recipient, "admin": False, "name": text})
                    job.chain.allowed[newcomer["id"]] = binding(newcomer)
                    post(db, room, "system", author["name"] + " 邀请了 " + newcomer["name"])
                elif recipient and kind == "kick" and not recipient["admin"]:
                    recipient["active"] = False
                    self.revoke(db, room, target, stop)
                    launch[:] = [j for j in launch if j.member != target]
                    post(db, room, "system", author["name"] + " 移除了 " + recipient["name"])
                elif recipient and kind == "rename":
                    previous = recipient["name"]
                    recipient["name"] = rename(room, text, target)
                    post(
                        db,
                        room,
                        "system",
                        author["name"] + " 将 " + previous + " 改名为 " + recipient["name"],
                    )
                else:
                    continue
            except Invalid:
                continue
            job.chain.remaining -= 1

    def execute(self, job: Job) -> None:
        launch: list[Job] = []
        stop: list[Job] = []

        def emit(chunk: str) -> None:
            with self.lock:
                if job.stop.is_set():
                    return
                if len(job.text) + len(chunk) > MAX_REPLY:
                    raise Invalid("output_limit")
                job.text += chunk

        def on_event(kind: str, text: str) -> None:
            if kind not in {"summary", "reasoning", "tool", "status"} or not text:
                return
            with self.lock:
                if job.stop.is_set():
                    return
                job.event_size += len(text)
                if job.event_size > 2 * MAX_REPLY or len(job.events) >= 4096:
                    raise Invalid("output_limit")
                if (
                    kind in {"reasoning", "summary"}
                    and job.events
                    and job.events[-1]["kind"] == kind
                ):
                    job.events[-1]["text"] += text
                else:
                    job.events.append(dict(kind=kind, text=text, created=now()))

        error = ""
        try:
            member, context = self.context(job)
            commands = self.runner(member, context, job.stop, emit, on_event=on_event)
        except (BoardError, Invalid) as exc:
            error = str(exc)
        except Exception:
            # Never include transport errors, raw model output or paths in status.
            error = "unavailable"
        with self.lock:
            if not error:
                try:
                    with self.db() as db:
                        room = self.read(db, job.room)
                        if job.stop.is_set() or room["closed"] or job.member not in active(room):
                            raise Invalid("stopped")
                        answer = job.text.strip()
                        if answer:
                            reply = post(
                                db,
                                room,
                                job.member,
                                answer,
                                target=job.source["author"] if job.source["target"] else "",
                            )
                            job.reply_id = reply["id"]
                        if not answer and not commands:
                            raise Invalid("empty")
                        self.actions(db, room, job, commands, stop, launch)
                        self.save(db, room)
                except Invalid as exc:
                    error = str(exc)
                except Exception:
                    error = "unavailable"
            if job.stop.is_set() or error == "stopped":
                self.finish(job, "stopped")
            elif error:
                self.finish(job, "failed", error)
            else:
                self.finish(job, "done")
            self.schedule([] if error else stop, [] if error else launch)
