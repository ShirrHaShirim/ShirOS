from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import text
from test_review_workflow import setup

from shiros import client_connections as presence
from shiros.memory_gateway import MemoryGateway


def test_presence_identity_lifetime_permissions_and_model(db_engine, tmp_path: Path, monkeypatch):
    monkeypatch.setattr(presence, "ROOT", tmp_path / "presence")
    workflow, scope = setup(db_engine, tmp_path)
    with db_engine.connect() as c:
        owner = workflow.identity.current(c)
    client = uuid4()
    with db_engine.begin() as c:
        c.execute(
            text("INSERT INTO local_identities(id,principal) VALUES (:id,:p)"),
            {"id": client, "p": f"mcp:synthetic:{client}"},
        )
        c.execute(
            text("INSERT INTO local_grants(actor_id,scope_id,role) VALUES (:a,:s,'editor')"),
            {"a": client, "s": scope},
        )
    gateway = MemoryGateway(db_engine, client, scope, "synthetic")
    assert presence.process_token(__import__("os").getpid())
    presence.touch(gateway, "synthetic-model")
    data = presence.connections(db_engine, owner, scope)["items"]
    assert len(data) == 1 and data[0]["status"] == "connected"
    assert data[0]["sessions"][0]["model_name"] == "synthetic-model"
    assert "pid" not in data[0]["sessions"][0]
    with pytest.raises(PermissionError):
        presence.connections(db_engine, client, scope)
    with pytest.raises(ValueError):
        presence.touch(gateway, "x\nsecret")
    monkeypatch.setattr(presence, "process_token", lambda pid: "reused-pid")
    assert presence.connections(db_engine, owner, scope)["items"][0]["status"] == "disconnected"
    with db_engine.begin() as c:
        c.execute(
            text("DELETE FROM local_grants WHERE actor_id=:a AND scope_id=:s"),
            {"a": client, "s": scope},
        )
    assert presence.connections(db_engine, owner, scope)["items"] == []
