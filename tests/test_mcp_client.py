"""The external MCP client talks to a real server over a real stdio handshake."""

import asyncio
import json
import sys
from pathlib import Path

import pytest

from shiros.adapters.mcp.client import (
    ExternalMCPClient,
    MCPClientError,
    MCPClientRegistry,
)

SERVER_SCRIPT = """
from mcp.server.mcpserver import MCPServer

server = MCPServer("Test Server", version="9.9")


@server.tool()
async def echo(text: str = "") -> str:
    return text


@server.tool()
async def large() -> str:
    return "x" * 400000


server.run(transport="stdio")
"""


def _write_registry(directory: Path, servers: dict[str, object]) -> Path:
    path = directory / "mcp-servers.json"
    path.write_text(json.dumps({"servers": servers}), encoding="utf-8")
    return path


def _spec(script: Path) -> dict[str, object]:
    return {
        "command": sys.executable,
        "args": [str(script)],
        "timeout_seconds": 60,
    }


def test_missing_registry_is_empty(tmp_path: Path) -> None:
    registry = MCPClientRegistry(tmp_path / "absent.json")
    assert registry.load() == {}


def test_invalid_registry_is_rejected(tmp_path: Path) -> None:
    path = tmp_path / "mcp-servers.json"
    path.write_text("{not json", encoding="utf-8")
    with pytest.raises(MCPClientError, match="mcp.registry_unreadable"):
        MCPClientRegistry(path).load()


def test_unknown_field_is_rejected(tmp_path: Path) -> None:
    path = _write_registry(tmp_path, {"one": {"command": "x", "surprise": 1}})
    with pytest.raises(MCPClientError, match="mcp.registry_invalid"):
        MCPClientRegistry(path).load()


def test_unknown_server_is_refused(tmp_path: Path) -> None:
    path = _write_registry(tmp_path, {})
    with pytest.raises(MCPClientError, match="mcp.server_unknown"):
        MCPClientRegistry(path).get("absent")


def test_disabled_server_is_refused(tmp_path: Path) -> None:
    path = _write_registry(tmp_path, {"one": {"command": "x", "enabled": False}})
    with pytest.raises(MCPClientError, match="mcp.server_disabled"):
        MCPClientRegistry(path).get("one")


def test_server_without_transport_is_misconfigured(tmp_path: Path) -> None:
    path = _write_registry(tmp_path, {"one": {}})
    with pytest.raises(MCPClientError, match="mcp.server_misconfigured"):
        MCPClientRegistry(path).get("one").transport()


def test_live_handshake_lists_and_calls_tools(tmp_path: Path) -> None:
    script = tmp_path / "server.py"
    script.write_text(SERVER_SCRIPT, encoding="utf-8")
    path = _write_registry(tmp_path, {"test": _spec(script)})
    client = ExternalMCPClient(MCPClientRegistry(path))

    probe = asyncio.run(client.probe("test"))
    assert probe["server_name"] == "Test Server"
    assert probe["server_version"] == "9.9"
    assert probe["tool_count"] == 2

    tools = asyncio.run(client.list_tools("test"))
    assert {tool.name for tool in tools} == {"echo", "large"}

    result = asyncio.run(client.call_tool("test", "echo", {"text": "hello"}))
    assert result["content"] == [{"type": "text", "text": "hello"}]


def test_oversized_result_is_reported_not_returned(tmp_path: Path) -> None:
    script = tmp_path / "server.py"
    script.write_text(SERVER_SCRIPT, encoding="utf-8")
    path = _write_registry(tmp_path, {"test": _spec(script)})
    client = ExternalMCPClient(MCPClientRegistry(path))

    result = asyncio.run(client.call_tool("test", "large", {}))
    assert result["truncated"] is True
    assert result["code"] == "mcp.result_too_large"


def test_unreachable_server_reports_a_stable_code(tmp_path: Path) -> None:
    path = _write_registry(
        tmp_path,
        {"test": {"command": sys.executable, "args": ["-c", "raise SystemExit(3)"]}},
    )
    client = ExternalMCPClient(MCPClientRegistry(path))
    with pytest.raises(MCPClientError) as failure:
        asyncio.run(client.probe("test"))
    assert str(failure.value) in {"mcp.unreachable", "mcp.timeout"}
