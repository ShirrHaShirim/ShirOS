"""Academic research & work knowledge base with graph relations, cross-module links and Lean hooks.

Follows ShirOS principles:
  PDF != Paper != Note != Knowledge != Memory
Each entry holds canonical structured knowledge with immutable revisions, directed semantic
dependencies, cross-module references (Files, Memory, Art, Music, URL), Markdown/Obsidian
projection, and first-class Lean 4 formalization tracking.
"""

from __future__ import annotations

import json
import re
from datetime import date, datetime
from typing import Any, Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Connection, Engine, text

from shiros import kb_lectures
from shiros.adapters.database.records import lock_writes
from shiros.core.content_fields import decoded, url_has_credentials
from shiros.core.privacy import SECRET
from shiros.identity import DatabasePermissions
from shiros.lean_verifier import TEMPLATES as LEAN_TEMPLATES
from shiros.lean_verifier import discover_lean
from shiros.personal_writes import fingerprint, remember, replay
from shiros.python_runner import discover_python
from shiros.visibility import visible_memory

EntryKind = Literal[
    "concept",
    "definition",
    "axiom",
    "claim",
    "convention",
    "lemma",
    "proposition",
    "theorem",
    "corollary",
    "conjecture",
    "proof",
    "example",
    "counterexample",
    "remark",
    "problem",
    "method",
    "paper",
    "reading_note",
    "work_note",
    "design_doc",
    "decision",
    "idea",
]
ProjectCategory = Literal["academic", "work", "reference"]
ProjectStatus = Literal["active", "paused", "completed", "archived"]
EntryStatus = Literal["draft", "working", "review", "verified", "archived"]
EpistemicLevel = Literal["E0", "E1", "E2", "E3", "E4", "E5"]
RelationType = Literal[
    "depends_on",
    "proves",
    "generalizes",
    "specializes",
    "equivalent_to",
    "contradicts",
    "counterexample_of",
    "cites",
    "discusses",
    "supersedes",
    "related_to",
]
LinkTargetKind = Literal["file", "memory", "art", "music", "url"]

READ_ACTIONS = frozenset(
    {
        "overview",
        "projects",
        "project-detail",
        "project-monograph",
        "lectures",
        "lecture-detail",
        "lecture-preview",
        "lecture-graph",
        "entries",
        "catalog-page",
        "catalog-metadata",
        "entry-index",
        "entry-detail",
        "entry-revisions",
        "entry-revision-detail",
        "entry-closure",
        "graph",
        "export-markdown",
        "search-link-targets",
    }
)
WRITE_ACTIONS = frozenset(
    {
        "project-save",
        "lecture-save",
        "lecture-delete",
        "project-delete",
        "entry-save",
        "entry-delete",
        "entry-restore",
        "entry-revert",
        "relation-add",
        "relation-delete",
        "link-add",
        "link-delete",
        "export-to-file",
        "sync-lean-file",
        "promote-to-memory",
    }
)

ENTRY_KINDS: list[dict[str, str]] = [
    {"key": "definition", "label": "定义", "en": "Definition", "group": "formal"},
    {"key": "claim", "label": "声张", "en": "Claim", "group": "formal"},
    {"key": "convention", "label": "全局约定", "en": "Convention", "group": "formal"},
    {"key": "axiom", "label": "公理", "en": "Axiom", "group": "formal"},
    {"key": "theorem", "label": "定理", "en": "Theorem", "group": "formal"},
    {"key": "lemma", "label": "引理", "en": "Lemma", "group": "formal"},
    {"key": "proposition", "label": "命题", "en": "Proposition", "group": "formal"},
    {"key": "corollary", "label": "推论", "en": "Corollary", "group": "formal"},
    {"key": "conjecture", "label": "猜想", "en": "Conjecture", "group": "formal"},
    {"key": "proof", "label": "证明", "en": "Proof", "group": "formal"},
    {"key": "concept", "label": "概念", "en": "Concept", "group": "academic"},
    {"key": "example", "label": "例子", "en": "Example", "group": "academic"},
    {"key": "counterexample", "label": "反例", "en": "Counterexample", "group": "academic"},
    {"key": "remark", "label": "注记", "en": "Remark", "group": "academic"},
    {"key": "problem", "label": "问题", "en": "Problem", "group": "academic"},
    {"key": "method", "label": "方法", "en": "Method", "group": "academic"},
    {"key": "paper", "label": "文献 / 论文", "en": "Paper", "group": "literature"},
    {"key": "reading_note", "label": "精读笔记", "en": "Reading note", "group": "literature"},
    {"key": "work_note", "label": "工作笔记", "en": "Work note", "group": "work"},
    {"key": "design_doc", "label": "方案 / 规范", "en": "Design doc", "group": "work"},
    {"key": "decision", "label": "决策记录", "en": "Decision", "group": "work"},
    {"key": "idea", "label": "想法 / 假设", "en": "Idea", "group": "work"},
]

RELATION_TYPES: list[dict[str, str]] = [
    {"key": "depends_on", "label": "依赖于", "en": "Depends on"},
    {"key": "proves", "label": "证明", "en": "Proves"},
    {"key": "generalizes", "label": "推广", "en": "Generalizes"},
    {"key": "specializes", "label": "特化", "en": "Specializes"},
    {"key": "equivalent_to", "label": "等价于", "en": "Equivalent to"},
    {"key": "contradicts", "label": "矛盾于", "en": "Contradicts"},
    {"key": "counterexample_of", "label": "反例对应", "en": "Counterexample of"},
    {"key": "cites", "label": "引用", "en": "Cites"},
    {"key": "discusses", "label": "讨论", "en": "Discusses"},
    {"key": "supersedes", "label": "取代", "en": "Supersedes"},
    {"key": "related_to", "label": "相关", "en": "Related to"},
]

_SAFE_SLUG_RE = re.compile(r"[^a-zA-Z0-9\u4e00-\u9fff_-]+")
_NAT_CHUNK_RE = re.compile(r"(\d+)")
_CATALOG_FIELD = (
    "COALESCE('true'::jsonb IN (e.metadata->'card_catalog',e.metadata->'term_catalog',"
    "e.metadata->'result_catalog'),false) AS is_catalog"
)


# Ignore code/math literals when collecting links rendered as navigation by the workbench.
_GRAPH_TOKENS = re.compile(
    r"^ {0,3}(\x60{3,}|~{3,})[^\n]*\n.*?(?:^ {0,3}\1[\x60~ \t]*\r?$|\Z)"
    r"|^ {0,3}\\\[[ \t]*\r?$.*?^ {0,3}\\\][ \t]*\r?$"
    r"|\$\$.*?\$\$|\\\(.*?\\\)|\x60[^\x60\n]*\x60"
    r"|(?<!\\)\$(?!\s)(?:\\.|[^$\\\n])+(?<!\s)\$"
    r"|(?<!\\)\[\[(?P<target>[^\[\]\n|]{1,250})(?:\|(?:(?!\[\[|\]\])[^\n])*)?\]\]",
    re.MULTILINE | re.DOTALL,
)


def _graph_wiki_keys(markdown: str) -> set[str]:
    if "[[" not in markdown:
        return set()
    return {m["target"].strip().casefold() for m in _GRAPH_TOKENS.finditer(markdown) if m["target"]}


def _natural_code_key(code: str, title: str) -> tuple[int, list[tuple[int, int | str]], str]:
    """Natural sort key so 'Def 1.2' precedes 'Def 1.10' in monographs."""
    cleaned = (code or "").strip()
    if not cleaned:
        return (1, [], (title or "").lower())
    chunks: list[tuple[int, int | str]] = []
    for part in _NAT_CHUNK_RE.split(cleaned.lower()):
        if not part:
            continue
        if part.isdigit():
            chunks.append((0, int(part)))
        else:
            chunks.append((1, part))
    return (0, chunks, (title or "").lower())


def _serial(value: Any) -> Any:
    if isinstance(value, (UUID, date, datetime)):
        return str(value)
    if isinstance(value, dict):
        return {str(k): _serial(v) for k, v in value.items()}
    if isinstance(value, (tuple, list)):
        return [_serial(v) for v in value]
    return value


def _check_no_secrets(*texts: str) -> None:
    """Reject raw secrets/private keys while leaving LaTeX formulas and math numbers intact."""
    for value in texts:
        if not value:
            continue
        plain = decoded(value)
        if SECRET.search(plain) or url_has_credentials(plain):
            raise PermissionError("privacy.credential_content_denied")


def _clean_tags(raw: list[str]) -> list[str]:
    seen: list[str] = []
    for item in raw:
        val = " ".join(item.split()).strip()
        if val and len(val) <= 60 and val not in seen:
            seen.append(val)
        if len(seen) >= 30:
            break
    return seen


def _clean_metadata(meta: dict[str, Any]) -> dict[str, Any]:
    encoded = json.dumps(meta, ensure_ascii=False)
    if len(encoded.encode("utf-8")) > 32_768:
        raise ValueError("kb.metadata_too_large")
    _check_no_secrets(encoded)
    return meta


PROVED_KINDS = {"claim", "lemma", "theorem", "proposition", "corollary"}


def require_card_proof(kind: str, body: str, summary: str = "") -> None:
    if kind not in PROVED_KINDS:
        return
    # Examples inside fenced code are not a proof of the card.
    prose = re.sub(r"(?ms)^ {0,3}(\x60{3,}|~{3,})[^\n]*\n.*?^ {0,3}\1[ \t]*$", "", body)
    section = re.compile(r"(?ms)^ {0,3}:::proof(?:[ \t]+[^\n]*)?\r?\n(.*?)^ {0,3}:::[ \t]*\r?$")
    proofs = [m[1] for m in section.finditer(prose)]
    statement = section.sub("", prose)
    if not proofs:
        # Older entries use ordinary Markdown headings or prose proof markers.
        match = re.search(
            r"(?im)^(?:proof by |证明[：:] *|#{1,4} (?:证明|proof)[ \t]*\r?\n)", prose
        )
        if match:
            proofs = [prose[match.end() :]]
            statement = prose[: match.start()]
    placeholders = {"略", "证明略", "待补", "待证明", "todo", "sorry", "略证", "待填写"}
    if not any(p.strip(" \t\r\n。.…").casefold() not in placeholders | {""} for p in proofs):
        raise ValueError("kb.proof_required")
    # Local conventions and remarks cannot supply the missing mathematical statement.
    statement = re.sub(
        r"(?ms)^:::(?:explanation|convention|warning|remark|note)\b[^\n]*\n.*?^:::[ \t]*$",
        "",
        statement,
    )
    statement = re.sub(r"(?m)^:::[^\n]*$", "", statement)
    if not (summary.strip() or statement.strip(" \t\r\n。.…")):
        raise ValueError("kb.statement_required")


class KBRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    id: UUID | None = None
    request_id: UUID | None = None
    revision: int = Field(default=0, ge=0)
    # Project fields
    parent_id: UUID | None = None
    slug: str = Field(default="", max_length=120)
    name: str = Field(default="", max_length=160)
    category: ProjectCategory | None = None
    project_status: ProjectStatus | None = None
    description: str = Field(default="", max_length=20_000)
    lean_workspace: str = Field(default="", max_length=120)
    # Entry fields
    project_id: UUID | None = None
    kind: EntryKind | None = None
    code: str = Field(default="", max_length=80)
    title: str = Field(default="", max_length=250)
    english_name: str = Field(default="", max_length=250)
    summary: str = Field(default="", max_length=4000)
    body: str = Field(default="", max_length=500_000)
    status: EntryStatus | None = None
    epistemic_level: EpistemicLevel | None = None
    tags: list[str] | None = Field(default=None, max_length=40)
    metadata: dict[str, Any] | None = None
    lean_code: str | None = Field(default=None, max_length=512_000)
    lean_file_id: UUID | None = None
    change_note: str = Field(default="", max_length=500)
    # Relation fields
    source_entry_id: UUID | None = None
    target_entry_id: UUID | None = None
    relation_type: RelationType | None = None
    note: str = Field(default="", max_length=1000)
    # Link fields
    entry_id: UUID | None = None
    target_kind: LinkTargetKind | None = None
    target_id: UUID | None = None
    target_revision: int | None = Field(default=None, ge=1)
    target_locator: str = Field(default="", max_length=1000)
    label: str = Field(default="", max_length=250)
    role: str = Field(default="reference", max_length=80)
    # Export / sync fields
    folder_id: UUID | None = None
    filename: str = Field(default="", max_length=250)
    direction: Literal["push", "pull"] = "push"
    include_lean_file: bool = False
    # Filter / pagination
    query: str = Field(default="", max_length=400)
    mode: Literal["light", "medium", "deep"] | None = None
    axiom_system: str = Field(default="", max_length=250)
    tag: str = Field(default="", max_length=60)
    lean_status: Literal["none", "pending", "verified", "sorry", "failed", "timeout"] | None = None
    catalog_group: str = Field(default="", max_length=80)
    rank_matches: bool = False
    include_subprojects: bool = False
    network: bool = False
    include_deleted: bool = False
    sort: Literal["updated", "created", "code", "title"] = "updated"
    offset: int = Field(default=0, ge=0)
    limit: int = Field(default=40, ge=1, le=200)


