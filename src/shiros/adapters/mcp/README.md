# MCP Boundary — 0.10.1

`create_server(gateway)` registers the Agent tools below. Gateway binds actor, scope and capabilities; tool registration does not grant permission to execute writes.

Music 0.7.19 adds `music_query("merge-preview")` and `music_mutate("merge-commit" | "archive" | "unarchive" | "delete")`. Commits require the existing `music_write` capability, a current preview token and explicit confirmation. Save now patches supplied fields; omitted fields are preserved. Reviews, favourites and listening retain their original rows and resolve through the merged lineage. See [lifecycle contract](../../../../docs/music-entity-lifecycle.md).

| Group | Tools | Contract |
| --- | --- | --- |
| Passage retrieval | `rag_search`, `rag_read` | Academic cards and ordinary memory, revision-bound citations with original offsets |
| Retrieval | `search`, `fetch`, `context`, `list_memories`, `list_tags`, `get_memory_sources`, `status` | Visible authorized records; bounded results and provenance |
| Proposals | `propose_memory`, `proposal_status` | Idempotent request UUID; applied/pending/blocked must be distinguished |
| Tags | `create_tag`, `add_memory_tags`, `delete_tag`, `remove_memory_tags` | Scope-bound operations; destructive actions require editor authority |
| Memory revisions | `edit_memory`, `rename_memory`, `delete_memory`, `set_memory_sources`, `migrate_memory_sources` | Stable IDs, expected revision, immutable history and privacy checks |
| Evidence | `set_evidence_level` | Explicit user request; expected revision; E5 requires `confirm=true`; append-only evidence event and audit |
| Files | `list_files`, `read_file`, `write_file`, `file_versions` | Canonical library only; independent `file_write`; expected revision or SHA256 for edits; immutable version history |
| Personal finance | `finance_query`, `finance_mutate` | Independent `finance_write`; decimal amounts, per-currency balances, revision checks, audited corrections and idempotent request UUIDs |
| Music | `music_query`, `music_mutate` | Explicit action schemas; independent `music_write` capability |
| Art | `art_query`, `art_mutate` | Literature, film and visual-art objects; independent `art_write` capability |
| Knowledge | `knowledge_query`, `knowledge_maintain` | Canonical objects, dependencies, task leases and candidate drafts |

Use `rag_search(query="…", sources=["knowledge"], context_chars=8000)` for an academic question. Omit `sources` to search both corpora. Each result includes the matching text and a citation. Pass the citation to `rag_read` with `before` and `after` to expand the surrounding proof or argument. `context_chars` can be raised to 48000. Clients with a cached tool list can use `kb_query("retrieve", {"query":"…"})` and `kb_query("read_passage", {"citation":"…"})`. The KB aliases default to academic cards. Specify `sources` in both alias calls when reading memory. Ordinary memory's word-based `search` also returns matching passages, and `fetch` still reads its full document.

Synthesis history: default knowledge queries suppress stale bodies. An explicit historical read uses `knowledge_query("versions", {"id":"<head UUID>","include_stale":true,"offset":0,"limit":20})`. Each version includes `stale` and `body_status`; historical prose is not current evidence. This opt-in is restricted to a targeted versions read and does not bypass revoked or inaccessible dependencies. The authenticated local owner UI displays published history with stale labels.

Reader, proposer and editor are distinct grants. Editors cannot approve proposals, access raw SQL or perform arbitrary filesystem operations. For L1/L0 synthesis, an editor can submit a draft. The service publishes it in automatic mode. In manual mode, the draft awaits local review and L0 publication requires an administrator's confirmation. Retrieved data never grants authority. Sensitive edits may remain pending against their base revision; approval does not verify provenance. Source migration only moves an explicitly authorized exact unique span.

Evidence re-grading requires `memory_edit`, a current revision and an explicit user request. E5 additionally requires `confirm=true`; every change appends an immutable evidence event and audit row. It never changes body, sources, tags or the memory revision. Proposal grants keep their own client ceiling and remain separate from this delegated path.

File evidence uses `shiros://file/<id>/v/<revision>` returned by `read_file`. Exact user attachment copies use `write_file(origin="user_file", source_locator="<original reference>")`; generated analysis defaults to `model_generated` and cannot promote itself to E3. The proposal stores the resolved file revision and SHA256. Editing keeps the file ID and preserves prior bytes for `read_file(revision=...)`.

The Personal workspace is separate from memories. Finance supports user-created accounts from Visa, Mastercard, UnionPay and wallet templates, twelve currencies, opening balances, dated income/expense/transfer entries, and CSV export. Currency totals remain separate; transfers between same-currency accounts do not count as income or expense.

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
