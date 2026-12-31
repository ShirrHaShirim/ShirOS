"""DSH profile isolation using synthetic credentials, sessions and quota responses."""

import json
import os
import threading
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest
from pydantic import SecretStr

from shiros import deepseek_bridge as bridge
from shiros.agent_transport import AgentError


@pytest.fixture(autouse=True)
def accounts(tmp_path, monkeypatch):
    root = tmp_path / "synthetic" / "deepseek"
    monkeypatch.setattr(bridge, "_HOME", root)
    monkeypatch.setattr(bridge, "_command", lambda: [])
    monkeypatch.setattr(bridge, "_capabilities", lambda stop: {})
    monkeypatch.setattr(bridge.httpx, "get", lambda *a, **k: pytest.fail("unexpected network"))
    # Strict in-memory stand-in for DPAPI including its entropy binding.
    blobs = {}

    def protect(value, binding):
        if not value.get_secret_value().strip():
            raise ValueError("invalid")
        blob = uuid4().hex
        blobs[(blob, binding)] = value.get_secret_value().strip()
        return blob

    def unlock(pair):
        if pair not in blobs:
            raise ValueError("bad binding")
        return blobs[pair]

    monkeypatch.setattr(bridge.ai_credentials, "protect", protect)
    monkeypatch.setattr(bridge.ai_credentials, "unlock", unlock)
    return root


def request(profile, **kwargs):
    return SimpleNamespace(profile=profile, quota=True, cursor="", **kwargs)


def create_history(profile, session, text):
    _, home, _ = bridge._account(profile)
    log = home / "sessions" / "project" / session / "session.v4.jsonl"
    log.parent.mkdir(parents=True)
    header = {"type": "session", "version": 4, "id": session, "cwd": str(bridge._workspace(home))}
    event = {
        "type": "user/message",
        "data": {"source": {"kind": "user"}, "content": [{"type": "text", "text": text}]},
    }
    log.write_text(json.dumps(header) + "\n" + json.dumps(event) + "\n", encoding="utf-8")
    return log


def test_slots_are_distinct_even_with_the_same_key(accounts):
    profiles = ["deepseek", *(f"deepseek-{n}" for n in range(2, 9))]
    assert not any(bridge.configured(p) for p in profiles)
    key = SecretStr("fake-token-never-on-disk")
    identities = {bridge.configure(p, key) for p in profiles}
    assert len(identities) == len(profiles)
    assert len({bridge.account_binding(p)[1] for p in profiles}) == 1
    assert all(bridge.configured(p) for p in profiles)
    assert len({bridge._workspace(bridge._account(p)[1]) for p in profiles}) == 8
    for file in accounts.rglob("*"):
        if file.is_file():
            assert key.get_secret_value() not in file.read_text("ascii")
    # Copying a valid protected key into another slot cannot unlock it there.
    slot, _ = bridge._slot("deepseek-2")
    (slot / "key.dpapi").write_bytes((accounts / "key.dpapi").read_bytes())
    with pytest.raises(AgentError, match="^auth$"):
        bridge._account("deepseek-2")


def test_history_and_quota_are_bound_to_the_selected_account(monkeypatch):
    stop = threading.Event()
    sid = str(uuid4())
    profiles = ["deepseek", "deepseek-2"]
    quotas = {"fake-a": "2.00", "fake-b": "0.01"}
    monkeypatch.setattr(bridge, "_quota", lambda key: [{"balance": quotas[key]}])
    for p, key in zip(profiles, quotas, strict=True):
        identity = bridge.configure(p, SecretStr(key))
        create_history(p, sid, p)
        response = bridge.options(request(p), stop)
        assert response["identity"] == identity
        assert response["quota"] == [{"balance": quotas[key]}]
        assert key not in json.dumps(response)
    first, second = [bridge.catalog(request(p), stop)["items"][0] for p in profiles]
    assert first["id"] == second["id"] == sid
    assert first["cwd"] != second["cwd"] and first["handle"] != second["handle"]
    assert [first["title"], second["title"]] == profiles
    req = request(profiles[1], session=sid, cwd=second["cwd"], handle=second["handle"])
    state = bridge.read(req, stop)
    assert state["messages"] == [{"role": "user", "text": profiles[1]}]
    req.handle = first["handle"]
    with pytest.raises(AgentError, match="^changed$"):
        bridge.read(req, stop)
    req.identity = bridge.account_binding(profiles[0])[0]
    with pytest.raises(AgentError, match="^changed$"):
        bridge.options(req, stop)
    req.confirm, req.text = True, "never sent"
    with pytest.raises(AgentError, match="^changed$"):
        bridge.send(req, stop, None)


@pytest.mark.parametrize("profile", ["deepseek", "deepseek-2"])
def test_key_rotation_preserves_only_the_matching_session_set(profile, monkeypatch):
    stop = threading.Event()
    monkeypatch.setattr(bridge, "_quota", lambda key: [])
    old = bridge.configure(profile, SecretStr("fake-one"))
    log = create_history(profile, str(uuid4()), "prior")
    original = bridge.catalog(request(profile), stop)["items"]
    replacement = bridge.configure(profile, SecretStr("fake-two"))
    assert replacement != old and log.is_file()
    assert bridge.catalog(request(profile), stop)["items"] == []
    assert str(bridge._workspace(bridge._account(profile)[1])) != original[0]["cwd"]
    with pytest.raises(AgentError, match="^changed$"):
        bridge.catalog(request(profile, identity=old), stop)
    assert bridge.configure(profile, SecretStr("fake-one")) == old
    assert bridge.catalog(request(profile), stop)["items"] == original


def test_failed_replacement_preserves_the_old_key(accounts, monkeypatch):
    old = bridge.configure("deepseek-3", SecretStr("fake-one"))

    def fail(*args):
        raise OSError("fake-two")

    monkeypatch.setattr(Path, "replace", fail)
    with pytest.raises(AgentError, match="^auth$"):
        bridge.configure("deepseek-3", SecretStr("fake-two"))
    assert bridge.account_binding("deepseek-3")[0] == old
    assert len([f for f in accounts.rglob("*") if f.is_file()]) == 1


@pytest.mark.parametrize("name", ["deepseek-1", "deepseek-9", "deepseek-02", "../", "deepseek-2/x"])
def test_invalid_slot_rejected_before_filesystem_access(accounts, name):
    with pytest.raises(AgentError, match="^invalid$"):
        bridge.configure(name, SecretStr("fake-one"))
    assert not accounts.exists()


def test_link_cannot_redirect_a_new_account(accounts, tmp_path):
    accounts.mkdir(parents=True)
    outsider = tmp_path / "other"
    outsider.mkdir()
    if os.name == "nt":
        import _winapi

        _winapi.CreateJunction(str(outsider), str(accounts / "accounts"))
    else:
        (accounts / "accounts").symlink_to(outsider, target_is_directory=True)
    with pytest.raises(AgentError, match="^changed$"):
        bridge.configure("deepseek-2", SecretStr("fake"))
    assert not list(outsider.iterdir())
