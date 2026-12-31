"""Actual stdio MCP acceptance; mutations are restricted to a dedicated restored _test DB."""

import argparse
import asyncio
import base64
import io
import json
import os
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]


async def verify(database: str) -> dict[str, Any]:
    if not database.endswith("_test"):
        raise ValueError("Synthetic MCP acceptance requires a dedicated _test DB")
    env = {**os.environ, "SHIROS_DB_NAME": database, "PYTHONUTF8": "1"}
    parameters = StdioServerParameters(
        command=sys.executable,
        args=["scripts/mcp_shiros_client.py", "serve", "--client", "chatgpt"],
        cwd=str(ROOT),
        env=env,
    )
    passed = []
    async with stdio_client(parameters) as (reader, writer):
        async with ClientSession(reader, writer) as session:
            await session.initialize()

            async def call(tool: str, **args: Any) -> dict[str, Any]:
                response = await session.call_tool(tool, args)
                value = response.structured_content
                if value is None:
                    block = response.content[0]
                    assert block.type == "text"
                    value = json.loads(block.text)
                assert not response.is_error and "error" not in value, (
                    tool,
                    args.get("action"),
                    value,
                )
                return dict(value)

            async def mutate(action: str, **payload: Any) -> dict[str, Any]:
                return await call("music_mutate", action=action, payload=payload)

            async def query(action: str, **payload: Any) -> dict[str, Any]:
                return await call("music_query", action=action, payload=payload)

            status = await call("status")
            assert status["music_read"] and status["music_write"]
            assert status["version"] == "0.7.19"
            passed.append("granted_chatgpt_connection_and_version")
            person = (
                await mutate("save", object={"kind": "person", "title": "Synthetic MCP artist"})
            )["item"]
            work = (
                await mutate(
                    "save",
                    object={
                        "kind": "work",
                        "title": "Synthetic MCP work",
                        "aliases": ["Original alias"],
                        "description": "Original description",
                        "work_form": "album",
                    },
                )
            )["item"]
            work = (
                await mutate(
                    "save",
                    id=work["id"],
                    revision=work["revision"],
                    object={"relations": [{"role": "composer", "object_id": person["id"]}]},
                )
            )["item"]
            assert work["work_form"] == "album" and work["aliases"] == ["Original alias"]
            assert work["description"] == "Original description"
            passed.append("save_omission_preserves_fields")
            audio = {
                "kind": "recording",
                "title": "Synthetic MCP duplicate audio",
                "relations": [{"role": "work", "object_id": work["id"]}],
            }
            keep = (await mutate("save", object=audio))["item"]
            old = (await mutate("save", object=audio))["item"]
            release = (
                await mutate(
                    "save",
                    object={
                        "kind": "release",
                        "title": "Synthetic MCP edition",
                        "relations": [{"role": "recording", "object_id": old["id"]}],
                        "tracks": [
                            {
                                "title": "Synthetic MCP track",
                                "position": 1,
                                "relations": [
                                    {"role": "recording", "object_id": old["id"]},
                                    {"role": "work", "object_id": work["id"]},
                                ],
                            }
                        ],
                    },
                )
            )["item"]
            for action, fields in [
                ("review", {"rating": 6, "comment": "Synthetic original personal review"}),
                (
                    "listen",
                    {
                        "started_at": datetime.now(UTC).isoformat(),
                        "source_event_id": "synthetic-mcp-0719-" + old["id"],
                        "actual_seconds": 60,
                    },
                ),
                ("source", {"url": "https://example.org/synthetic-audio", "platform": "synthetic"}),
            ]:
                old = (await query("detail", id=old["id"]))["item"]
                await mutate(action, id=old["id"], revision=old["revision"], **fields)
            image_bytes = io.BytesIO()
            Image.new("RGB", (8, 8), (40, 80, 120)).save(image_bytes, format="PNG")
            old = (await query("detail", id=old["id"]))["item"]
            old = (
                await mutate(
                    "image-upload",
                    id=old["id"],
                    revision=old["revision"],
                    filename="synthetic.png",
                    image_data=base64.b64encode(image_bytes.getvalue()).decode("ascii"),
                    image_source_url="https://example.org/synthetic-image",
                    image_credit="Synthetic colour fixture",
                    image_license="Synthetic test fixture",
                )
            )["item"]
            original_image_id = old["image_id"]
            before = await query("stats")
            plan = await query("merge-preview", id=keep["id"], object_ids=[old["id"]])
            assert not plan["blocking"]
            payload = {
                "id": keep["id"],
                "object_ids": [old["id"]],
                "token": plan["token"],
                "confirm": True,
                "reason": "Synthetic MCP acceptance duplicate identity",
            }
            merged = await mutate("merge-commit", **payload)
            assert merged["merged"] == [old["id"]]
            replay = await mutate("merge-commit", **payload)
            assert replay["duplicate"]
            kept = (await query("detail", id=keep["id"]))["item"]
            assert (
                kept["rating"] == 6
                and kept["reviews"][0]["comment"] == "Synthetic original personal review"
            )
            assert any(row["actual_seconds"] == 60 for row in kept["listening"])
            assert any(
                row["url"] == "https://example.org/synthetic-audio" for row in kept["sources"]
            )
            assert kept["image_id"] == original_image_id
            assert kept["image_info"]["source_url"] == "https://example.org/synthetic-image"
            assert (await query("image-read", id=original_image_id))["data"]
            rated = await query("list", kind="recording", rating_min=6, rating_max=6, limit=100)
            assert keep["id"] in [row["id"] for row in rated["items"]]
            assert next(row["rating"] for row in rated["items"] if row["id"] == keep["id"]) == 6
            assert (await query("stats"))["listening"] == before["listening"]
            edition = (await query("detail", id=release["id"]))["item"]
            assert any(row["object_id"] == keep["id"] for row in edition["relations"])
            track = (await query("detail", id=edition["tracks"][0]["id"]))["item"]
            assert any(row["object_id"] == keep["id"] for row in track["relations"])
            assert (await query("detail", id=old["id"]))["item"]["id"] == keep["id"]
            results = await query(
                "list", kind="recording", query="Synthetic MCP duplicate audio", limit=100
            )
            assert old["id"] not in [item["id"] for item in results["items"]]
            # Favourites belong to Releases in ShirOS. Test the actual domain contract
            # and moving the stable Track ID into a surviving edition over MCP too.
            edition = (
                await mutate(
                    "membership",
                    id=edition["id"],
                    revision=edition["revision"],
                    library="featured",
                    active=True,
                    reason="Synthetic favourite",
                )
            )["item"]
            target_edition = (
                await mutate(
                    "save",
                    object={
                        "kind": "release",
                        "title": "Synthetic MCP edition",
                        "relations": [{"role": "recording", "object_id": keep["id"]}],
                    },
                )
            )["item"]
            release_plan = await query(
                "merge-preview", id=target_edition["id"], object_ids=[edition["id"]]
            )
            assert not release_plan["blocking"]
            release_result = await mutate(
                "merge-commit",
                id=target_edition["id"],
                object_ids=[edition["id"]],
                token=release_plan["token"],
                confirm=True,
                reason="Synthetic MCP same edition with complementary tracklist",
            )
            assert any(row["active"] for row in release_result["item"]["memberships"])
            assert release_result["item"]["tracks"][0]["id"] == track["id"]
            favourites = await query("list", kind="release", view="featured", limit=100)
            assert target_edition["id"] in [row["id"] for row in favourites["items"]]
            passed += [
                "merge_incoming_outgoing_release_track",
                "reviews_sources_memberships_listening_preserved",
                "stats_no_double_count",
                "old_id_redirect",
                "merge_idempotent",
                "list_excludes_merged",
                "image_and_attribution_preserved",
                "list_detail_rating_and_favourite_parity",
            ]
            for action in ["archive", "delete"]:
                item = (
                    await mutate(
                        "save", object={"kind": "person", "title": "Synthetic MCP " + action}
                    )
                )["item"]
                result = await mutate(
                    action,
                    object_ids=[item["id"]],
                    revision=item["revision"],
                    confirm=True,
                    reason="Synthetic MCP lifecycle acceptance",
                )
                assert result.get("archived", result.get("deleted")) == 1
                assert item["id"] not in [
                    r["id"]
                    for r in (await query("list", kind="person", query="Synthetic MCP " + action))[
                        "items"
                    ]
                ]
                if action == "archive":
                    retry = await mutate(
                        "archive",
                        object_ids=[item["id"]],
                        confirm=True,
                        reason="Synthetic MCP lifecycle acceptance",
                    )
                    assert retry["archived"] == 0
                    assert item["id"] in retry["already_archived"]
                    restored = await mutate(
                        "unarchive",
                        object_ids=[item["id"]],
                        confirm=True,
                        reason="Synthetic MCP archive rollback acceptance",
                    )
                    assert restored["restored"] == 1
                    assert (await query("detail", id=item["id"]))["item"]["id"] == item["id"]
                    passed.append("archive_idempotent_and_reversible")
                passed.append(action + "_exposed_and_removed_from_lists")
            return {"database": database, "version": status["version"], "passed": passed}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    result = asyncio.run(verify(args.database))
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False))
