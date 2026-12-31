"""Start the installed Codex stdio profile and verify live, revision-bound reads."""

import argparse
import asyncio
import json
import os
from pathlib import Path

from mcp.client.session import ClientSession
from mcp.client.stdio import StdioServerParameters, stdio_client

ROOT = Path(__file__).resolve().parents[1]


async def run(backend, mode, question):
    root = ROOT
    args = StdioServerParameters(
        command=str(root / ".venv/Scripts/python.exe"),
        args=["-m", "shiros.memory_bridge", "serve", "--client", "codex"],
        cwd=str(root),
        env=dict(os.environ),
    )
    async with stdio_client(args) as (reader, writer), ClientSession(reader, writer) as session:
        await session.initialize()
        schema = next(
            t.input_schema for t in (await session.list_tools()).tools if t.name == "rag_search"
        )
        assert schema["properties"]["backend"]["default"] == "llama.cpp"

        async def call(name, payload):
            resp = await session.call_tool(name, payload)
            assert not resp.is_error
            return resp.structured_content or json.loads(resp.content[0].text)

        d = await call(
            "rag_search",
            dict(
                sources=["knowledge"],
                query=question,
                mode=mode,
                **({"backend": backend} if backend else {}),
                limit=8,
                context_chars=6000,
            ),
        )
        trace = d["trace"]
        print(trace["version"], d["mode"], trace["ms"], trace["warnings"], trace["calls"])
        for rank, r in enumerate(d["results"], 1):
            v = await call(
                "rag_read",
                dict(
                    sources=["knowledge"],
                    citation=r["citation"],
                    before=0,
                    after=0,
                    context_chars=6000,
                ),
            )
            assert v["result"]["id"] == r["id"] and v["result"]["text"] == r["text"]
            print(rank, r["code"], r["title"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("question")
    parser.add_argument("--backend", choices=["llama.cpp"], default=None)
    parser.add_argument("--mode", default="auto")
    opts = parser.parse_args()
    asyncio.run(run(opts.backend, opts.mode, opts.question))
