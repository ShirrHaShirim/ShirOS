"""Inspect and call external MCP servers registered for ShirOS.

Commands:
    servers                      list the registered servers
    probe --server NAME          perform a real handshake and report the server
    tools --server NAME          list the tools the server advertises
    call --server NAME --tool T  call one tool and print the bounded result
"""

import argparse
import asyncio
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _print(payload: object) -> None:
    print(json.dumps(payload, ensure_ascii=False, indent=2, default=str))


async def _run(args: argparse.Namespace, arguments: dict[str, object]) -> None:
    from shiros.adapters.mcp.client import ExternalMCPClient, MCPClientError, MCPClientRegistry

    registry = MCPClientRegistry()
    if args.command == "servers":
        servers = registry.load()
        _print(
            {
                "registry": str(registry.path),
                "servers": [
                    {
                        "name": spec.name,
                        "transport": spec.transport(),
                        "enabled": spec.enabled,
                        "description": spec.description,
                    }
                    for spec in servers.values()
                ],
            }
        )
        return

    client = ExternalMCPClient(registry)
    try:
        if args.command == "probe":
            _print(await client.probe(args.server))
        elif args.command == "tools":
            tools = await client.list_tools(args.server)
            _print(
                [
                    {
                        "name": tool.name,
                        "description": tool.description,
                        "input_schema": tool.input_schema,
                    }
                    for tool in tools
                ]
            )
        elif args.command == "call":
            _print(await client.call_tool(args.server, args.tool, arguments))
    except MCPClientError as exc:
        print(f"MCP client failed: {exc}", file=sys.stderr)
        raise SystemExit(1) from None


def main() -> None:
    parser = argparse.ArgumentParser(description="ShirOS external MCP client")
    subparsers = parser.add_subparsers(dest="command", required=True)

    subparsers.add_parser("servers", help="list registered external MCP servers")

    probe = subparsers.add_parser("probe", help="handshake with one server")
    probe.add_argument("--server", required=True)

    tools = subparsers.add_parser("tools", help="list the tools of one server")
    tools.add_argument("--server", required=True)

    call = subparsers.add_parser("call", help="call one tool on one server")
    call.add_argument("--server", required=True)
    call.add_argument("--tool", required=True)
    call.add_argument("--args", dest="args")
    call.add_argument("--args-file", dest="args_file")

    args = parser.parse_args()
    arguments: dict[str, object] = {}
    if args.command == "call":
        if args.args:
            arguments = json.loads(args.args)
        elif args.args_file:
            arguments = json.loads(Path(args.args_file).read_text(encoding="utf-8"))
    os.chdir(ROOT)
    sys.path.insert(0, str(ROOT / "src"))
    asyncio.run(_run(args, arguments))


if __name__ == "__main__":
    main()
