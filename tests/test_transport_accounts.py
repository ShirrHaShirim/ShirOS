"""Hermetic profile and principal checks. No real logins, credentials or history."""

import json
import sqlite3
import threading
from contextlib import closing, nullcontext
from pathlib import Path
from types import SimpleNamespace

import pytest

from shiros import agent_transport as transport
from shiros import deepseek_bridge as deepseek
from shiros import native_agents as agents
from shiros import opencode_bridge as bridge
from shiros import opencode_history as archive
from shiros.agent_transport import AgentError, family


def test_profile_ids_are_an_allowlist():
    assert len(transport.PROFILES) == 32
    for base in ("codex", "antigravity", "deepseek", "opencode"):
        assert family(base) == base
        assert transport.PROFILES[base].endswith(" A")
        assert family("codex-alt" if base == "codex" else base + "-2") == base
        for n in range(3, 9):
            assert family(f"{base}-{n}") == base
    for bad in (
        "codex-2",
        "codex-1",
        "codex-9",
        "opencode-02",
        "deepseek-alt",
        "antigravity/..",
        "codex-3/../codex",
        "CODEX",
        "",
        None,
        [],
    ):
        with pytest.raises(AgentError, match="^profile$"):
            family(bad)


def test_antigravity_never_reuses_os_keyring_for_another_slot(monkeypatch):
    monkeypatch.setattr(
        transport, "_agy_command", lambda *_: pytest.fail("cannot check primary login")
    )
    for n in range(2, 9):
        with pytest.raises(AgentError, match="^account_isolation$"):
            transport.launch(f"antigravity-{n}")
        with pytest.raises(AgentError, match="^account_isolation$"):
            with transport.connection(f"antigravity-{n}", threading.Event()):
                pytest.fail("no RPC should be created")


def test_isolated_homes_databases_and_login_commands(tmp_path, monkeypatch):
    monkeypatch.setattr(transport, "ROOT", tmp_path)
    monkeypatch.setattr(transport, "binary", lambda profile: "program")
    for key in (
        "CODEX_HOME",
        "CODEX_SQLITE_HOME",
        "HOME",
        "USERPROFILE",
        "LOCALAPPDATA",
        "APPDATA",
        "XDG_DATA_HOME",
        "OPENAI_API_KEY",
        "OPENCODE_CONFIG_CONTENT",
    ):
        monkeypatch.setenv(key, "primary")
    assert transport.launch("codex")[1]["CODEX_HOME"] == "primary"
    monkeypatch.setenv("XDG_DATA_HOME", str(tmp_path / "connected"))
    roots = set()
    for profile in ("codex-alt", "codex-3", "codex-8", "opencode", "opencode-2", "opencode-8"):
        args, env, cwd = transport.launch(profile)
        root = tmp_path / "profiles" / profile
        assert root not in roots
        roots.add(root)
        assert cwd == root / "workspace"
        for key in (
            "HOME",
            "USERPROFILE",
            "APPDATA",
            "LOCALAPPDATA",
            "XDG_DATA_HOME",
            "XDG_CONFIG_HOME",
            "TEMP",
            "TMP",
        ):
            if profile == "opencode-2" and key == "XDG_DATA_HOME":
                assert Path(env[key]) == tmp_path / "connected"
            else:
                assert Path(env[key]).is_relative_to(root)
        assert "OPENAI_API_KEY" not in env
        if family(profile) == "codex":
            assert env["CODEX_HOME"] == env["CODEX_SQLITE_HOME"] == str(root)
            assert args[:3] == ["program", "-c", 'cli_auth_credentials_store="file"']
            assert "OPENCODE_CONFIG_CONTENT" not in env
        else:
            assert "CODEX_HOME" not in env
            config = json.loads(env["OPENCODE_CONFIG_CONTENT"])
            assert config["permission"] == "deny"
            if profile == "opencode":
                assert config["enabled_providers"] == ["shiros"]
            else:
                assert args[1:] == ["acp", "--pure"]
                assert Path(env["OPENCODE_DB"]).is_relative_to(root)
                assert "OPENCODE_AUTH_CONTENT" not in env and "provider" not in config
                assert config["tools"] == {"*": False}


class Codex:
    def __init__(self, user, email):
        self.user, self.email = user, email

    def call(self, method, params):
        assert method == "account/read" and params == {"refreshToken": False}
        return {"userId": self.user, "account": {"type": "chatgpt", "email": self.email}}


def test_private_delegation_principal_distinguishes_slot_and_real_account(monkeypatch):
    stop = threading.Event()
    slots = {
        "codex": Codex("owner-a", "a@EXAMPLE.ORG"),
        "codex-alt": Codex(None, "a@example.org"),
        "codex-3": Codex("owner-b", "b@example.org"),
        "codex-4": Codex(None, None),
    }
    monkeypatch.setattr(agents, "connection", lambda profile, *a, **kw: nullcontext(slots[profile]))
    identity, principal = agents.account_binding("codex", stop)
    alternate, alt_principal = agents.account_binding("codex-alt", stop)
    _, other = agents.account_binding("codex-3", stop)
    assert alternate != identity and principal & alt_principal and not principal & other
    assert not agents.account_binding("codex-4", stop)[1]
    assert "owner-a" not in str(principal) and "example.org" not in str(principal)
    slots["codex"] = slots["codex-3"]
    req = SimpleNamespace(profile="codex", identity=identity, confirm=True, text="hello", cursor="")
    with pytest.raises(AgentError, match="^changed$"):
        agents.send(req, stop, None)
    with pytest.raises(AgentError, match="^changed$"):
        agents.quota(req, stop)


