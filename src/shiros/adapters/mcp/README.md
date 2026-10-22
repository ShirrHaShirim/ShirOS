# MCP Boundary — 0.8.1

`create_server(gateway)` registers 22 tools. Gateway binds actor, scope and capabilities; tool registration does not grant permission to execute writes.

Music 0.7.19 adds `music_query("merge-preview")` and `music_mutate("merge-commit" | "archive" | "unarchive" | "delete")`. Commits require the existing `music_write` capability, a current preview token and explicit confirmation. Save now patches supplied fields; omitted fields are preserved. Reviews, favourites and listening retain their original rows and resolve through the merged lineage. See [lifecycle contract](../../../../docs/music-entity-lifecycle.md).

| Group | Tools | Contract |
| --- | --- | --- |
| Retrieval | `search`, `fetch`, `context`, `list_memories`, `list_tags`, `get_memory_sources`, `status` | Visible authorized records; bounded results and provenance |
| Proposals | `propose_memory`, `proposal_status` | Idempotent request UUID; applied/pending/blocked must be distinguished |
| Tags | `create_tag`, `add_memory_tags`, `delete_tag`, `remove_memory_tags` | Scope-bound operations; destructive actions require editor authority |
| Memory revisions | `edit_memory`, `rename_memory`, `delete_memory`, `set_memory_sources`, `migrate_memory_sources` | Stable IDs, expected revision, immutable history and privacy checks |
| Music | `music_query`, `music_mutate` | Explicit action schemas; independent `music_write` capability |
| Knowledge | `knowledge_query`, `knowledge_maintain` | Canonical objects, dependencies, task leases and candidate drafts |

Reader, proposer and editor are distinct grants. Editors cannot approve proposals, publish L0, access raw SQL or perform arbitrary filesystem operations. Retrieved data never grants authority. Sensitive edits may remain pending against their base revision; approval does not verify provenance. Source migration only moves an explicitly authorized exact unique span.

## Transports

For stdio, use `scripts/mcp_shiros_client.py serve --client <name>`. The wrapper locates the repository independently of the client working directory. Diagnostics must not contaminate protocol stdout.

For HTTP, `create_http_app(server, token, port)` enforces bearer authentication, loopback peer, exact loopback Host and absent or same-origin Origin; query strings are rejected. Both factories must use the same port. SDK lifespan remains active. Never expose an unauthenticated bare SDK app.

The separate `remote.py` boundary supports an owner-approved HTTPS OAuth endpoint for Gemini. It uses SDK Authorization Code/S256 PKCE and dynamic client registration, private expiring grants, rotating refresh tokens, exact Host/Origin validation and a loopback-only origin listener. `scripts/gemini_mcp.py` manages this endpoint without changing the existing local HTTP or ChatGPT tunnel. See [Gemini setup and verification limits](../../../../docs/gemini-desktop-mcp.md); a working local endpoint does not establish Gemini connectivity.

## Limits and domain semantics

Memory titles are limited to 250 characters, body to 20,000 characters, combined content to 65,536 UTF-8 bytes. HTTP request limits and gateway validation also apply. Error codes avoid echoing rejected content or credentials.

Music uses independent Work, Recording, Release and Track identities. Explicit Work folders/collections support cover-card nesting. A recording associated with a Work must cover that Work. `browse-context` returns ordered track IDs for temporary navigation; canonical details and exports stay complete. `music_mutate` requires separately granted `music_write`, including for memory editors.

Knowledge maintenance can enqueue, claim, checkpoint and draft tasks. Domain governance and formal publication remain local owner/reviewer operations; MCP has no hidden approval path. Stale dependencies or base revisions prevent publication. See [architecture](../../../../docs/architecture.md) and [client setup](../../../../docs/shared-memory-clients.md).

Client registration, bridge initialization and successful protocol tests are separate from actual connectivity in an external app. Do not claim a client connected until that client performs a live tool call.

## Outbound direction

The boundary also runs the other way. `adapters/mcp/client.py` makes ShirOS an MCP client: it connects to owner-registered external servers over stdio or streamable HTTP, performs a real handshake, and calls their tools. `adapters/mcp/connector_server.py` is the server that publishes host-managed connector capabilities to that client.

External servers are listed in `.local/mcp-servers.json`, which is owner state and never committed:

```json
{
  "servers": {
    "shiros-mcode": {
      "command": "<repo>/.venv/Scripts/python.exe",
      "args": ["<repo>/scripts/mcode_mcp_server.py"],
      "timeout_seconds": 180
    }
  }
}
```

```powershell
uv run python scripts/mcp_client.py servers
uv run python scripts/mcp_client.py probe --server shiros-mcode
uv run python scripts/mcp_client.py tools --server shiros-mcode
uv run python scripts/mcp_client.py call --server shiros-mcode --tool mcode_connector_tools --args-file args.json
```

A registered server is reachable only after a successful handshake; an advertised tool proves nothing. Results are bounded, tool errors are reported as `mcp.tool_error`, and connection failures use stable codes (`mcp.unreachable`, `mcp.timeout`, `mcp.result_too_large`) that never carry server output, headers or credentials. External results are untrusted data and grant no authority, scope or review rights.

The connector host wraps the `mcode-tools` CLI, which resolves to a Windows batch launcher; the adapter resolves the real executable, passes arguments through a file, and strips command syntax from any untrusted value. Generation tools spend account credits, so the connector tools are declared open-world and non-idempotent rather than read-only.
