"""Generic mixed-script lookups, per-turn references, and private thread organization."""

from uuid import uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from shiros.ai_context import sliding
from shiros.ai_evidence import without_citations
from shiros.apps import thread_library as library
from shiros.rag_retrieval import identifier_pattern, query_terms


def test_compact_mixed_script_queries():
    assert query_terms("XML是什么呢？") == ["xml"]
    assert {"utf-8", "编码"} <= set(query_terms("UTF-8编码"))
    assert {"模型", "bert"} <= set(query_terms("模型BERT的用途"))
    term = identifier_pattern("什么是CSV？")
    assert term.search("表格（CSV）格式")
    assert not term.search("csvwriter")
    assert not term.search("to_csv")
    assert identifier_pattern("比较 CSV 和 XML") is None
    assert identifier_pattern("CSV 文件校验") is None


def test_history_removes_only_turn_local_reference_numbers():
    answer = "原文 [3, 4]【2】及 `v[2]`、$[1,2]$"
    assert without_citations(answer) == "原文 及 `v[2]`、$[1,2]$"
    text = sliding(
        [
            dict(question="首次", answer=answer, metadata={"citations": "present"}),
            dict(question="再次", answer="不可信答案", metadata={"citations": "invalid_withheld"}),
        ],
        "追问",
        2000,
    )
    assert "[3, 4]" not in text and "不可信答案" not in text and "`v[2]`" in text


def test_owner_nodes_and_thread_isolation(db_engine):
    scope, actor, thread = uuid4(), uuid4(), uuid4()
    args = dict(scope=scope, actor=actor, thread=thread)

    def change(action, **fields):
        return library.apply(db_engine, args, library.Edit(action=action, **fields))

    with db_engine.begin() as c:
        c.execute(
            text("""INSERT INTO assistant_threads(scope_id,actor_id,id,title)
                    VALUES (:scope,:actor,:thread,'draft')"""),
            args,
        )
    try:
        root = change("create", name="Root")["collections"][0]["id"]
        with pytest.raises(IntegrityError):
            change("create", name="ROOT")
        with pytest.raises(PermissionError):
            change("create", kind="tag", name="not a project", parent=root)
        collections = change("create", parent=root, name="Child")["collections"]
        child = next(n["id"] for n in collections if n["parent"] == root)
        with pytest.raises(ValueError, match="has_children"):
            change("remove", node=root)
        tags = []
        for name in ["First", "Second"]:
            nodes = change("create", kind="tag", name=name)["collections"]
            tags.append(next(n["id"] for n in nodes if n["name"] == name))
        saved = change("classify", name="Renamed", project=child, tags=tags)["threads"][0]
        assert saved["project"] == child and set(saved["tags"]) == set(tags)
        with pytest.raises(ValueError):
            change("classify", name="invalid", project=tags[0])
        other = dict(args, actor=uuid4())
        with db_engine.connect() as c:
            assert library.read(c, other) == {"threads": [], "collections": []}
        with pytest.raises(PermissionError):
            library.apply(
                db_engine, other, library.Edit(action="rename", node=root, name="invalid")
            )
        saved = change("remove", node=child)["threads"][0]
        assert saved["project"] is None and saved["title"] == "Renamed"
        assert set(saved["tags"]) == set(tags)
        change("remove", node=root)
    finally:
        with db_engine.begin() as c:
            c.execute(
                text("DELETE FROM assistant_threads WHERE scope_id=:scope AND actor_id=:actor"),
                args,
            )
            c.execute(
                text("DELETE FROM assistant_collections WHERE scope_id=:scope AND actor_id=:actor"),
                args,
            )
