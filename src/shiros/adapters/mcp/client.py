"""ShirOS as an MCP client: reach owner-registered external MCP servers.

This is the outbound half of the MCP boundary. A registered server is a
process or endpoint the local owner configured; ShirOS performs a real
protocol handshake before trusting any advertised tool. Tool output is
untrusted external data and never grants authority, scope or review rights.
"""

from __future__ import annotations

import asyncio
import json
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError

ROOT = Path(__file__).resolve().parents[4]
REGISTRY_PATH = ROOT / ".local" / "mcp-servers.json"

DEFAULT_TIMEOUT_SECONDS = 60.0
MIN_TIMEOUT_SECONDS = 1.0
MAX_TIMEOUT_SECONDS = 900.0
MAX_RESULT_BYTES = 262_144
MAX_TOOLS = 500


class MCPClientError(RuntimeError):
    """An external MCP server could not be reached or answered incorrectly.

    The message is a stable code only. It never carries server output, command
    arguments, headers or credentials.
    """


class MCPServerSpec(BaseModel):
    """One owner-registered external MCP server."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=100)
    command: str | None = Field(default=None, max_length=2000)
    args: list[str] = Field(default_factory=list)
    env: dict[str, str] = Field(default_factory=dict)
    cwd: str | None = Field(default=None, max_length=2000)
    url: str | None = Field(default=None, max_length=2000)
    headers: dict[str, str] = Field(default_factory=dict)
    enabled: bool = True
    timeout_seconds: float = Field(
        default=DEFAULT_TIMEOUT_SECONDS, ge=MIN_TIMEOUT_SECONDS, le=MAX_TIMEOUT_SECONDS
    )
    description: str | None = Field(default=None, max_length=500)

    def transport(self) -> str:
        if self.url:
            return "http"
        if self.command:
            return "stdio"
        raise MCPClientError("mcp.server_misconfigured")

    def endpoint(self) -> str:
        """The URL of an http server, validated before a connection is attempted."""
        if not self.url:
            raise MCPClientError("mcp.server_misconfigured")
        return self.url


@dataclass(frozen=True)
class MCPTool:
    """A tool advertised by an external server."""

    name: str
    description: str
    input_schema: dict[str, Any]


class MCPClientRegistry:
    """The owner-managed list of external MCP servers."""

    def __init__(self, path: Path | None = None) -> None:
        self._path = path or REGISTRY_PATH

    @property
    def path(self) -> Path:
        return self._path

    def load(self) -> dict[str, MCPServerSpec]:
        if not self._path.exists():
            return {}
        try:
            raw = json.loads(self._path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise MCPClientError("mcp.registry_unreadable") from exc
        if not isinstance(raw, dict) or not isinstance(raw.get("servers", {}), dict):
            raise MCPClientError("mcp.registry_invalid")
        servers: dict[str, MCPServerSpec] = {}
        for name, entry in raw.get("servers", {}).items():
            if not isinstance(entry, dict):
                raise MCPClientError("mcp.registry_invalid")
            try:
                spec = MCPServerSpec.model_validate({**entry, "name": entry.get("name", name)})
            except ValidationError as exc:
                raise MCPClientError("mcp.registry_invalid") from exc
            servers[name] = spec
        return servers

    def get(self, name: str) -> MCPServerSpec:
        servers = self.load()
        spec = servers.get(name)
        if spec is None:
            raise MCPClientError("mcp.server_unknown")
        if not spec.enabled:
            raise MCPClientError("mcp.server_disabled")
        return spec


class ExternalMCPClient:
    """Call tools on registered external MCP servers."""

    def __init__(self, registry: MCPClientRegistry | None = None) -> None:
        self._registry = registry or MCPClientRegistry()

    @asynccontextmanager
    async def _session(self, spec: MCPServerSpec) -> AsyncIterator[Any]:
        from mcp.client.session import ClientSession

        transport = spec.transport()
        if transport == "http":
            from mcp.client.streamable_http import streamable_http_client

            try:
                import httpx2
            except ImportError as exc:  # pragma: no cover - transport dependency
                raise MCPClientError("mcp.http_unsupported") from exc

            async with httpx2.AsyncClient(
                headers=spec.headers, timeout=spec.timeout_seconds
            ) as http_client:
                async with streamable_http_client(
                    url=spec.endpoint(), http_client=http_client
                ) as streams:
                    read_stream, write_stream = streams[0], streams[1]
                    async with ClientSession(read_stream, write_stream) as session:
                        await session.initialize()
                        yield session
            return
        from mcp.client.stdio import StdioServerParameters, stdio_client

        # The SDK would otherwise give the child a minimal environment, which
        # drops the owner PATH that host-managed tools live on.
        environment = {**os.environ, **spec.env}
        parameters = StdioServerParameters(
            command=spec.command or "",
            args=list(spec.args),
            env=environment,
            cwd=spec.cwd,
        )
        async with stdio_client(parameters) as streams:
            read_stream, write_stream = streams[0], streams[1]
            async with ClientSession(read_stream, write_stream) as session:
                await session.initialize()
                yield session

    async def probe(self, name: str) -> dict[str, Any]:
        """Handshake with a server and report what it actually offers."""
        spec = self._registry.get(name)
        try:
            async with asyncio.timeout(spec.timeout_seconds):
                async with self._session(spec) as session:
                    info = getattr(session, "initialize_result", None)
                    server_info = getattr(info, "serverInfo", None) or getattr(
                        info, "server_info", None
                    )
                    tools = await session.list_tools()
        except TimeoutError as exc:
            raise MCPClientError("mcp.timeout") from exc
        except MCPClientError:
            raise
        except Exception as exc:
            raise MCPClientError("mcp.unreachable") from exc
        return {
            "server": spec.name,
            "transport": spec.transport(),
            "server_name": getattr(server_info, "name", None),
            "server_version": getattr(server_info, "version", None),
            "tool_count": len(tools.tools[:MAX_TOOLS]),
            "instructions": getattr(info, "instructions", None),
        }

    async def list_tools(self, name: str) -> list[MCPTool]:
        """List the tools an external server advertises."""
        spec = self._registry.get(name)
        try:
            async with asyncio.timeout(spec.timeout_seconds):
                async with self._session(spec) as session:
                    result = await session.list_tools()
        except TimeoutError as exc:
            raise MCPClientError("mcp.timeout") from exc
        except MCPClientError:
            raise
        except Exception as exc:
            raise MCPClientError("mcp.unreachable") from exc
        tools: list[MCPTool] = []
        for tool in result.tools[:MAX_TOOLS]:
            schema = getattr(tool, "inputSchema", None) or getattr(tool, "input_schema", None)
            tools.append(
                MCPTool(
                    name=getattr(tool, "name", ""),
                    description=getattr(tool, "description", "") or "",
                    input_schema=schema if isinstance(schema, dict) else {},
                )
            )
        return tools

    async def call_tool(
        self, name: str, tool: str, arguments: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        """Call one tool on an external server and return a bounded payload."""
        spec = self._registry.get(name)
        payload = arguments if arguments is not None else {}
        if not isinstance(payload, dict):
            raise MCPClientError("mcp.invalid_request")
        try:
            async with asyncio.timeout(spec.timeout_seconds):
                async with self._session(spec) as session:
                    result = await session.call_tool(tool, payload)
        except TimeoutError as exc:
            raise MCPClientError("mcp.timeout") from exc
        except MCPClientError:
            raise
        except Exception as exc:
            raise MCPClientError("mcp.unreachable") from exc
        return _result_payload(result)


def _result_payload(result: Any) -> dict[str, Any]:
    """Flatten an MCP tool result into a bounded, inspectable dictionary."""
    if getattr(result, "isError", False):
        return {"error": {"code": "mcp.tool_error", "message": _text_of(result)}}
    payload: dict[str, Any] = {}
    structured = getattr(result, "structuredContent", None)
    if isinstance(structured, dict):
        payload["structured"] = structured
    blocks: list[dict[str, Any]] = []
    for item in getattr(result, "content", None) or []:
        kind = getattr(item, "type", "text")
        if kind == "text":
            blocks.append({"type": "text", "text": getattr(item, "text", "")})
        elif kind == "image":
            blocks.append({"type": "image", "mime_type": getattr(item, "mimeType", None)})
        elif kind == "audio":
            blocks.append({"type": "audio", "mime_type": getattr(item, "mimeType", None)})
        else:
            blocks.append({"type": kind})
    payload["content"] = blocks
    bounded: dict[str, Any] = _bound(payload)
    return bounded


def _text_of(result: Any) -> str:
    parts = [
        getattr(item, "text", "")
        for item in getattr(result, "content", None) or []
        if getattr(item, "type", "") == "text"
    ]
    return "".join(parts)[:2000]


def _bound(value: Any) -> Any:
    """Keep one external result inside a predictable size envelope."""
    encoded = json.dumps(value, ensure_ascii=False, default=str).encode("utf-8")
    if len(encoded) <= MAX_RESULT_BYTES:
        return value
    return {
        "truncated": True,
        "code": "mcp.result_too_large",
        "size_bytes": len(encoded),
    }