def test_dsh_slot_dispatch_and_local_opencode_identity(monkeypatch):
    stop = threading.Event()
    monkeypatch.setattr(deepseek, "account_binding", lambda key: (key, "private"))
    assert agents.account_binding("deepseek-3", stop) == ("deepseek-3", "private")
    monkeypatch.setattr(deepseek, "options", lambda req, stop: dict(identity=req.profile))
    assert agents.options(SimpleNamespace(profile="deepseek-6"), stop)["identity"] == "deepseek-6"
    assert agents._account(None, "opencode") != agents._account(None, "opencode-2")
    assert agents._acp_catalog(None, "opencode")["models"] == ["shiros/gemma"]


def test_archive_handles_are_bound_to_destination_profile(monkeypatch, tmp_path):
    origin = tmp_path / "opencode.db"
    with closing(sqlite3.connect(origin)) as db:
        db.execute("create table session(id, title, time_updated, time_archived, parent_id)")
        db.execute("insert into session values ('ses_a','title',123,null,null)")
        db.commit()
    monkeypatch.setattr(transport, "ROOT", tmp_path / "private")
    monkeypatch.setattr(archive, "source", lambda: origin)
    req = SimpleNamespace(profile="opencode", confirm=True, session="ses_a")
    req.handle = archive.history(req)["items"][0]["handle"]
    req.profile = "opencode-2"
    with pytest.raises(AgentError, match="^confirm$"):
        archive.history(req)
    with pytest.raises(AgentError, match="^confirm$"):
        archive.history(req, copy=True)


class ConnectedOpenCode:
    cwd = "private"
    login = None
    native_binary = "program"

    def __init__(self, root):
        self.native_env = {"XDG_DATA_HOME": str(root)}
        self.model = "opencode/public"
        self.effort = "low"

    def call(self, method, params):
        if method == "session/set_config_option":
            assert params["sessionId"] == "A"
            if params["configId"] == "model":
                self.model = params["value"]
                self.effort = "low"
            else:
                assert params["configId"] == "effort"
                self.effort = params["value"]
        else:
            assert method == "session/new" and params["mcpServers"] == []
        options = [
            dict(value=k, name=k)
            for k in ("opencode/public", "deepseek/one", "deepseek/two", "unconnected/other")
        ]
        config = [dict(id="model", currentValue=self.model, options=options)]
        if self.model.startswith("deepseek/"):
            config.append(
                dict(
                    id="effort",
                    category="thought_level",
                    currentValue=self.effort,
                    options=[dict(value=v) for v in ("low", "high", "max", "default")],
                )
            )
        return dict(sessionId="A", configOptions=config)


def test_native_providers_distinguish_connected_and_public_models(monkeypatch, tmp_path):
    rpc = ConnectedOpenCode(tmp_path)

    def auth(command, **kw):
        assert command == ["program", "auth", "list", "--pure"]
        return SimpleNamespace(returncode=0, stderr=b"", stdout="•  DeepSeek api".encode())

    monkeypatch.setattr(bridge.subprocess, "run", auth)
    result = agents._acp_catalog(rpc, "opencode-2")
    assert result["models"] == ["deepseek/one", "deepseek/two", "opencode/public"]
    caps = result["capabilities"]
    assert caps["deepseek/two"]["connected"] and caps["deepseek/two"]["efforts"] == [
        "low",
        "high",
        "max",
    ]
    assert caps["opencode/public"]["public"] and not caps["opencode/public"]["connected"]
    data = rpc.call("session/new", dict(mcpServers=[]))
    assert bridge.select(rpc, "A", data, "deepseek/one", "max") == "deepseek/one"
    assert rpc.model == "deepseek/one" and rpc.effort == "max"
    loaded = rpc.call("session/new", dict(mcpServers=[]))
    assert bridge.remember(rpc, loaded) == dict(model="deepseek/one", effort="max")
    bridge.select(rpc, "A", loaded, "deepseek/one", "")
    assert rpc.effort == "default"
    with pytest.raises(AgentError, match="^effort$"):
        bridge.select(rpc, "A", loaded, "deepseek/one", "persistent")
    with pytest.raises(AgentError, match="^model$"):
        bridge.select(rpc, "A", loaded, "invented/model", "")
    with pytest.raises(AgentError, match="^model$"):
        bridge.select(rpc, "A", loaded, "unconnected/other", "")
    with pytest.raises(AgentError, match="^model$"):
        bridge.select(rpc, "A", loaded, "", "")


def test_opencode_refuses_account_change_and_missing_model(tmp_path):
    rpc = ConnectedOpenCode(tmp_path)
    data = rpc.call("session/new", dict(mcpServers=[]))
    rpc.login = (1, 2, 3)
    with pytest.raises(AgentError, match="^changed$"):
        bridge.select(rpc, "A", data, "deepseek/one", "low")
    req = SimpleNamespace(profile="opencode-3", confirm=True, text="hello", cursor="", model="")
    with pytest.raises(AgentError, match="^model$"):
        agents.send(req, threading.Event(), None)
