"""Read-only protocol smoke against synthetic demo; no credentials in output."""

import argparse
import asyncio
import json
import sys
import tomllib
from pathlib import Path

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

ROOT = Path(__file__).resolve().parents[1]
VERSION = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["project"]["version"]
TOOLS = {
    "list_files",
    "read_file",
    "write_file",
    "file_versions",
    "finance_query",
    "finance_mutate",
    "art_query",
    "art_mutate",
    "music_query",
    "music_mutate",
    "knowledge_query",
    "knowledge_maintain",
    "search",
    "rag_search",
    "rag_read",
    "fetch",
    "context",
    "status",
    "propose_memory",
    "create_ai_diary",
    "proposal_status",
    "list_tags",
    "create_tag",
    "add_memory_tags",
    "edit_memory",
    "delete_memory",
    "delete_tag",
    "remove_memory_tags",
    "list_memories",
    "rename_memory",
    "get_memory_sources",
    "set_memory_sources",
    "migrate_memory_sources",
    "set_evidence_level",
}
READ_ONLY = {
    "list_files",
    "read_file",
    "file_versions",
    "finance_query",
    "art_query",
    "knowledge_query",
    "music_query",
    "search",
    "rag_search",
    "rag_read",
    "fetch",
    "context",
    "status",
    "proposal_status",
    "list_tags",
    "list_memories",
    "get_memory_sources",
}
DESTRUCTIVE = {
    "art_mutate",
    "music_mutate",
    "edit_memory",
    "delete_memory",
    "delete_tag",
    "remove_memory_tags",
    "rename_memory",
    "set_memory_sources",
    "migrate_memory_sources",
    "set_evidence_level",
}


async def main() -> None:
    parser = argparse.ArgumentParser(description="ShirOS MCP protocol smoke")
    parser.add_argument("--client", default="codex")
    arguments = parser.parse_args()
    parameters = StdioServerParameters(
        command=sys.executable,
        args=["-m", "shiros.memory_bridge", "serve", "--client", arguments.client],
        cwd=str(ROOT),
    )
    async with stdio_client(parameters) as (reader, writer):
        async with ClientSession(reader, writer) as session:
            await session.initialize()
            listing = await session.list_tools()
            assert TOOLS <= {tool.name for tool in listing.tools}
            for tool in listing.tools:
                if tool.name not in TOOLS:
                    continue
                assert tool.annotations
                assert tool.annotations.read_only_hint == (tool.name in READ_ONLY)
                assert tool.annotations.destructive_hint == (tool.name in DESTRUCTIVE)
            for name, tool_arguments in (
                ("status", {}),
                ("list_files", {"limit": 2}),
                ("finance_query", {"action": "overview", "payload": {"limit": 2}}),
                ("knowledge_query", {"action": "domains", "payload": {}}),
                ("music_query", {"action": "list", "payload": {"limit": 2}}),
                ("list_tags", {}),
                ("list_memories", {"limit": 2}),
                ("search", {"query": "Synthetic", "limit": 2}),
                ("rag_search", {"query": "Synthetic", "limit": 1, "context_chars": 600}),
                ("context", {"task": "Synthetic reading notes", "budget": 2000}),
            ):
                result = await session.call_tool(name, tool_arguments)
                assert not result.is_error, name
                payload = result.structured_content
                if payload is None:
                    block = result.content[0]
                    assert block.type == "text"
                    payload = json.loads(block.text)
                assert "error" not in payload, name
                if name == "rag_search" and payload["results"]:
                    hit = payload["results"][0]
                    read = await session.call_tool(
                        "rag_read", {"citation": hit["citation"], "before": 0, "after": 0}
                    )
                    assert not read.is_error and read.structured_content
                    passage = read.structured_content["result"]
                    assert passage["id"] == hit["id"] and passage["text"]
                if name == "status":
                    assert payload["version"] == VERSION
    print("MCP discovery, memory search, passage retrieval and bounded context passed.")


if __name__ == "__main__":
    asyncio.run(main())
