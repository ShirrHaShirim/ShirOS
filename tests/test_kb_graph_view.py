"""Contract for the workbench graph, including links written directly in card text."""

from pathlib import Path
from uuid import UUID, uuid4

import pytest
from sqlalchemy import Engine, text
from test_review_workflow import setup

from shiros.knowledge_base import KBRequest, KnowledgeBaseService, _graph_wiki_keys


def test_graph_link_extraction_skips_literals() -> None:
    body = (
        "[[A|显示名]] [[ A ]] [[title $f(x)$]] \\[[escaped]]\n"
        "\x60[[inline]]\x60 $x_{[[math]]}$\n"
        "\x60\x60\x60lean\n[[example]]\n\x60\x60\x60\n"
        "$$\nx=[[display]]\n$$\n"
        "\\[\n[[bracket]]\n\\]\n"
        "[[after]]"
    )
    assert _graph_wiki_keys(body) == {"a", "title $f(x)$", "after"}


@pytest.mark.integration
def test_network_scope_project_links_and_catalogs(db_engine: Engine, tmp_path: Path) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    with db_engine.connect() as connection:
        owner = workflow.identity.current(connection)
    service = KnowledgeBaseService(db_engine, owner, scope)

    def project(name: str, parent: UUID | None = None) -> UUID:
        data = service.run(
            "project-save", KBRequest(request_id=uuid4(), name=name, parent_id=parent)
        )
        return UUID(data["project"]["id"])

    def entry(name: str, project_id: UUID, **fields) -> str:
        saved = service.run(
            "entry-save", KBRequest(request_id=uuid4(), title=name, project_id=project_id, **fields)
        )
        return saved["entry"]["id"]

    root = project("Graph test")
    child = project("Graph child", root)
    other = project("Other project")
    source = entry(
        "Source",
        root,
        summary="[[Theorem|由此可见]]",
        body=(
            "[[T.1]] [[ theorem ]] [[Removed]] [[Foreign]] [[Missing]] "
            "[[Source]] [[Elsewhere]] [[Ambiguous]]"
        ),
        metadata={"term_catalog": True},
    )
    target = entry("Theorem", child, code="T.1")
    outside = entry("Elsewhere", other)
    entry("Ambiguous", other)
    entry("Ambiguous", child)
    gone = entry("Removed", child)
    service.run("entry-delete", KBRequest(id=UUID(gone), revision=1, request_id=uuid4()))
    foreign_workflow, other_scope = setup(db_engine, tmp_path)
    with db_engine.connect() as connection:
        foreign_actor = foreign_workflow.identity.current(connection)
    foreign = KnowledgeBaseService(db_engine, foreign_actor, other_scope)
    foreign.run("entry-save", KBRequest(request_id=uuid4(), title="Foreign", body="[[Source]]"))
    service.run(
        "relation-add",
        KBRequest(
            request_id=uuid4(),
            source_entry_id=UUID(source),
            target_entry_id=UUID(target),
            relation_type="depends_on",
            note="declared",
        ),
    )
    # The ordinary graph keeps its legacy shape and size limit.
    # Populate enough synthetic rows to exercise that boundary without 201 audit transactions.
    with db_engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO kb_entries(id,scope_id,project_id,title,kind,created_by,updated_by) "
                "VALUES (:id,:scope,:pid,:title,'concept',:owner,:owner)"
            ),
            [
                dict(id=uuid4(), scope=scope, pid=root, title=f"Isolated {i}", owner=owner)
                for i in range(201)
            ],
        )

    old = service.run("graph", KBRequest())
    assert len(old["nodes"]) == 200
    assert all(edge["relation_type"] != "wikilink" for edge in old["edges"])

    graph = service.run("graph", KBRequest(network=True))
    nodes = {node["id"]: node for node in graph["nodes"]}
    assert len(nodes) == 206
    assert nodes[source]["is_catalog"] is True
    assert nodes[target]["is_catalog"] is False
    assert "body" not in nodes[source] and "summary" not in nodes[source]

    def relationships(data):
        return [
            (e["source_entry_id"], e["target_entry_id"], e["relation_type"]) for e in data["edges"]
        ]

    assert sorted(relationships(graph)) == sorted(
        [
            (source, target, "depends_on"),
            (source, target, "wikilink"),
            (source, outside, "wikilink"),
        ]
    )
    filtered = service.run(
        "graph", KBRequest(network=True, project_id=root, include_subprojects=True)
    )
    assert len(filtered["nodes"]) == 204
    assert sorted(relationships(filtered)) == [
        (source, target, "depends_on"),
        (source, target, "wikilink"),
    ]
    assert service.run("graph", KBRequest(network=True, project_id=root))["edges"] == []
    entries = service.run("entries", KBRequest(query="Theorem", limit=20))
    assert {row["id"]: row["is_catalog"] for row in entries["items"]} == {
        target: False,
        source: True,
    }
    with pytest.raises(PermissionError):
        KnowledgeBaseService(db_engine, owner, other_scope).run("graph", KBRequest(network=True))
