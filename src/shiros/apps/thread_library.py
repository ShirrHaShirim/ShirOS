"""Actor-scoped organization for assistant threads. These labels never grant source access."""

from typing import Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

from shiros.apps.code_projects import Project


class Edit(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    action: Literal["create", "rename", "remove", "classify"]
    kind: Literal["project", "tag"] = "project"
    node: UUID | None = None
    configuration: Project | None = None
    parent: UUID | None = None
    name: str = Field("", max_length=100)
    project: UUID | None = None
    tags: list[UUID] = Field(default_factory=list, max_length=128)


# As with ShirCode jobs, initialize this optional workbench module on first use.
_TABLES = (
    """CREATE TABLE IF NOT EXISTS assistant_collections(
        scope_id uuid NOT NULL, actor_id uuid NOT NULL,
        kind text NOT NULL CHECK(kind IN ('project','tag')),
        id uuid NOT NULL, parent uuid, name text NOT NULL,
        PRIMARY KEY(scope_id,actor_id,kind,id),
        FOREIGN KEY(scope_id,actor_id,kind,parent) REFERENCES assistant_collections
    )""",
    "ALTER TABLE assistant_collections ADD COLUMN IF NOT EXISTS configuration jsonb",
    """CREATE UNIQUE INDEX IF NOT EXISTS assistant_collection_name
       ON assistant_collections(scope_id,actor_id,kind,coalesce(parent::text,''),lower(name))""",
    """CREATE TABLE IF NOT EXISTS assistant_memberships(
        scope_id uuid NOT NULL, actor_id uuid NOT NULL, thread_id uuid NOT NULL,
        kind text NOT NULL, node_id uuid NOT NULL,
        PRIMARY KEY(scope_id,actor_id,thread_id,kind,node_id),
        FOREIGN KEY(scope_id,actor_id,thread_id) REFERENCES assistant_threads ON DELETE CASCADE,
        FOREIGN KEY(scope_id,actor_id,kind,node_id)
            REFERENCES assistant_collections ON DELETE CASCADE
    )""",
    """CREATE UNIQUE INDEX IF NOT EXISTS assistant_one_project
       ON assistant_memberships(scope_id,actor_id,thread_id) WHERE kind='project'""",
)


def install(conn):
    if conn.scalar(
        text("""SELECT EXISTS(SELECT 1 FROM pg_attribute WHERE
        attrelid=to_regclass('assistant_collections') AND attname='configuration'
        AND NOT attisdropped)
        AND to_regclass('assistant_memberships') IS NOT NULL""")
    ):
        return
    conn.execute(text("SELECT pg_advisory_xact_lock(hashtextextended('thread_library.v1',0))"))
    for ddl in _TABLES:
        conn.execute(text(ddl))


def read(conn, args):
    rows = conn.execute(
        text("""
        SELECT id, title, updated_at FROM assistant_threads
        WHERE scope_id=:scope AND actor_id=:actor ORDER BY updated_at DESC,id
    """),
        args,
    ).mappings()
    threads = {r["id"]: dict(r, project=None, tags=[]) for r in rows}
    if threads:
        for tid, profile, sid in conn.execute(
            text("""
                SELECT DISTINCT thread_id, metadata->'native'->>'profile', metadata->'native'->>'id'
                FROM assistant_turns WHERE scope_id=:scope AND actor_id=:actor
                AND metadata ? 'native'
            """),
            args,
        ):
            if profile and sid and tid in threads:
                threads[tid].setdefault("native", []).append([profile, sid])
    nodes = []
    if conn.scalar(text("SELECT to_regclass('assistant_memberships')")):
        nodes = [
            dict(r)
            for r in conn.execute(
                text("""
            SELECT kind,id,parent,name,to_jsonb(c)->'configuration' AS configuration
            FROM assistant_collections c
            WHERE scope_id=:scope AND actor_id=:actor ORDER BY lower(name),id
        """),
                args,
            ).mappings()
        ]
        memberships = conn.execute(
            text("""
            SELECT thread_id,kind,node_id FROM assistant_memberships
            WHERE scope_id=:scope AND actor_id=:actor
        """),
            args,
        )
        for thread_id, kind, node in memberships:
            if entry := threads.get(thread_id):
                if kind == "project":
                    entry["project"] = node
                else:
                    entry["tags"].append(node)
    return dict(threads=list(threads.values()), collections=nodes)


def classify(conn, args, edit):
    links = [("tag", t) for t in set(edit.tags)]
    if edit.project:
        links.append(("project", edit.project))
    if links:
        rows = conn.execute(
            text("""
            SELECT kind,id FROM assistant_collections WHERE scope_id=:scope AND actor_id=:actor
            AND id = ANY(CAST(:ids AS uuid[])) FOR KEY SHARE
        """),
            dict(args, ids=[key for _, key in links]),
        )
        if set(links) != {tuple(r) for r in rows}:
            raise ValueError("unknown_collection")
    conn.execute(
        text("""
        DELETE FROM assistant_memberships WHERE scope_id=:scope AND actor_id=:actor
        AND thread_id=:thread
    """),
        args,
    )
    if links:
        conn.execute(
            text("""
            INSERT INTO assistant_memberships (scope_id,actor_id,thread_id,kind,node_id)
            VALUES (:scope,:actor,:thread,:kind,:node)
        """),
            [dict(args, kind=kind, node=node) for kind, node in links],
        )


def apply(engine, args, edit):
    if edit is None or (edit.action != "remove" and not edit.name):
        raise ValueError("missing_name")
    if edit.configuration:
        if edit.kind != "project" or edit.action not in ("create", "rename"):
            raise ValueError("invalid_workspace")
        edit.configuration.validate_paths()
    with engine.begin() as conn:
        install(conn)
        values = dict(args, node=edit.node, parent=edit.parent, name=edit.name, kind=edit.kind)
        conn.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:key,0))"),
            {"key": f"thread_library:{args['scope']}:{args['actor']}"},
        )
        if edit.action == "classify":
            if not conn.execute(
                text("""
                UPDATE assistant_threads SET title=:name WHERE scope_id=:scope AND actor_id=:actor
                AND id=:thread
            """),
                values,
            ).rowcount:
                raise PermissionError()
            classify(conn, args, edit)
        elif edit.action == "create":
            if edit.parent and not conn.scalar(
                text("""
                SELECT id FROM assistant_collections WHERE scope_id=:scope AND actor_id=:actor
                AND kind=:kind AND id=:parent
            """),
                values,
            ):
                raise PermissionError()
            conn.execute(
                text("""
                INSERT INTO assistant_collections(scope_id,actor_id,kind,id,parent,name)
                VALUES (:scope,:actor,:kind,:node,:parent,:name)
            """),
                dict(values, node=(created := uuid4())),
            )
        else:
            owner = "scope_id=:scope AND actor_id=:actor AND kind=:kind"
            if edit.action == "remove":
                child_query = f"SELECT id FROM assistant_collections WHERE {owner} AND parent=:node"
                if conn.scalar(text(child_query), values):
                    raise ValueError("has_children")
                stmt = "DELETE FROM assistant_collections"
            else:
                stmt = "UPDATE assistant_collections SET name=:name"
            if not conn.execute(text(f"{stmt} WHERE {owner} AND id=:node"), values).rowcount:
                raise PermissionError()
        if edit.configuration:
            conn.execute(
                text("""UPDATE assistant_collections SET configuration=CAST(:config AS jsonb)
                WHERE kind='project' AND scope_id=:scope AND actor_id=:actor AND id=:node"""),
                dict(
                    values,
                    node=created if edit.action == "create" else edit.node,
                    config=edit.configuration.model_dump_json(),
                ),
            )
        return read(conn, args)
