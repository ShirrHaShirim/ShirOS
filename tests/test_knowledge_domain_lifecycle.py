from pathlib import Path
from uuid import UUID, uuid4

import pytest
from sqlalchemy import Engine, text
from test_review_workflow import setup

from shiros.knowledge import SECTIONS, KnowledgeRequest, KnowledgeService
from shiros.tags import create_tag, delete_tag, update_tag


@pytest.mark.integration
@pytest.mark.parametrize("change", ["delete", "reparent"])
def test_retired_domain_leaves_overview_and_global_dependencies(
    db_engine: Engine, tmp_path: Path, change: str
) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    with db_engine.connect() as c:
        actor = workflow.identity.current(c)
    service = KnowledgeService(db_engine, actor, scope)
    retired = UUID(create_tag(db_engine, actor, scope, "Synthetic retiring domain")["id"])
    active = UUID(create_tag(db_engine, actor, scope, "Synthetic active domain")["id"])
    for domain in (retired, active):
        service.run("domain-enable", KnowledgeRequest(domain_id=domain), trusted_review=True)

    def publish(domain=None):
        layer = "L0" if domain is None else "L1"
        job = service.run(
            "enqueue", KnowledgeRequest(layer=layer, domain_id=domain, request_id=uuid4())
        )
        identifier = UUID(job["id"])
        service.run("claim", KnowledgeRequest(id=identifier))
        base = service.run("evidence", KnowledgeRequest(id=identifier))["base_revision"]
        service.run(
            "draft",
            KnowledgeRequest(
                id=identifier, body={k: "Synthetic coherent synthesis" for k in SECTIONS}
            ),
        )
        return service.run(
            "publish",
            KnowledgeRequest(id=identifier, layer=layer, confirm=True, expected_revision=base),
            trusted_review=True,
        )

    publish(retired)
    publish(active)
    publish()
    before = service.run("domains", KnowledgeRequest())
    assert len(before["items"]) == 2 and len(before["layers"]) == 3
    assert all(not item["stale"] for item in before["layers"])
    retired_head = next(item for item in before["layers"] if item["domain_key"] == str(retired))
    active_head = next(item for item in before["layers"] if item["domain_key"] == str(active))
    if change == "delete":
        delete_tag(db_engine, actor, scope, retired)
    else:
        update_tag(db_engine, actor, scope, retired, "Synthetic retiring domain", active)
    after = service.run("domains", KnowledgeRequest())
    assert [item["id"] for item in after["items"]] == [active]
    assert {item["domain_key"] for item in after["layers"]} == {"global", str(active)}
    assert all(
        item["domain_key"] != str(retired)
        for item in service.run("layers", KnowledgeRequest())["items"]
    )
    global_head = next(item for item in after["layers"] if item["layer"] == "L0")
    assert global_head["stale"] and global_head["versions"][0]["body"] is None
    # Historical revisions remain stored; removing a domain is not a history purge.
    with db_engine.connect() as c:
        assert (
            c.scalar(
                text("SELECT count(*) FROM knowledge_versions WHERE head_id=:h"),
                {"h": UUID(retired_head["id"])},
            )
            == 1
        )
        refs, _ = service._packet(c, global_head)
        assert [ref["id"] for ref in refs] == [active_head["id"]]
    with pytest.raises(ValueError, match="knowledge.domain_not_enabled"):
        service.run("enqueue", KnowledgeRequest(domain_id=retired, request_id=uuid4()))
    # A deleted domain must not permanently block rebuilding the global synthesis.
    publish()
    refreshed = service.run("layers", KnowledgeRequest())["items"]
    assert all(not item["stale"] for item in refreshed)