class KnowledgeBaseService:
    def __init__(
        self, engine: Engine, actor: UUID, scope: UUID, client: str | None = None
    ) -> None:
        self.engine = engine
        self.actor = actor
        self.scope = scope
        self.client = client

    def _audit(self, c: Connection, entity_id: UUID, action: str, detail: Any = None) -> None:
        c.execute(
            text(
                "INSERT INTO kb_audit(scope_id,actor_id,entity_id,action,detail) "
                "VALUES (:s,:a,:e,:x,CAST(:d AS jsonb))"
            ),
            {
                "s": self.scope,
                "a": self.actor,
                "e": entity_id,
                "x": action,
                "d": json.dumps(_serial(detail or {}), ensure_ascii=False),
            },
        )

    def _project(
        self, c: Connection, ident: UUID, *, allow_deleted: bool = False
    ) -> dict[str, Any]:
        cond = "" if allow_deleted else " AND NOT deleted"
        row = (
            c.execute(
                text(f"SELECT * FROM kb_projects WHERE id=:id AND scope_id=:s{cond}"),
                {"id": ident, "s": self.scope},
            )
            .mappings()
            .first()
        )
        if row is None:
            raise ValueError("kb.project_not_found")
        return dict(row)

    def _entry(self, c: Connection, ident: UUID, *, allow_deleted: bool = False) -> dict[str, Any]:
        cond = "" if allow_deleted else " AND NOT deleted"
        row = (
            c.execute(
                text(f"SELECT * FROM kb_entries WHERE id=:id AND scope_id=:s{cond}"),
                {"id": ident, "s": self.scope},
            )
            .mappings()
            .first()
        )
        if row is None:
            raise ValueError("kb.entry_not_found")
        return dict(row)

    def _projects_list(self, c: Connection, r: KBRequest) -> list[dict[str, Any]]:
        conds = ["p.scope_id=:s", "NOT p.deleted"]
        params: dict[str, Any] = {"s": self.scope}
        if r.category is not None:
            conds.append("p.category=:cat")
            params["cat"] = r.category
        if r.project_status is not None:
            conds.append("p.status=:st")
            params["st"] = r.project_status
        where = " AND ".join(conds)
        rows = (
            c.execute(
                text(
                    "SELECT p.*,"
                    "(SELECT count(*) FROM kb_entries e WHERE e.scope_id=p.scope_id "
                    " AND e.project_id=p.id AND NOT e.deleted) AS entry_count,"
                    "(SELECT count(*) FROM kb_entries e WHERE e.scope_id=p.scope_id "
                    " AND e.project_id=p.id AND NOT e.deleted AND e.status='verified') "
                    " AS completed_count,"
                    "(SELECT count(*) FROM kb_entries e WHERE e.scope_id=p.scope_id "
                    " AND e.project_id=p.id AND NOT e.deleted AND e.lean_status='verified') "
                    " AS verified_count,"
                    "(SELECT count(*) FROM kb_entries e WHERE e.scope_id=p.scope_id "
                    " AND e.project_id=p.id AND NOT e.deleted AND e.lean_status='sorry') "
                    " AS sorry_count,"
                    "(SELECT count(*) FROM kb_links l WHERE l.scope_id=p.scope_id "
                    " AND l.project_id=p.id) AS link_count "
                    f"FROM kb_projects p WHERE {where} "
                    "ORDER BY p.status='archived', p.updated_at DESC, p.name"
                ),
                params,
            )
            .mappings()
            .all()
        )
        items = [dict(row) for row in rows]
        by_parent: dict[UUID | None, list[dict[str, Any]]] = {}
        for item in items:
            by_parent.setdefault(item["parent_id"], []).append(item)

        memo: dict[UUID, tuple[int, int, int, int]] = {}

        def _rollup(proj: dict[str, Any], visiting: set[UUID]) -> tuple[int, int, int, int]:
            pid = proj["id"]
            if pid in memo:
                return memo[pid]
            if pid in visiting:
                return (0, 0, 0, 0)
            visiting.add(pid)
            ent = int(proj["entry_count"] or 0)
            comp = int(proj["completed_count"] or 0)
            ver = int(proj["verified_count"] or 0)
            sor = int(proj["sorry_count"] or 0)
            for child in by_parent.get(pid, []):
                ce, cc, cv, cs = _rollup(child, visiting)
                ent += ce
                comp += cc
                ver += cv
                sor += cs
            visiting.remove(pid)
            memo[pid] = (ent, comp, ver, sor)
            return memo[pid]

        for item in items:
            se, sc, sv, ss = _rollup(item, set())
            item["child_count"] = len(by_parent.get(item["id"], []))
            item["subtree_entry_count"] = se
            item["subtree_completed_count"] = sc
            item["subtree_verified_count"] = sv
            item["subtree_sorry_count"] = ss
        return items

    def _descendant_project_ids(self, c: Connection, root_id: UUID) -> list[UUID]:
        rows = (
            c.execute(
                text("SELECT id,parent_id FROM kb_projects WHERE scope_id=:s AND NOT deleted"),
                {"s": self.scope},
            )
            .mappings()
            .all()
        )
        children: dict[UUID | None, list[UUID]] = {}
        for row in rows:
            children.setdefault(row["parent_id"], []).append(row["id"])
        ordered: list[UUID] = []
        seen: set[UUID] = set()
        stack: list[UUID] = [root_id]
        while stack:
            cur = stack.pop()
            if cur in seen:
                continue
            seen.add(cur)
            ordered.append(cur)
            stack.extend(children.get(cur, []))
        return ordered

    def _entries_list(
        self, c: Connection, r: KBRequest, *, include: list[UUID] | None = None,
        exclude: list[UUID] | None = None, view: str = "entries",
    ) -> dict[str, Any]:
        conds = ["e.scope_id=:s"]
        if not r.include_deleted:
            conds.append("NOT e.deleted")
            if r.mode and (r.query.strip() or include is not None):
                conds.append(
                    "(e.project_id IS NULL OR EXISTS (SELECT 1 FROM kb_projects project "
                    "WHERE project.scope_id=e.scope_id AND project.id=e.project_id "
                    "AND NOT project.deleted))"
                )
        params: dict[str, Any] = {"s": self.scope, "offset": r.offset, "limit": r.limit}
        if view == "catalog-page":
            if not r.query.strip() and r.catalog_group != "kind:convention":
                conds.append("e.kind <> 'convention'")
            if r.catalog_group == "catalog":
                conds.append(_CATALOG_FIELD.removesuffix(" AS is_catalog"))
            elif r.catalog_group.startswith("kind:"):
                conds.append("e.kind=:catalog_kind")
                params["catalog_kind"] = r.catalog_group[5:]
            elif r.catalog_group:
                groups = {r.catalog_group}
                if r.catalog_group == "formal":
                    groups.add("academic")
                params["kinds"] = [
                    item["key"] for item in ENTRY_KINDS if item["group"] in groups
                ]
                conds.append("e.kind = ANY(CAST(:kinds AS text[]))")
        if include is not None:
            conds.append("e.id = ANY(CAST(:include AS uuid[]))")
            params["include"] = include
        if exclude:
            conds.append("e.id <> ALL(CAST(:exclude AS uuid[]))")
            params["exclude"] = exclude
        if r.project_id is not None:
            if r.include_subprojects:
                pids = self._descendant_project_ids(c, r.project_id)
                conds.append("e.project_id = ANY(CAST(:pids AS uuid[]))")
                params["pids"] = pids
            else:
                conds.append("e.project_id=:pid")
                params["pid"] = r.project_id
        if r.kind is not None:
            conds.append("e.kind=:k")
            params["k"] = r.kind
        if r.status is not None:
            conds.append("e.status=:st")
            params["st"] = r.status
        if r.lean_status is not None:
            conds.append("e.lean_status=:ls")
            params["ls"] = r.lean_status
        if r.axiom_system.strip():
            conds.append("e.metadata->>'axiom_system'=:theory")
            params["theory"] = r.axiom_system.strip()
        if r.tag.strip():
            conds.append("e.tags @> CAST(:tag_json AS jsonb)")
            params["tag_json"] = json.dumps([r.tag.strip()])
        if r.query.strip():
            conds.append(
                "(e.title ILIKE :q OR e.english_name ILIKE :q OR e.code ILIKE :q "
                "OR e.summary ILIKE :q OR e.body ILIKE :q OR e.tags::text ILIKE :q)"
            )
            params["q"] = f"%{r.query.strip()}%"
        where = " AND ".join(conds)
        order_map = {
            "updated": "e.updated_at DESC, e.id",
            "created": "e.created_at DESC, e.id",
            "code": "e.code='', e.code, e.title, e.id",
            "title": "lower(e.title), e.id",
        }
        total = int(
            c.scalar(text(f"SELECT count(*) FROM kb_entries e WHERE {where}"), params) or 0
        )
        if view != "entries":
            compact_sql = (
                "SELECT e.id,e.code,e.title,e.english_name,e.kind,e.lean_status,"
                "p.name AS project_name,(e.lean_code <> '') AS has_lean_code,"
                f"{_CATALOG_FIELD} FROM kb_entries e "
                "LEFT JOIN kb_projects p ON p.id=e.project_id AND p.scope_id=e.scope_id "
                f"WHERE {where} ORDER BY {order_map[r.sort]}"
            )
            natural = r.sort == "code" and total <= 2000
            rank = view == "catalog-page" and r.rank_matches and bool(r.query.strip())
            page_in_sql = view == "catalog-page" and not (natural or rank)
            if page_in_sql:
                compact_sql += " LIMIT :limit OFFSET :offset"
            items = [dict(row) for row in c.execute(text(compact_sql), params).mappings()]
            if natural:
                items.sort(key=lambda row: _natural_code_key(row["code"], row["title"]))
            if rank:
                term = r.query.strip().lower()

                def match_rank(row: dict[str, Any]) -> int:
                    names = [(row[key] or "").lower() for key in ("code", "title", "english_name")]
                    if term in names:
                        return 0
                    if any(name.startswith(term) for name in names):
                        return 1
                    return 2 if any(term in name for name in names) else 3

                items.sort(key=match_rank)
            if view == "catalog-page" and not page_in_sql:
                items = items[r.offset : r.offset + r.limit]
            return {"items": items, "total": total}

        select_sql = (
            "SELECT e.id,e.project_id,p.name AS project_name,e.kind,e.code,e.title,"
            "e.english_name,e.summary,e.status,e.epistemic_level,e.tags,e.lean_status,"
            "e.metadata->>'axiom_system' AS axiom_system,"
            f"{_CATALOG_FIELD},"
            "e.lean_file_id,e.last_lean_run_id,e.revision,e.deleted,e.created_at,"
            "e.updated_at,(e.lean_code <> '') AS has_lean_code,"
            "(SELECT count(*) FROM kb_relations rel WHERE rel.scope_id=e.scope_id "
            " AND (rel.source_entry_id=e.id OR rel.target_entry_id=e.id)) "
            " AS relation_count,"
            "(SELECT count(*) FROM kb_links lk WHERE lk.scope_id=e.scope_id "
            " AND lk.entry_id=e.id) AS link_count "
            "FROM kb_entries e "
            "LEFT JOIN kb_projects p ON p.id=e.project_id AND p.scope_id=e.scope_id "
            f"WHERE {where} "
        )
        if r.sort == "code" and total <= 2000:
            all_rows = [
                dict(row)
                for row in c.execute(text(select_sql), params).mappings().all()
            ]
            all_rows.sort(key=lambda row: _natural_code_key(str(row["code"]), str(row["title"])))
            items = all_rows[r.offset : r.offset + r.limit]
        else:
            rows = (
                c.execute(
                    text(f"{select_sql}ORDER BY {order_map[r.sort]} LIMIT :limit OFFSET :offset"),
                    params,
                )
                .mappings()
                .all()
            )
            items = [dict(row) for row in rows]
        return {
            "items": items,
            "total": total,
            "offset": r.offset,
            "limit": r.limit,
        }

    def _resolve_links(
        self, c: Connection, *, entry_id: UUID | None = None, project_id: UUID | None = None
    ) -> list[dict[str, Any]]:
        if entry_id is not None:
            rows = (
                c.execute(
                    text(
                        "SELECT * FROM kb_links WHERE scope_id=:s AND entry_id=:id "
                        "ORDER BY created_at DESC"
                    ),
                    {"s": self.scope, "id": entry_id},
                )
                .mappings()
                .all()
            )
        else:
            rows = (
                c.execute(
                    text(
                        "SELECT * FROM kb_links WHERE scope_id=:s AND project_id=:id "
                        "ORDER BY created_at DESC"
                    ),
                    {"s": self.scope, "id": project_id},
                )
                .mappings()
                .all()
            )
        resolved: list[dict[str, Any]] = []
        for row in rows:
            item = dict(row)
            kind = item["target_kind"]
            tid = item["target_id"]
            if kind == "file" and tid is not None:
                f = (
                    c.execute(
                        text(
                            "SELECT filename,size,revision,media_type FROM library_files "
                            "WHERE id=:id AND scope_id=:s"
                        ),
                        {"id": tid, "s": self.scope},
                    )
                    .mappings()
                    .first()
                )
                item["resolved"] = dict(f) if f else None
            elif kind == "memory" and tid is not None:
                m = (
                    c.execute(
                        text(
                            "SELECT m.memory_id,s.title,m.revision FROM memories m "
                            "LEFT JOIN review_sources s ON s.id=m.source_id "
                            "WHERE m.scope_id=:s AND m.memory_id=:id AND NOT EXISTS("
                            "SELECT 1 FROM memories n WHERE n.supersedes_id=m.id OFFSET 0) "
                            f"AND {visible_memory()}"
                        ),
                        {"id": tid, "s": self.scope},
                    )
                    .mappings()
                    .first()
                )
                item["resolved"] = dict(m) if m else None
            elif kind == "art" and tid is not None:
                a = (
                    c.execute(
                        text(
                            "SELECT id,domain,title FROM art_works WHERE id=:id AND scope_id=:s"
                        ),
                        {"id": tid, "s": self.scope},
                    )
                    .mappings()
                    .first()
                )
                item["resolved"] = dict(a) if a else None
            elif kind == "music" and tid is not None:
                mu = (
                    c.execute(
                        text(
                            "SELECT id,kind,title FROM music_objects WHERE id=:id AND scope_id=:s"
                        ),
                        {"id": tid, "s": self.scope},
                    )
                    .mappings()
                    .first()
                )
                item["resolved"] = dict(mu) if mu else None
            else:
                item["resolved"] = None
            resolved.append(item)
        return resolved

    def _entry_detail(self, c: Connection, entry_id: UUID) -> dict[str, Any]:
        entry = self._entry(c, entry_id)
        project = self._project(c, entry["project_id"]) if entry["project_id"] else None
        outgoing = [
            dict(r)
            for r in c.execute(
                text(
                    "SELECT r.id,r.relation_type,r.note,r.target_entry_id AS other_id,"
                    "e.code AS other_code,e.title AS other_title,"
                    "e.english_name AS other_english_name,"
                    "e.kind AS other_kind,e.lean_status AS other_lean_status "
                    "FROM kb_relations r JOIN kb_entries e "
                    "ON e.id=r.target_entry_id AND e.scope_id=r.scope_id "
                    "WHERE r.scope_id=:s AND r.source_entry_id=:id AND NOT e.deleted "
                    "ORDER BY r.created_at DESC"
                ),
                {"s": self.scope, "id": entry_id},
            ).mappings()
        ]
        incoming = [
            dict(r)
            for r in c.execute(
                text(
                    "SELECT r.id,r.relation_type,r.note,r.source_entry_id AS other_id,"
                    "e.code AS other_code,e.title AS other_title,"
                    "e.english_name AS other_english_name,"
                    "e.kind AS other_kind,e.lean_status AS other_lean_status "
                    "FROM kb_relations r JOIN kb_entries e "
                    "ON e.id=r.source_entry_id AND e.scope_id=r.scope_id "
                    "WHERE r.scope_id=:s AND r.target_entry_id=:id AND NOT e.deleted "
                    "ORDER BY r.created_at DESC"
                ),
                {"s": self.scope, "id": entry_id},
            ).mappings()
        ]
        links = self._resolve_links(c, entry_id=entry_id)
        lean_runs = [
            dict(r)
            for r in c.execute(
                text(
                    "SELECT id,status,toolchain,workspace,duration_ms,has_sorry,has_custom_axioms,"
                    "theorem_names,axioms,diagnostics,created_at FROM lean_verifications "
                    "WHERE scope_id=:s AND kb_entry_id=:id ORDER BY created_at DESC LIMIT 10"
                ),
                {"s": self.scope, "id": entry_id},
            ).mappings()
        ]
        lean_file = None
        if entry["lean_file_id"] is not None:
            lf = (
                c.execute(
                    text(
                        "SELECT id,filename,revision,size,updated_at FROM library_files "
                        "WHERE id=:id AND scope_id=:s"
                    ),
                    {"id": entry["lean_file_id"], "s": self.scope},
                )
                .mappings()
                .first()
            )
            if lf:
                lean_file = dict(lf)
        backlinks = self._detect_backlinks(c, entry)
        closure = self._entry_closure(c, entry_id)
        return {
            "entry": entry,
            "project": project,
            "outgoing_relations": outgoing,
            "incoming_relations": incoming,
            "backlinks": backlinks,
            "lectures": [dict(row) for row in c.execute(text("""
                SELECT id,title,array_positions(entry_ids, CAST(:id AS uuid)) AS positions
                FROM kb_lectures WHERE scope_id=:s AND NOT deleted
                AND entry_ids @> ARRAY[CAST(:id AS uuid)] ORDER BY updated_at DESC,id
            """), {"s": self.scope, "id": entry_id}).mappings()],
            "closure": closure,
            "links": links,
            "lean_runs": lean_runs,
            "lean_file": lean_file,
            "locator": f"shiros://kb/{entry['id']}/v/{entry['revision']}",
        }

    def _detect_backlinks(self, c: Connection, entry: dict[str, Any]) -> list[dict[str, Any]]:
        """Find other entries that mention [[code]] or [[title]] in body/summary."""
        needles: list[str] = []
        code = str(entry.get("code") or "").strip()
        title = str(entry.get("title") or "").strip()
        if code and len(code) >= 2:
            needles.extend([f"[[{code}]]", f"[[{code}|"])
        if title and len(title) >= 2:
            needles.extend([f"[[{title}]]", f"[[{title}|"])
        if not needles:
            return []
        conds: list[str] = []
        params: dict[str, Any] = {"s": self.scope, "eid": entry["id"]}
        for idx, needle in enumerate(needles):
            key = f"n{idx}"
            conds.append(
                f"(strpos(lower(body),lower(:{key}))>0 OR strpos(lower(summary),lower(:{key}))>0)"
            )
            params[key] = needle
        rows = (
            c.execute(
                text(
                    "SELECT id,code,title,english_name,kind,lean_status,summary "
                    "FROM kb_entries WHERE scope_id=:s AND id<>:eid AND NOT deleted "
                    f"AND ({' OR '.join(conds)}) ORDER BY updated_at DESC LIMIT 30"
                ),
                params,
            )
            .mappings()
            .all()
        )
        return [dict(row) for row in rows]

    def _graph_wiki_edges(
        self, c: Connection, nodes: list[dict[str, Any]], project_filtered: bool
    ) -> list[dict[str, Any]]:
        # Resolve against the full scope: narrowing the graph cannot retarget a link.
        aliases = (
            c.execute(
                text(
                    "SELECT id,code,title,english_name FROM kb_entries "
                    "WHERE scope_id=:s AND NOT deleted"
                ),
                {"s": self.scope},
            ).mappings()
            if project_filtered
            else nodes
        )
        targets: dict[str, tuple[int, UUID | None]] = {}
        for row in aliases:
            for rank, field in enumerate(("code", "title", "english_name")):
                key = (row[field] or "").strip().casefold()
                if not key:
                    continue
                previous = targets.get(key)
                if previous is None or rank < previous[0]:
                    targets[key] = rank, row["id"]
                elif rank == previous[0] and row["id"] != previous[1]:
                    targets[key] = rank, None  # Ambiguous names do not create factual edges.

        visible = {n["id"] for n in nodes}
        edges = []
        for node in nodes:
            keys = _graph_wiki_keys(node.pop("body")) | _graph_wiki_keys(node.pop("summary"))
            ids = {targets[key][1] for key in keys if key in targets}
            for target in sorted((ids & visible) - {node["id"]}):
                edges.append({
                    "id": f"wiki:{node['id']}:{target}",
                    "source_entry_id": node["id"],
                    "target_entry_id": target,
                    "relation_type": "wikilink",
                    "note": "",
                })
        return edges

    def _entry_closure(self, c: Connection, entry_id: UUID) -> dict[str, Any]:
        """Compute transitive dependency cone (upstream & downstream) and Lean readiness."""
        rel_rows = (
            c.execute(
                text(
                    "SELECT source_entry_id,target_entry_id,relation_type "
                    "FROM kb_relations WHERE scope_id=:s "
                    "AND relation_type IN ('depends_on','proves','specializes')"
                ),
                {"s": self.scope},
            )
            .mappings()
            .all()
        )
        out_map: dict[UUID, list[UUID]] = {}
        in_map: dict[UUID, list[UUID]] = {}
        for row in rel_rows:
            src, dst = row["source_entry_id"], row["target_entry_id"]
            if row["relation_type"] == "depends_on":
                out_map.setdefault(src, []).append(dst)
                in_map.setdefault(dst, []).append(src)

        upstream_depth: dict[UUID, int] = {}
        frontier: list[tuple[UUID, int]] = [(entry_id, 0)]
        while frontier:
            cur, depth = frontier.pop(0)
            if depth >= 8:
                continue
            for nxt in out_map.get(cur, []):
                if nxt == entry_id or nxt in upstream_depth:
                    continue
                upstream_depth[nxt] = depth + 1
                frontier.append((nxt, depth + 1))

        downstream_ids: list[UUID] = []
        seen_down: set[UUID] = {entry_id}
        down_q: list[tuple[UUID, int]] = [(entry_id, 0)]
        while down_q:
            cur, depth = down_q.pop(0)
            if depth >= 4:
                continue
            for nxt in in_map.get(cur, []):
                if nxt in seen_down:
                    continue
                seen_down.add(nxt)
                downstream_ids.append(nxt)
                down_q.append((nxt, depth + 1))

        all_ids = list(upstream_depth.keys()) + [
            d for d in downstream_ids if d not in upstream_depth
        ]
        meta_by_id: dict[UUID, dict[str, Any]] = {}
        if all_ids:
            rows = (
                c.execute(
                    text(
                        "SELECT id,code,title,english_name,kind,status,lean_status "
                        "FROM kb_entries WHERE scope_id=:s AND NOT deleted "
                        "AND id = ANY(CAST(:ids AS uuid[]))"
                    ),
                    {"s": self.scope, "ids": all_ids},
                )
                .mappings()
                .all()
            )
            meta_by_id = {row["id"]: dict(row) for row in rows}

        upstream = [
            {**meta_by_id[uid], "depth": depth}
            for uid, depth in sorted(upstream_depth.items(), key=lambda kv: kv[1])
            if uid in meta_by_id
        ]
        downstream = [meta_by_id[did] for did in downstream_ids if did in meta_by_id]
        counts = {"verified": 0, "sorry": 0, "failed": 0, "pending": 0, "none": 0}
        for item in upstream:
            st = str(item.get("lean_status") or "none")
            counts[st if st in counts else "failed"] += 1
        total_up = len(upstream)
        return {
            "upstream": upstream,
            "downstream": downstream,
            "readiness": {
                "total_upstream": total_up,
                "verified": counts["verified"],
                "sorry": counts["sorry"],
                "failed": counts["failed"],
                "pending": counts["pending"],
                "unformalized": counts["none"],
                "fully_verified": total_up > 0 and counts["verified"] == total_up,
            },
        }

    def _render_entry_markdown(self, detail: dict[str, Any]) -> str:
        e = detail["entry"]
        proj = detail["project"]
        tags = e.get("tags") or []
        lines = [
            "---",
            f'id: "{e["id"]}"',
            f'locator: "{detail["locator"]}"',
            f'kind: "{e["kind"]}"',
        ]
        if e.get("code"):
            lines.append(f'code: "{e["code"]}"')
        theory = (e.get("metadata") or {}).get("axiom_system")
        if theory:
            lines.append(f"axiom_system: {json.dumps(theory, ensure_ascii=False)}")
        lines.append(f'title: "{str(e["title"]).replace(chr(34), chr(39))}"')
        if e.get("english_name"):
            lines.append(f'english_name: "{str(e["english_name"]).replace(chr(34), chr(39))}"')
        if proj:
            lines.append(f'project: "{str(proj["name"]).replace(chr(34), chr(39))}"')
        lines.extend(
            [
                f'status: "{e["status"]}"',
                f'epistemic_level: "{e["epistemic_level"]}"',
                f'lean_status: "{e["lean_status"]}"',
                f"revision: {e['revision']}",
                f"tags: {json.dumps(tags, ensure_ascii=False)}",
                f'updated_at: "{e["updated_at"]}"',
                "---",
                "",
            ]
        )
        heading = f"{e['code']} · {e['title']}" if e.get("code") else str(e["title"])
        if e.get("english_name"):
            heading += f" ({e['english_name']})"
        lines.append(f"# {heading}")
        lines.append("")
        if e.get("summary"):
            lines.append(f"> {e['summary']}")
            lines.append("")
        if e.get("body"):
            lines.append(str(e["body"]).rstrip())
            lines.append("")
        if e.get("lean_code"):
            lines.extend(
                [
                    "## Lean 4 Formalization",
                    "",
                    f"- Verification status: `{e['lean_status']}`",
                    "",
                    "```lean",
                    str(e["lean_code"]).rstrip(),
                    "```",
                    "",
                ]
            )
        if detail["outgoing_relations"] or detail["incoming_relations"]:
            lines.append("## Relations")
            lines.append("")
            for rel in detail["outgoing_relations"]:
                other = f"{rel['other_code']} {rel['other_title']}".strip()
                note = f" — {rel['note']}" if rel.get("note") else ""
                lines.append(f"- `{rel['relation_type']}` → [[{other}]]{note}")
            for rel in detail["incoming_relations"]:
                other = f"{rel['other_code']} {rel['other_title']}".strip()
                note = f" — {rel['note']}" if rel.get("note") else ""
                lines.append(f"- ← `{rel['relation_type']}` [[{other}]]{note}")
            lines.append("")
        if detail["links"]:
            lines.append("## Linked Sources & Artifacts")
            lines.append("")
            for lk in detail["links"]:
                label = lk.get("label") or lk.get("target_locator") or str(lk.get("target_id"))
                lines.append(
                    f"- [{lk['target_kind']}/{lk['role']}] {label} (`{lk['target_locator']}`)"
                )
            lines.append("")
        return "\n".join(lines).rstrip() + "\n"

    def _search_link_targets(self, c: Connection, r: KBRequest) -> dict[str, Any]:
        kind = r.target_kind or "file"
        if kind == "url":
            return {"target_kind": kind, "items": []}

        # Each branch projects just the public locator metadata. Even when a
        # memory's text matches the query its full body does not enter the ranker.
        if kind == "file":
            projection = (
                "SELECT id,filename AS title,revision,updated_at AS stamp,"
                "'shiros://file/' || id || '/v/' || revision AS locator,"
                "'v' || revision || ' · ' || size || ' B' AS meta "
                "FROM library_files WHERE scope_id=:s AND filename ILIKE :q"
            )
        elif kind == "memory":
            projection = (
                "SELECT m.memory_id AS id,coalesce(s.title,left(m.text,60)) AS title,"
                "m.revision,m.created_at AS stamp,'shiros://memory/' || m.memory_id AS locator,"
                "'rev ' || m.revision AS meta FROM memories m "
                "JOIN sources s ON s.id=m.source_id AND s.scope_id=m.scope_id "
                "WHERE m.scope_id=:s AND m.persistence_allowed AND s.persistence_allowed "
                "AND m.confidentiality='standard' AND s.confidentiality='standard' "
                "AND NOT EXISTS (SELECT 1 FROM memories n WHERE n.supersedes_id=m.id OFFSET 0) "
                f"AND {visible_memory()} AND (s.title ILIKE :q OR m.text ILIKE :q)"
            )
        elif kind == "art":
            projection = (
                "SELECT id,title,updated_at AS stamp,'shiros://art/' || domain || '/' || id "
                "AS locator,domain AS meta FROM art_works "
                "WHERE scope_id=:s AND NOT archived AND title ILIKE :q"
            )
        else:
            projection = (
                "SELECT id,title,updated_at AS stamp,'shiros://music/' || id AS locator,"
                "kind AS meta FROM music_objects "
                "WHERE scope_id=:s AND NOT archived AND title ILIKE :q"
            )

        def fetch(
            term: str, offset: int, limit: int, include: list[UUID] | None, exclude: list[UUID],
        ) -> tuple[list[dict[str, Any]], int]:
            table = f" FROM ({projection}) targets WHERE true"
            if include is not None:
                table += " AND id = ANY(CAST(:include AS uuid[]))"
            if exclude:
                table += " AND id <> ALL(CAST(:exclude AS uuid[]))"
            params = {"s": self.scope, "q": "%" + term + "%", "limit": limit, "offset": offset,
                      "include": include, "exclude": exclude}
            total = 0
            if r.mode and term == r.query.strip() and term:
                total = int(c.scalar(text("SELECT count(*)" + table), params) or 0)
            rows = c.execute(
                text("SELECT *" + table + " ORDER BY stamp DESC,id LIMIT :limit OFFSET :offset"),
                params,
            ).mappings()
            items = [{k: v for k, v in row.items() if k != "stamp"} for row in rows]
            return items, total

        limit = min(r.limit, 30)
        if r.mode and r.query.strip():
            from shiros.catalog_search import catalog_page

            page = catalog_page(
                r.query, r.mode, r.offset, limit, fetch, lambda row: (row["title"], row["meta"]),
                lambda: DatabasePermissions(c).require(self.actor, self.scope, "read"),
            )
            return {"target_kind": kind, **page}
        items, _ = fetch(r.query.strip(), r.offset, limit, None, [])
        return {"target_kind": kind, "items": items}

    def run(self, action: str, r: KBRequest) -> dict[str, Any]:
        if action not in READ_ACTIONS | WRITE_ACTIONS:
            raise ValueError("kb.invalid_action")
        with self.engine.begin() as c:
            perms = DatabasePermissions(c)
            perms.require(self.actor, self.scope, "read")

            if action in {"overview", "catalog-metadata"}:
                projects = self._projects_list(c, KBRequest())
                tag_rows = (
                    c.execute(
                        text(
                            "SELECT tag, count(*) AS cnt FROM ("
                            "SELECT jsonb_array_elements_text(tags) AS tag FROM kb_entries "
                            "WHERE scope_id=:s AND NOT deleted"
                            ") t GROUP BY tag ORDER BY cnt DESC, tag LIMIT 60"
                        ),
                        {"s": self.scope},
                    )
                    .mappings()
                    .all()
                )

            if action == "catalog-metadata":
                systems = c.scalars(text(
                    "SELECT DISTINCT metadata->>'axiom_system' FROM kb_entries "
                    "WHERE scope_id=:s AND NOT deleted AND metadata->>'axiom_system' <> '' "
                    "ORDER BY 1"
                ), {"s": self.scope}).all()
                shortcuts = c.execute(text(
                    "SELECT id,title,kind FROM kb_entries WHERE scope_id=:s AND NOT deleted "
                    "AND (kind='convention' OR id=:resume_id) ORDER BY code,title,id"
                ), {"s": self.scope, "resume_id": r.id}).mappings().all()
                total = c.scalar(text(
                    "SELECT count(*) FROM kb_entries WHERE scope_id=:s AND NOT deleted"
                ), {"s": self.scope})
                return dict(_serial({
                    "projects": projects,
                    "tags": [{"name": row["tag"], "count": row["cnt"]} for row in tag_rows],
                    "axiom_systems": list(systems),
                    "shortcuts": [dict(row) for row in shortcuts],
                    "total_entries": total,
                    "can_write": perms.has(self.actor, self.scope, "kb_write"),
                }))

            if action == "overview":
                entries_page = self._entries_list(c, r)
                kind_rows = (
                    c.execute(
                        text(
                            "SELECT kind, count(*) AS cnt FROM kb_entries "
                            "WHERE scope_id=:s AND NOT deleted GROUP BY kind"
                        ),
                        {"s": self.scope},
                    )
                    .mappings()
                    .all()
                )
                lean_rows = (
                    c.execute(
                        text(
                            "SELECT lean_status, count(*) AS cnt FROM kb_entries "
                            "WHERE scope_id=:s AND NOT deleted GROUP BY lean_status"
                        ),
                        {"s": self.scope},
                    )
                    .mappings()
                    .all()
                )
                lean_info = discover_lean()
                py_info = discover_python()
                total_relations = int(
                    c.scalar(
                        text(
                            "SELECT count(*) FROM kb_relations rel "
                            "JOIN kb_entries s ON s.id=rel.source_entry_id "
                            "AND s.scope_id=rel.scope_id "
                            "JOIN kb_entries t ON t.id=rel.target_entry_id "
                            "AND t.scope_id=rel.scope_id "
                            "WHERE rel.scope_id=:s AND NOT s.deleted AND NOT t.deleted"
                        ),
                        {"s": self.scope},
                    )
                    or 0
                )
                return dict(
                    _serial(
                        {
                            "projects": projects,
                            "entries": entries_page["items"],
                            "total_entries": entries_page["total"],
                            "total_relations": total_relations,
                            "offset": r.offset,
                            "limit": r.limit,
                            "by_kind": {row["kind"]: int(row["cnt"]) for row in kind_rows},
                            "by_lean_status": {
                                row["lean_status"]: int(row["cnt"]) for row in lean_rows
                            },
                            "tags": [
                                {"name": str(row["tag"]), "count": int(row["cnt"])}
                                for row in tag_rows
                            ],
                            "kinds": ENTRY_KINDS,
                            "relation_types": RELATION_TYPES,
                            "can_write": perms.has(self.actor, self.scope, "kb_write"),
                            "can_verify": perms.has(self.actor, self.scope, "lean_verify"),
                            "lean": {
                                "available": lean_info["available"],
                                "toolchain": lean_info["toolchain"],
                                "workspaces": lean_info["workspaces"],
                                "toolchains": lean_info.get("toolchains", []),
                                "workspace_details": {
                                    name: {
                                        key: value
                                        for key, value in runtime.items()
                                        if key not in {"lean_path", "lake_path"}
                                    }
                                    for name, runtime in lean_info.get("runtimes", {}).items()
                                },
                                "templates": LEAN_TEMPLATES,
                            },
                            "python": {
                                "available": py_info["available"],
                                "default_env": py_info["default_env"],
                                "environments": py_info["environments"],
                            },
                        }
                    )
                )

            if action == "projects":
                return dict(_serial({"items": self._projects_list(c, r)}))

            if action == "project-detail":
                if r.id is None:
                    raise ValueError("kb.project_not_found")
                proj = self._project(c, r.id)
                entries_page = self._entries_list(
                    c, KBRequest(project_id=r.id, offset=r.offset, limit=r.limit, sort=r.sort)
                )
                links = self._resolve_links(c, project_id=r.id)
                return dict(
                    _serial(
                        {
                            "project": proj,
                            "entries": entries_page["items"],
                            "total_entries": entries_page["total"],
                            "links": links,
                        }
                    )
                )

            if action in {"catalog-page", "entry-index"}:
                return dict(_serial(self._entries_list(c, r, view=action)))

            if action == "entries":
                if r.mode and r.query.strip() and "sort" not in r.model_fields_set:
                    from shiros.catalog_search import catalog_page

                    def fetch_entries(
                        term: str, offset: int, limit: int, include: list[UUID] | None,
                        exclude: list[UUID],
                    ) -> tuple[list[dict[str, Any]], int]:
                        page = self._entries_list(
                            c,
                            r.model_copy(update={"query": term, "limit": limit, "offset": offset}),
                            include=include, exclude=exclude,
                        )
                        return page["items"], page["total"]

                    page = catalog_page(
                        r.query, r.mode, r.offset, r.limit, fetch_entries,
                        lambda e: (
                            e["title"], " ".join((e["code"], e["english_name"], e["summary"]))
                        ),
                        lambda: perms.require(self.actor, self.scope, "read"),
                    )
                    return dict(_serial(page))
                return dict(_serial(self._entries_list(c, r)))

            if action == "entry-detail":
                if r.id is None:
                    raise ValueError("kb.entry_not_found")
                return dict(_serial(self._entry_detail(c, r.id)))

            if action == "entry-revisions":
                if r.id is None:
                    raise ValueError("kb.entry_not_found")
                self._entry(c, r.id, allow_deleted=True)
                rows = (
                    c.execute(
                        text(
                            "SELECT entry_id,revision,kind,code,title,english_name,summary,"
                            "status,epistemic_level,tags,change_note,created_at "
                            "FROM kb_entry_revisions WHERE entry_id=:id AND scope_id=:s "
                            "ORDER BY revision DESC LIMIT :lim OFFSET :off"
                        ),
                        {"id": r.id, "s": self.scope, "lim": r.limit, "off": r.offset},
                    )
                    .mappings()
                    .all()
                )
                total = int(
                    c.scalar(
                        text(
                            "SELECT count(*) FROM kb_entry_revisions "
                            "WHERE entry_id=:id AND scope_id=:s"
                        ),
                        {"id": r.id, "s": self.scope},
                    )
                    or 0
                )
                return dict(_serial({"items": [dict(row) for row in rows], "total": total}))

            if action == "entry-revision-detail":
                if r.id is None or r.target_revision is None:
                    raise ValueError("kb.invalid_request")
                self._entry(c, r.id, allow_deleted=True)
                rev_row = (
                    c.execute(
                        text(
                            "SELECT * FROM kb_entry_revisions "
                            "WHERE entry_id=:id AND scope_id=:s AND revision=:rev"
                        ),
                        {"id": r.id, "s": self.scope, "rev": r.target_revision},
                    )
                    .mappings()
                    .first()
                )
                if rev_row is None:
                    raise ValueError("kb.revision_not_found")
                return dict(_serial({"revision": dict(rev_row)}))

            if action == "entry-closure":
                if r.id is None:
                    raise ValueError("kb.entry_not_found")
                self._entry(c, r.id)
                return dict(_serial(self._entry_closure(c, r.id)))

            if action == "lectures":
                page = kb_lectures.list_lectures(
                    c, self.scope, r.query, r.offset, r.limit, r.entry_id
                )
                page["can_write"] = perms.has(self.actor, self.scope, "kb_write")
                return dict(_serial(page))

            if action == "lecture-preview":
                return dict(_serial(kb_lectures.lecture_content(c, self.scope, r.body)))

            if action == "lecture-detail":
                lecture = kb_lectures.get_lecture(c, self.scope, r.id)
                content = kb_lectures.lecture_content(c, self.scope, lecture["body"])
                return dict(_serial({
                    "lecture": lecture, **content,
                    "can_write": perms.has(self.actor, self.scope, "kb_write"),
                }))

            if action == "project-monograph":
                if r.id is None:
                    raise ValueError("kb.project_not_found")
                root_proj = self._project(c, r.id)
                all_projs = self._projects_list(c, KBRequest())
                by_parent: dict[UUID | None, list[dict[str, Any]]] = {}
                for p in all_projs:
                    by_parent.setdefault(p["parent_id"], []).append(p)
                ordered_projs: list[tuple[dict[str, Any], int]] = []

                def _walk_proj(proj_dict: dict[str, Any], depth: int) -> None:
                    ordered_projs.append((proj_dict, depth))
                    for child in sorted(
                        by_parent.get(proj_dict["id"], []),
                        key=lambda x: str(x.get("name") or "").lower(),
                    ):
                        _walk_proj(child, depth + 1)

                _walk_proj(root_proj, 0)
                proj_ids = [p["id"] for p, _ in ordered_projs]
                entry_rows = [
                    dict(row)
                    for row in c.execute(
                        text(
                            "SELECT * FROM kb_entries WHERE scope_id=:s AND NOT deleted "
                            "AND project_id = ANY(CAST(:pids AS uuid[]))"
                        ),
                        {"s": self.scope, "pids": proj_ids},
                    ).mappings()
                ]
                by_proj: dict[UUID, list[dict[str, Any]]] = {}
                for er in entry_rows:
                    by_proj.setdefault(er["project_id"], []).append(er)
                sections = []
                for p, depth in ordered_projs:
                    sec_entries = sorted(
                        by_proj.get(p["id"], []),
                        key=lambda e: _natural_code_key(str(e["code"]), str(e["title"])),
                    )
                    sections.append({"project": p, "depth": depth, "entries": sec_entries})
                return dict(_serial({"project": root_proj, "sections": sections}))

            if action in {"graph", "lecture-graph"}:
                lecture_graph = action == "lecture-graph"
                network = r.network or lecture_graph
                graph_info: dict[str, Any] = {}
                conds = ["e.scope_id=:s", "NOT e.deleted"]
                params: dict[str, Any] = {"s": self.scope}
                if lecture_graph:
                    lecture = kb_lectures.get_lecture(c, self.scope, r.id)
                    params["refs"] = lecture["entry_ids"]
                    conds.append("e.id = ANY(CAST(:refs AS uuid[]))")
                    graph_info = {k: lecture[k] for k in ("title", "entry_ids", "revision")}
                elif r.project_id is not None:
                    if r.include_subprojects:
                        pids = self._descendant_project_ids(c, r.project_id)
                        conds.append("e.project_id = ANY(CAST(:pids AS uuid[]))")
                        params["pids"] = pids
                    else:
                        conds.append("e.project_id=:pid")
                        params["pid"] = r.project_id
                where = " AND ".join(conds)
                fields = (
                    f"e.body,e.summary,{_CATALOG_FIELD}"
                    if network
                    else "e.summary,e.status,e.epistemic_level,e.lean_status"
                )
                order = "e.code,e.title,e.id" if network else "e.updated_at DESC LIMIT 200"
                nodes = [
                    dict(row)
                    for row in c.execute(
                        text(
                            "SELECT e.id,e.project_id,p.name AS project_name,e.kind,e.code,"
                            f"e.title,e.english_name,{fields} "
                            "FROM kb_entries e "
                            "LEFT JOIN kb_projects p ON p.id=e.project_id "
                            "AND p.scope_id=e.scope_id "
                            f"WHERE {where} ORDER BY {order}"
                        ),
                        params,
                    ).mappings()
                ]
                node_ids = [n["id"] for n in nodes]
                edges = (
                    [
                        dict(row)
                        for row in c.execute(
                            text(
                                "SELECT id,source_entry_id,target_entry_id,relation_type,note "
                                "FROM kb_relations WHERE scope_id=:s "
                                "AND source_entry_id = ANY(CAST(:ids AS uuid[])) "
                                "AND target_entry_id = ANY(CAST(:ids AS uuid[]))"
                            ),
                            {"s": self.scope, "ids": node_ids},
                        ).mappings()
                    ]
                    if node_ids
                    else []
                )
                if network and nodes:
                    scoped = lecture_graph or r.project_id is not None
                    edges.extend(self._graph_wiki_edges(c, nodes, scoped))
                return dict(_serial({"nodes": nodes, "edges": edges, **graph_info}))

            if action == "export-markdown":
                if r.id is not None:
                    detail = self._entry_detail(c, r.id)
                    md = self._render_entry_markdown(detail)
                    slug = (
                        _SAFE_SLUG_RE.sub("-", str(detail["entry"]["title"])).strip("-") or "note"
                    )
                    return {"filename": f"{slug[:80]}.md", "markdown": md}
                if r.project_id is not None:
                    proj = self._project(c, r.project_id)
                    page = self._entries_list(
                        c, KBRequest(project_id=r.project_id, limit=200, sort="code")
                    )
                    parts = [
                        f"# {proj['name']}"
                        + (f" ({proj['english_name']})" if proj.get("english_name") else ""),
                        "",
                        proj.get("description", ""),
                        "",
                    ]
                    for item in page["items"]:
                        parts.append(self._render_entry_markdown(self._entry_detail(c, item["id"])))
                    slug = _SAFE_SLUG_RE.sub("-", str(proj["name"])).strip("-") or "project"
                    return {"filename": f"{slug[:80]}.md", "markdown": "\n\n---\n\n".join(parts)}
                raise ValueError("kb.invalid_request")

            if action == "search-link-targets":
                return dict(_serial(self._search_link_targets(c, r)))

            # --- WRITE ACTIONS ---
            perms.require(self.actor, self.scope, "kb_write")
            if r.request_id is None:
                raise ValueError("kb.request_id_required")
            lock_writes(c, self.scope)
            digest = fingerprint([action, r.model_dump(mode="json", exclude={"mode"})])
            prior = replay(c, self.actor, self.scope, "kb", r.request_id, digest)
            if prior is not None:
                return prior

            result = self._execute_write(c, action, r)
            return remember(c, self.actor, self.scope, "kb", r.request_id, digest, result)

    def _execute_write(self, c: Connection, action: str, r: KBRequest) -> dict[str, Any]:
        if action in {"lecture-save", "lecture-delete"}:
            if action == "lecture-save" and r.id and "body" not in r.model_fields_set:
                raise ValueError("kb.lecture_body_required")
            _check_no_secrets(r.title, r.body)
            saved = kb_lectures.write_lecture(
                c, self.scope, self.actor, r.id, r.revision, r.title, r.body,
                delete=action == "lecture-delete",
            )
            self._audit(c, saved["id"], action, {"revision": saved["revision"]})
            return dict(_serial(saved))

        if action == "project-save":
            name = r.name.strip()
            if not name:
                raise ValueError("kb.invalid_project")
            _check_no_secrets(name, r.english_name, r.description)
            before = self._project(c, r.id) if r.id is not None else None
            if before is not None and before["revision"] != r.revision:
                raise ValueError("kb.revision_conflict")
            ident = r.id or uuid4()
            if r.parent_id is not None:
                if r.parent_id == ident:
                    raise ValueError("kb.invalid_parent")
                self._project(c, r.parent_id)
                # Cycle check
                cursor: UUID | None = r.parent_id
                seen: set[UUID] = {ident}
                while cursor is not None:
                    if cursor in seen:
                        raise ValueError("kb.invalid_parent")
                    seen.add(cursor)
                    cursor = c.scalar(
                        text("SELECT parent_id FROM kb_projects WHERE id=:id AND scope_id=:s"),
                        {"id": cursor, "s": self.scope},
                    )
            meta = _clean_metadata(
                r.metadata
                if r.metadata is not None
                else (dict(before["metadata"]) if before else {})
            )
            params = {
                "id": ident,
                "s": self.scope,
                "parent": r.parent_id
                if ("parent_id" in r.model_fields_set or before is None)
                else before["parent_id"],
                "slug": r.slug.strip() or _SAFE_SLUG_RE.sub("-", name).strip("-").lower()[:80],
                "name": name,
                "en": r.english_name.strip()
                if ("english_name" in r.model_fields_set or before is None)
                else before["english_name"],
                "cat": r.category or (before["category"] if before else "academic"),
                "st": r.project_status or (before["status"] if before else "active"),
                "desc": r.description
                if ("description" in r.model_fields_set or before is None)
                else before["description"],
                "ws": r.lean_workspace.strip()
                if ("lean_workspace" in r.model_fields_set or before is None)
                else before["lean_workspace"],
                "meta": json.dumps(meta, ensure_ascii=False),
                "a": self.actor,
            }
            if before:
                c.execute(
                    text(
                        "UPDATE kb_projects SET parent_id=:parent,slug=:slug,name=:name,"
                        "english_name=:en,category=:cat,status=:st,description=:desc,"
                        "lean_workspace=:ws,metadata=CAST(:meta AS jsonb),updated_by=:a,"
                        "revision=revision+1,updated_at=now() WHERE id=:id AND scope_id=:s"
                    ),
                    params,
                )
            else:
                c.execute(
                    text(
                        "INSERT INTO kb_projects(id,scope_id,parent_id,slug,name,english_name,"
                        "category,status,description,lean_workspace,metadata,"
                        "created_by,updated_by) "
                        "VALUES (:id,:s,:parent,:slug,:name,:en,:cat,:st,:desc,:ws,"
                        "CAST(:meta AS jsonb),:a,:a)"
                    ),
                    params,
                )
            after = self._project(c, ident)
            self._audit(c, ident, "project-save", {"before": before, "after": after})
            return dict(_serial({"status": "applied", "project": after}))

        if action == "project-delete":
            if r.id is None:
                raise ValueError("kb.project_not_found")
            before = self._project(c, r.id)
            if before["revision"] != r.revision:
                raise ValueError("kb.revision_conflict")
            c.execute(
                text(
                    "UPDATE kb_projects SET parent_id=:p,updated_at=now() "
                    "WHERE scope_id=:s AND parent_id=:id"
                ),
                {"p": before["parent_id"], "s": self.scope, "id": r.id},
            )
            c.execute(
                text(
                    "UPDATE kb_projects SET deleted=true,updated_by=:a,revision=revision+1,"
                    "updated_at=now() WHERE id=:id AND scope_id=:s"
                ),
                {"a": self.actor, "id": r.id, "s": self.scope},
            )
            self._audit(c, r.id, "project-delete", {"name": before["name"]})
            return {"status": "applied", "id": str(r.id), "deleted": True}

        if action == "entry-save":
            before = self._entry(c, r.id) if r.id is not None else None
            if before is not None and before["revision"] != r.revision:
                raise ValueError("kb.revision_conflict")
            title = (
                r.title.strip()
                if ("title" in r.model_fields_set or before is None)
                else str(before["title"])
            )
            if not title:
                raise ValueError("kb.invalid_entry")
            kind = r.kind or (before["kind"] if before else "concept")
            project_id = (
                r.project_id
                if ("project_id" in r.model_fields_set or before is None)
                else before["project_id"]
            )
            if project_id is not None:
                self._project(c, project_id)
            lean_file_id = (
                r.lean_file_id
                if ("lean_file_id" in r.model_fields_set or before is None)
                else before["lean_file_id"]
            )
            if lean_file_id is not None:
                if not c.scalar(
                    text("SELECT 1 FROM library_files WHERE id=:id AND scope_id=:s"),
                    {"id": lean_file_id, "s": self.scope},
                ):
                    raise ValueError("files.not_found")
            code_num = (
                r.code.strip()
                if ("code" in r.model_fields_set or before is None)
                else str(before["code"])
            )
            en_name = (
                r.english_name.strip()
                if ("english_name" in r.model_fields_set or before is None)
                else str(before["english_name"])
            )
            summary = (
                r.summary.strip()
                if ("summary" in r.model_fields_set or before is None)
                else str(before["summary"])
            )
            body = (
                r.body
                if ("body" in r.model_fields_set or before is None)
                else str(before["body"])
            )
            lean_code = (
                (r.lean_code or "")
                if ("lean_code" in r.model_fields_set or before is None)
                else str(before["lean_code"])
            )
            require_card_proof(kind, body, summary)
            _check_no_secrets(title, en_name, summary, body, lean_code)
            tags = (
                _clean_tags(r.tags)
                if r.tags is not None
                else (list(before["tags"]) if before else [])
            )
            meta = _clean_metadata(
                r.metadata
                if r.metadata is not None
                else (dict(before["metadata"]) if before else {})
            )
            status = r.status or (before["status"] if before else "draft")
            epistemic = r.epistemic_level or (before["epistemic_level"] if before else "E0")
            # Never claim formal verification on stale/changed Lean code!
            if before is None:
                lean_status = "pending" if (lean_code.strip() or lean_file_id) else "none"
            elif lean_code != before["lean_code"] or lean_file_id != before["lean_file_id"]:
                lean_status = "pending" if (lean_code.strip() or lean_file_id) else "none"
            else:
                lean_status = str(before["lean_status"])

            ident = r.id or uuid4()
            params = {
                "id": ident,
                "s": self.scope,
                "pid": project_id,
                "kind": kind,
                "code": code_num,
                "title": title,
                "en": en_name,
                "sum": summary,
                "body": body,
                "st": status,
                "ep": epistemic,
                "tags": json.dumps(tags, ensure_ascii=False),
                "meta": json.dumps(meta, ensure_ascii=False),
                "lc": lean_code,
                "lfid": lean_file_id,
                "ls": lean_status,
                "a": self.actor,
            }
            if before:
                c.execute(
                    text(
                        "UPDATE kb_entries SET project_id=:pid,kind=:kind,code=:code,title=:title,"
                        "english_name=:en,summary=:sum,body=:body,status=:st,epistemic_level=:ep,"
                        "tags=CAST(:tags AS jsonb),metadata=CAST(:meta AS jsonb),lean_code=:lc,"
                        "lean_file_id=:lfid,lean_status=:ls,updated_by=:a,revision=revision+1,"
                        "updated_at=now() WHERE id=:id AND scope_id=:s"
                    ),
                    params,
                )
            else:
                c.execute(
                    text(
                        "INSERT INTO kb_entries(id,scope_id,project_id,kind,code,title,"
                        "english_name,summary,body,status,epistemic_level,tags,metadata,"
                        "lean_code,lean_file_id,lean_status,created_by,updated_by) "
                        "VALUES (:id,:s,:pid,:kind,:code,:title,:en,:sum,:body,:st,:ep,"
                        "CAST(:tags AS jsonb),CAST(:meta AS jsonb),:lc,:lfid,:ls,:a,:a)"
                    ),
                    params,
                )
            after = self._entry(c, ident)
            c.execute(
                text(
                    "INSERT INTO kb_entry_revisions(entry_id,scope_id,revision,project_id,kind,"
                    "code,title,english_name,summary,body,status,epistemic_level,tags,metadata,"
                    "lean_code,lean_file_id,change_note,actor_id) "
                    "VALUES (:id,:s,:rev,:pid,:kind,:code,:title,:en,:sum,:body,:st,:ep,"
                    "CAST(:tags AS jsonb),CAST(:meta AS jsonb),:lc,:lfid,:note,:a)"
                ),
                {
                    **params,
                    "rev": after["revision"],
                    "note": r.change_note.strip()[:500],
                },
            )
            self._audit(
                c,
                ident,
                "entry-save",
                {
                    "created": before is None,
                    "revision": after["revision"],
                    "title": title,
                    "kind": kind,
                },
            )
            return dict(
                _serial(
                    {
                        "status": "applied",
                        "created": before is None,
                        "entry": after,
                        "locator": f"shiros://kb/{after['id']}/v/{after['revision']}",
                    }
                )
            )

        if action == "entry-revert":
            if r.id is None or r.target_revision is None:
                raise ValueError("kb.invalid_request")
            before = self._entry(c, r.id)
            if r.revision and before["revision"] != r.revision:
                raise ValueError("kb.revision_conflict")
            snap = (
                c.execute(
                    text(
                        "SELECT * FROM kb_entry_revisions "
                        "WHERE entry_id=:id AND scope_id=:s AND revision=:rev"
                    ),
                    {"id": r.id, "s": self.scope, "rev": r.target_revision},
                )
                .mappings()
                .first()
            )
            if snap is None:
                raise ValueError("kb.revision_not_found")
            require_card_proof(snap["kind"], snap["body"], snap["summary"])
            new_lean = str(snap["lean_code"] or "")
            old_lean = str(before["lean_code"] or "")
            if not new_lean.strip():
                lean_status = "none"
            elif new_lean != old_lean:
                lean_status = "pending"
            else:
                lean_status = str(before["lean_status"])
            c.execute(
                text(
                    "UPDATE kb_entries SET project_id=:pid,kind=:kind,code=:code,title=:title,"
                    "english_name=:en,summary=:sum,body=:body,status=:st,epistemic_level=:ep,"
                    "tags=CAST(:tags AS jsonb),metadata=CAST(:meta AS jsonb),lean_code=:lc,"
                    "lean_file_id=:lfid,lean_status=:ls,updated_by=:a,revision=revision+1,"
                    "updated_at=now() WHERE id=:id AND scope_id=:s"
                ),
                {
                    "id": r.id,
                    "s": self.scope,
                    "pid": snap["project_id"],
                    "kind": snap["kind"],
                    "code": snap["code"],
                    "title": snap["title"],
                    "en": snap["english_name"],
                    "sum": snap["summary"],
                    "body": snap["body"],
                    "st": snap["status"],
                    "ep": snap["epistemic_level"],
                    "tags": json.dumps(snap["tags"] or [], ensure_ascii=False),
                    "meta": json.dumps(snap["metadata"] or {}, ensure_ascii=False),
                    "lc": new_lean,
                    "lfid": snap["lean_file_id"],
                    "ls": lean_status,
                    "a": self.actor,
                },
            )
            after = self._entry(c, r.id)
            note = r.change_note.strip() or f"Reverted to v{r.target_revision}"
            c.execute(
                text(
                    "INSERT INTO kb_entry_revisions(entry_id,scope_id,revision,project_id,kind,"
                    "code,title,english_name,summary,body,status,epistemic_level,tags,metadata,"
                    "lean_code,lean_file_id,change_note,actor_id) "
                    "VALUES (:id,:s,:rev,:pid,:kind,:code,:title,:en,:sum,:body,:st,:ep,"
                    "CAST(:tags AS jsonb),CAST(:meta AS jsonb),:lc,:lfid,:note,:a)"
                ),
                {
                    "id": r.id,
                    "s": self.scope,
                    "rev": after["revision"],
                    "pid": after["project_id"],
                    "kind": after["kind"],
                    "code": after["code"],
                    "title": after["title"],
                    "en": after["english_name"],
                    "sum": after["summary"],
                    "body": after["body"],
                    "st": after["status"],
                    "ep": after["epistemic_level"],
                    "tags": json.dumps(after["tags"] or [], ensure_ascii=False),
                    "meta": json.dumps(after["metadata"] or {}, ensure_ascii=False),
                    "lc": after["lean_code"],
                    "lfid": after["lean_file_id"],
                    "note": note[:500],
                    "a": self.actor,
                },
            )
            self._audit(
                c,
                r.id,
                "entry-revert",
                {"from_revision": r.target_revision, "to_revision": after["revision"]},
            )
            return dict(_serial({"status": "applied", "entry": after}))

        if action in {"entry-delete", "entry-restore"}:
            if r.id is None:
                raise ValueError("kb.entry_not_found")
            before = self._entry(c, r.id, allow_deleted=(action == "entry-restore"))
            if before["revision"] != r.revision:
                raise ValueError("kb.revision_conflict")
            flag = action == "entry-delete"
            c.execute(
                text(
                    "UPDATE kb_entries SET deleted=:d,updated_by=:a,revision=revision+1,"
                    "updated_at=now() WHERE id=:id AND scope_id=:s"
                ),
                {"d": flag, "a": self.actor, "id": r.id, "s": self.scope},
            )
            self._audit(c, r.id, action, {"title": before["title"]})
            return {"status": "applied", "id": str(r.id), "deleted": flag}

        if action == "relation-add":
            if (
                r.source_entry_id is None
                or r.target_entry_id is None
                or r.relation_type is None
                or r.source_entry_id == r.target_entry_id
            ):
                raise ValueError("kb.invalid_relation")
            self._entry(c, r.source_entry_id)
            self._entry(c, r.target_entry_id)
            _check_no_secrets(r.note)
            rel_id = uuid4()
            row = (
                c.execute(
                    text(
                        "INSERT INTO kb_relations(id,scope_id,source_entry_id,target_entry_id,"
                        "relation_type,note,created_by) "
                        "VALUES (:id,:s,:src,:dst,:rt,:note,:a) "
                        "ON CONFLICT(scope_id,source_entry_id,target_entry_id,relation_type) "
                        "DO UPDATE SET note=EXCLUDED.note RETURNING *"
                    ),
                    {
                        "id": rel_id,
                        "s": self.scope,
                        "src": r.source_entry_id,
                        "dst": r.target_entry_id,
                        "rt": r.relation_type,
                        "note": r.note.strip(),
                        "a": self.actor,
                    },
                )
                .mappings()
                .one()
            )
            self._audit(c, r.source_entry_id, "relation-add", dict(row))
            return dict(_serial({"status": "applied", "relation": dict(row)}))

        if action == "relation-delete":
            if r.id is None:
                raise ValueError("kb.relation_not_found")
            deleted_rel = (
                c.execute(
                    text(
                        "DELETE FROM kb_relations WHERE id=:id AND scope_id=:s RETURNING *"
                    ),
                    {"id": r.id, "s": self.scope},
                )
                .mappings()
                .first()
            )
            if deleted_rel is None:
                raise ValueError("kb.relation_not_found")
            self._audit(c, deleted_rel["source_entry_id"], "relation-delete", dict(deleted_rel))
            return {"status": "applied", "id": str(r.id), "deleted": True}

        if action == "link-add":
            if r.entry_id is None and r.project_id is None:
                raise ValueError("kb.invalid_link")
            if r.target_kind is None:
                raise ValueError("kb.invalid_link")
            if r.entry_id is not None:
                self._entry(c, r.entry_id)
            if r.project_id is not None:
                self._project(c, r.project_id)
            locator = r.target_locator.strip()
            label = r.label.strip()
            target_rev = r.target_revision
            if r.target_kind == "url":
                if not locator.startswith(("http://", "https://")) or url_has_credentials(locator):
                    raise ValueError("kb.invalid_url")
                if not label:
                    label = locator[:120]
            else:
                if r.target_id is None:
                    raise ValueError("kb.invalid_link")
                if r.target_kind == "file":
                    f = (
                        c.execute(
                            text(
                                "SELECT filename,revision FROM library_files "
                                "WHERE id=:id AND scope_id=:s"
                            ),
                            {"id": r.target_id, "s": self.scope},
                        )
                        .mappings()
                        .first()
                    )
                    if f is None:
                        raise ValueError("files.not_found")
                    target_rev = target_rev or int(f["revision"])
                    locator = f"shiros://file/{r.target_id}/v/{target_rev}"
                    label = label or str(f["filename"])
                elif r.target_kind == "memory":
                    m = (
                        c.execute(
                            text(
                                "SELECT s.title FROM memories m LEFT JOIN review_sources s "
                                "ON s.id=m.source_id WHERE m.scope_id=:s AND m.memory_id=:id "
                                f"AND {visible_memory()} LIMIT 1"
                            ),
                            {"id": r.target_id, "s": self.scope},
                        )
                        .mappings()
                        .first()
                    )
                    if m is None:
                        raise ValueError("memory.not_found")
                    locator = f"shiros://memory/{r.target_id}"
                    label = label or str(m["title"] or r.target_id)
                elif r.target_kind == "art":
                    a = (
                        c.execute(
                            text(
                                "SELECT domain,title FROM art_works WHERE id=:id AND scope_id=:s"
                            ),
                            {"id": r.target_id, "s": self.scope},
                        )
                        .mappings()
                        .first()
                    )
                    if a is None:
                        raise ValueError("art.not_found")
                    locator = f"shiros://art/{a['domain']}/{r.target_id}"
                    label = label or str(a["title"])
                elif r.target_kind == "music":
                    mu = (
                        c.execute(
                            text(
                                "SELECT kind,title FROM music_objects WHERE id=:id AND scope_id=:s"
                            ),
                            {"id": r.target_id, "s": self.scope},
                        )
                        .mappings()
                        .first()
                    )
                    if mu is None:
                        raise ValueError("music.not_found")
                    locator = f"shiros://music/{r.target_id}"
                    label = label or str(mu["title"])
            _check_no_secrets(label, locator)
            link_id = uuid4()
            row = (
                c.execute(
                    text(
                        "INSERT INTO kb_links(id,scope_id,entry_id,project_id,target_kind,"
                        "target_id,target_revision,target_locator,label,role,created_by) "
                        "VALUES (:id,:s,:eid,:pid,:tk,:tid,:trev,:loc,:lbl,:role,:a) RETURNING *"
                    ),
                    {
                        "id": link_id,
                        "s": self.scope,
                        "eid": r.entry_id,
                        "pid": r.project_id,
                        "tk": r.target_kind,
                        "tid": r.target_id,
                        "trev": target_rev,
                        "loc": locator,
                        "lbl": label[:250],
                        "role": (r.role.strip() or "reference")[:80],
                        "a": self.actor,
                    },
                )
                .mappings()
                .one()
            )
            self._audit(c, r.entry_id or r.project_id or link_id, "link-add", dict(row))
            return dict(_serial({"status": "applied", "link": dict(row)}))

        if action == "link-delete":
            if r.id is None:
                raise ValueError("kb.link_not_found")
            deleted_link = (
                c.execute(
                    text("DELETE FROM kb_links WHERE id=:id AND scope_id=:s RETURNING *"),
                    {"id": r.id, "s": self.scope},
                )
                .mappings()
                .first()
            )
            if deleted_link is None:
                raise ValueError("kb.link_not_found")
            self._audit(
                c,
                deleted_link["entry_id"] or deleted_link["project_id"] or r.id,
                "link-delete",
                dict(deleted_link),
            )
            return {"status": "applied", "id": str(r.id), "deleted": True}

        if action == "export-to-file":
            # Project KB entry (or project) into ShirOS File Library as a versioned .md file.
            import hashlib

            from shiros.file_library import file_audit, safe_filename

            DatabasePermissions(c).require(self.actor, self.scope, "file_write")
            if r.folder_id is not None:
                if not c.scalar(
                    text("SELECT 1 FROM library_folders WHERE id=:id AND scope_id=:s"),
                    {"id": r.folder_id, "s": self.scope},
                ):
                    raise ValueError("files.folder_not_found")
            if r.id is not None:
                detail = self._entry_detail(c, r.id)
                md = self._render_entry_markdown(detail)
                default_name = (
                    _SAFE_SLUG_RE.sub("-", str(detail["entry"]["title"])).strip("-") or "note"
                ) + ".md"
                owner_entry = r.id
                owner_project = None
            elif r.project_id is not None:
                proj = self._project(c, r.project_id)
                page = self._entries_list(
                    c, KBRequest(project_id=r.project_id, limit=200, sort="code")
                )
                parts = [f"# {proj['name']}\n\n{proj.get('description', '')}"]
                for item in page["items"]:
                    parts.append(self._render_entry_markdown(self._entry_detail(c, item["id"])))
                md = "\n\n---\n\n".join(parts)
                default_name = (
                    _SAFE_SLUG_RE.sub("-", str(proj["name"])).strip("-") or "project"
                ) + ".md"
                owner_entry = None
                owner_project = r.project_id
            else:
                raise ValueError("kb.invalid_request")

            filename = safe_filename(r.filename.strip() or default_name)
            raw = md.encode("utf-8")
            sha = hashlib.sha256(raw).hexdigest()
            file_id = uuid4()
            is_owner = self.client is None and DatabasePermissions(c).has(
                self.actor, self.scope, "admin"
            )
            c.execute(
                text("SELECT set_config('shiros.file_actor',:a,true)"),
                {"a": str(self.actor)},
            )
            c.execute(
                text(
                    "SELECT set_config('shiros.file_evidence_rank',:r,true),"
                    "set_config('shiros.file_origin',:o,true),"
                    "set_config('shiros.file_source',:l,true),"
                    "set_config('shiros.file_summary',:sm,true)"
                ),
                {
                    "r": "3" if is_owner else "0",
                    "o": "user_file" if is_owner else "model_generated",
                    "l": f"shiros://kb/{owner_entry or owner_project}",
                    "sm": "Exported from ShirOS Knowledge Base",
                },
            )
            c.execute(
                text(
                    "INSERT INTO library_files(id,scope_id,filename,media_type,size,sha256,"
                    "content,created_by,folder_id) "
                    "VALUES (:id,:s,:n,'text/markdown',:z,:h,:b,:a,:f)"
                ),
                {
                    "id": file_id,
                    "s": self.scope,
                    "n": filename,
                    "z": len(raw),
                    "h": sha,
                    "b": raw,
                    "a": self.actor,
                    "f": r.folder_id,
                },
            )
            file_audit(c, self.actor, self.scope, file_id, "file.upload")
            c.execute(
                text(
                    "INSERT INTO kb_links(id,scope_id,entry_id,project_id,target_kind,target_id,"
                    "target_revision,target_locator,label,role,created_by) "
                    "VALUES (:id,:s,:eid,:pid,'file',:fid,1,:loc,:lbl,'export',:a)"
                ),
                {
                    "id": uuid4(),
                    "s": self.scope,
                    "eid": owner_entry,
                    "pid": owner_project,
                    "fid": file_id,
                    "loc": f"shiros://file/{file_id}/v/1",
                    "lbl": filename,
                    "a": self.actor,
                },
            )
            self._audit(
                c,
                owner_entry or owner_project or file_id,
                "export-to-file",
                {"file_id": str(file_id)},
            )
            return {
                "status": "applied",
                "file_id": str(file_id),
                "filename": filename,
                "locator": f"shiros://file/{file_id}/v/1",
            }

        if action == "sync-lean-file":
            import hashlib

            from shiros.file_library import file_audit, safe_filename

            if r.id is None:
                raise ValueError("kb.entry_not_found")
            entry = self._entry(c, r.id)
            if r.direction == "pull":
                if entry["lean_file_id"] is None:
                    raise ValueError("files.not_found")
                frow = (
                    c.execute(
                        text(
                            "SELECT content,revision,filename FROM library_files "
                            "WHERE id=:id AND scope_id=:s"
                        ),
                        {"id": entry["lean_file_id"], "s": self.scope},
                    )
                    .mappings()
                    .first()
                )
                if frow is None:
                    raise ValueError("files.not_found")
                code_text = bytes(frow["content"]).decode("utf-8")
                _check_no_secrets(code_text)
                c.execute(
                    text(
                        "UPDATE kb_entries SET lean_code=:lc,lean_status='pending',updated_by=:a,"
                        "revision=revision+1,updated_at=now() WHERE id=:id AND scope_id=:s"
                    ),
                    {"lc": code_text, "a": self.actor, "id": r.id, "s": self.scope},
                )
                return {
                    "status": "applied",
                    "direction": "pull",
                    "file_id": str(entry["lean_file_id"]),
                    "file_revision": int(frow["revision"]),
                    "chars": len(code_text),
                }

            # Push entry.lean_code to linked .lean file (or create a new .lean file in File Library)
            DatabasePermissions(c).require(self.actor, self.scope, "file_write")
            code_text = str(entry["lean_code"] or "")
            if not code_text.strip():
                raise ValueError("lean.empty_code")
            raw = code_text.encode("utf-8")
            sha = hashlib.sha256(raw).hexdigest()
            is_owner = self.client is None and DatabasePermissions(c).has(
                self.actor, self.scope, "admin"
            )
            c.execute(
                text("SELECT set_config('shiros.file_actor',:a,true)"),
                {"a": str(self.actor)},
            )
            c.execute(
                text(
                    "SELECT set_config('shiros.file_evidence_rank',:r,true),"
                    "set_config('shiros.file_origin',:o,true),"
                    "set_config('shiros.file_source',:l,true),"
                    "set_config('shiros.file_summary',:sm,true)"
                ),
                {
                    "r": "3" if is_owner else "0",
                    "o": "user_file" if is_owner else "model_generated",
                    "l": f"shiros://kb/{entry['id']}/v/{entry['revision']}",
                    "sm": f"Synced Lean 4 source from KB entry {entry['title'][:80]}",
                },
            )
            if entry["lean_file_id"] is not None:
                fid = entry["lean_file_id"]
                updated = c.execute(
                    text(
                        "UPDATE library_files SET size=:z,sha256=:h,content=:b "
                        "WHERE id=:id AND scope_id=:s RETURNING filename,revision"
                    ),
                    {"z": len(raw), "h": sha, "b": raw, "id": fid, "s": self.scope},
                ).mappings().first()
                if updated is None:
                    raise ValueError("files.not_found")
                file_audit(c, self.actor, self.scope, fid, "file.edit")
                return {
                    "status": "applied",
                    "direction": "push",
                    "file_id": str(fid),
                    "filename": str(updated["filename"]),
                    "file_revision": int(updated["revision"]),
                    "locator": f"shiros://file/{fid}/v/{updated['revision']}",
                }

            slug = _SAFE_SLUG_RE.sub("_", str(entry["english_name"] or entry["title"])).strip("_")
            filename = safe_filename(r.filename.strip() or f"{(slug or 'Proof')[:80]}.lean")
            if not filename.lower().endswith(".lean"):
                filename += ".lean"
            fid = uuid4()
            c.execute(
                text(
                    "INSERT INTO library_files(id,scope_id,filename,media_type,size,sha256,"
                    "content,created_by,folder_id) "
                    "VALUES (:id,:s,:n,'text/plain',:z,:h,:b,:a,:f)"
                ),
                {
                    "id": fid,
                    "s": self.scope,
                    "n": filename,
                    "z": len(raw),
                    "h": sha,
                    "b": raw,
                    "a": self.actor,
                    "f": r.folder_id,
                },
            )
            file_audit(c, self.actor, self.scope, fid, "file.upload")
            c.execute(
                text(
                    "UPDATE kb_entries SET lean_file_id=:fid,updated_by=:a,updated_at=now() "
                    "WHERE id=:id AND scope_id=:s"
                ),
                {"fid": fid, "a": self.actor, "id": r.id, "s": self.scope},
            )
            c.execute(
                text(
                    "INSERT INTO kb_links(id,scope_id,entry_id,project_id,target_kind,target_id,"
                    "target_revision,target_locator,label,role,created_by) "
                    "VALUES (:id,:s,:eid,NULL,'file',:fid,1,:loc,:lbl,'lean_source',:a)"
                ),
                {
                    "id": uuid4(),
                    "s": self.scope,
                    "eid": r.id,
                    "fid": fid,
                    "loc": f"shiros://file/{fid}/v/1",
                    "lbl": filename,
                    "a": self.actor,
                },
            )
            return {
                "status": "applied",
                "direction": "push",
                "file_id": str(fid),
                "filename": filename,
                "file_revision": 1,
                "locator": f"shiros://file/{fid}/v/1",
            }

        if action == "promote-to-memory":
            # Creates a governed memory proposal via candidate_submission outside this lock?
            # We return the compiled payload and execute submission via candidate_submission.
            if r.id is None:
                raise ValueError("kb.entry_not_found")
            detail = self._entry_detail(c, r.id)
            e = detail["entry"]
            proj = detail["project"]
            domain = "数学" if (proj and proj["category"] == "academic") else "工作"
            title = f"{domain}｜{e['title']}｜知识提炼"
            en_part = f" ({e['english_name']})" if e.get("english_name") else ""
            lines = [
                "【记录类型】知识提炼",
                f"【主题】{e['title']}{en_part}",
                f"【知识库定位】{detail['locator']}",
                f"【形式验证状态】{e['lean_status']}",
                "",
            ]
            if e.get("summary"):
                lines.append(str(e["summary"]))
                lines.append("")
            if e.get("body"):
                lines.append(str(e["body"])[:8000])
            text_payload = "\n".join(lines).strip()
            self._audit(c, r.id, "promote-to-memory", {"title": title})
            return {
                "status": "prepared",
                "title": title,
                "text": text_payload,
                "locator": detail["locator"],
            }

        raise ValueError("kb.invalid_action")


def promote_entry_to_memory(
    engine: Engine,
    actor: UUID,
    scope: UUID,
    entry_id: UUID,
    request_id: UUID,
    *,
    client: str | None = None,
    workflow: Any | None = None,
) -> dict[str, Any]:
    """Distill a KB entry into a governed Memory proposal (preserving Privacy Gate & provenance)."""
    from pathlib import Path

    from shiros.candidate_submission import submit
    from shiros.identity import LocalIdentity
    from shiros.review_workflow import ReviewWorkflow

    service = KnowledgeBaseService(engine, actor, scope, client=client)
    prepared = service.run(
        "promote-to-memory", KBRequest(id=entry_id, request_id=request_id)
    )
    with engine.connect() as c:
        perms = DatabasePermissions(c)
        can_propose = perms.has(actor, scope, "propose")
        can_review = perms.has(actor, scope, "review") and perms.has(actor, scope, "write")
        principal = c.scalar(
            text("SELECT principal FROM local_identities WHERE id=:id"), {"id": actor}
        )

    proposal: dict[str, Any]
    if can_propose:
        proposal = submit(
            engine,
            actor,
            scope,
            prepared["title"],
            prepared["text"],
            request_id,
            client=client,
        )
    elif can_review and principal:
        wf: ReviewWorkflow = (
            workflow
            if workflow is not None
            else ReviewWorkflow(
                engine, LocalIdentity(engine, resolver=lambda: str(principal)), Path(".")
            )
        )
        preview = wf.preview_text(
            scope, f"{prepared['title']}.txt", prepared["text"], title=prepared["title"]
        )
        candidate = wf.stage(scope, preview.id)
        memory_id_str = ""
        if candidate.status == "approved":
            memory = wf.approve(scope, candidate.id)
            memory_id_str = str(memory.memory_id)
        proposal = {
            "request_id": str(request_id),
            "candidate_id": str(candidate.id),
            "source_id": str(candidate.source_id),
            "status": str(candidate.status),
            "review_reason": str(candidate.review_reason),
            "memory_id": memory_id_str,
        }
    else:
        raise PermissionError("permission.denied")

    memory_id = proposal.get("memory_id")
    if memory_id:
        try:
            service.run(
                "link-add",
                KBRequest(
                    request_id=uuid4(),
                    entry_id=entry_id,
                    target_kind="memory",
                    target_id=UUID(str(memory_id)),
                    label=prepared["title"],
                    role="memory_distillation",
                ),
            )
        except Exception:
            pass
    return {**proposal, "kb_locator": prepared["locator"]}

