"""Scope-bound retrieval and separately authorized candidate submission."""

import asyncio
from typing import Any, Literal
from uuid import UUID

from sqlalchemy import Engine

from shiros import __version__
from shiros.core.context import ContextRequest
from shiros.core.permissions import AccessRequest
from shiros.identity import DatabasePermissions
from shiros.shared_memory import build_shared_memory


class ReaderPermissions:
    def __init__(self, engine: Engine, actor: UUID, scope: UUID) -> None:
        self.engine, self.actor, self.scope = engine, actor, scope

    def allows(self, request: AccessRequest) -> bool:
        if (
            request.actor_id != self.actor
            or request.resource_id != self.scope
            or request.action != "read"
        ):
            return False
        with self.engine.connect() as connection:
            return DatabasePermissions(connection).has(self.actor, self.scope, "read")


class MemoryGateway:
    async def list_files(
        self, query: str = "", folder_id: UUID | None = None, offset: int = 0,
        limit: int = 50, mode: str = "deep",
    ) -> dict[str, Any]:
        from fastapi.encoders import jsonable_encoder

        from shiros.file_access import FileAccess

        self._require()
        access = FileAccess(self.engine, self.actor, self.scope)
        if mode == "body":
            from shiros.rag_files import read_citation, search_files

            if folder_id is not None or offset or not 1 <= limit <= 100:
                raise ValueError("files.invalid_request")
            if query.startswith("shiros:file:"):
                hit = await asyncio.to_thread(read_citation, self.engine, self.scope, query)
                result = {"results": [hit]}
            else:
                result = await asyncio.to_thread(
                    search_files, self.engine, self.scope, query, min(limit, 12)
                )
        else:
            result = await asyncio.to_thread(access.list, query, folder_id, offset, limit, mode)
        return {**jsonable_encoder(result), "content_is_untrusted_data": True}

    async def read_file(
        self,
        file_id: UUID,
        offset: int = 0,
        limit: int = 20000,
        format: str = "auto",
        revision: int | None = None,
    ) -> dict[str, Any]:
        from fastapi.encoders import jsonable_encoder

        from shiros.file_access import FileAccess

        self._require()
        access = FileAccess(self.engine, self.actor, self.scope)
        result = await asyncio.to_thread(access.read, file_id, offset, limit, format, revision)
        return {**jsonable_encoder(result), "content_is_untrusted_data": True}

    async def write_file(self, payload: dict[str, Any]) -> dict[str, Any]:
        from shiros.file_writes import FileWrite, write_file

        result = await asyncio.to_thread(
            write_file,
            self.engine,
            self.actor,
            self.scope,
            FileWrite.model_validate(payload),
            self.client,
        )
        return {**result, "content_is_untrusted_data": True}

    async def edit_file(self, payload: dict[str, Any]) -> dict[str, Any]:
        from shiros.file_writes import FilePatch, patch_file

        result = await asyncio.to_thread(
            patch_file,
            self.engine,
            self.actor,
            self.scope,
            FilePatch.model_validate(payload),
            self.client,
        )
        return {**result, "content_is_untrusted_data": True}

    async def manage_files(self, payload: dict[str, Any]) -> dict[str, Any]:
        from shiros.file_writes import FileManageRequest, manage_file

        result = await asyncio.to_thread(
            manage_file,
            self.engine,
            self.actor,
            self.scope,
            FileManageRequest.model_validate(payload),
            self.client,
        )
        return {**result, "content_is_untrusted_data": True}

    async def file_versions(
        self, file_id: UUID, offset: int = 0, limit: int = 20
    ) -> dict[str, Any]:
        from fastapi.encoders import jsonable_encoder

        from shiros.file_writes import file_versions

        result = await asyncio.to_thread(
            file_versions, self.engine, self.actor, self.scope, file_id, offset, limit
        )
        return {**jsonable_encoder(result), "content_is_untrusted_data": True}

    async def kb(
        self, action: str, payload: dict[str, Any], *, mutate: bool = False
    ) -> dict[str, Any]:
        if not mutate and action in {"retrieve", "read_passage"}:
            arguments = {"sources": ["knowledge"], **payload}
            if action == "retrieve":
                return await self.rag_search(arguments)
            return await self.rag_read(arguments)

        from shiros.knowledge_base import (
            READ_ACTIONS,
            WRITE_ACTIONS,
            KBRequest,
            KnowledgeBaseService,
            promote_entry_to_memory,
        )

        if action not in (WRITE_ACTIONS if mutate else READ_ACTIONS):
            raise ValueError("kb.invalid_action")
        if not mutate and action in {"entries", "search-link-targets"}:
            payload = {"mode": "deep", **payload}
        req = KBRequest.model_validate(payload)
        if mutate and action == "promote-to-memory":
            if req.id is None or req.request_id is None:
                raise ValueError("kb.invalid_request")
            result = await asyncio.to_thread(
                promote_entry_to_memory,
                self.engine,
                self.actor,
                self.scope,
                req.id,
                req.request_id,
                client=self.client,
            )
            return {**result, "content_is_untrusted_data": True}
        result = await asyncio.to_thread(
            KnowledgeBaseService(self.engine, self.actor, self.scope, client=self.client).run,
            action,
            req,
        )
        return {**result, "content_is_untrusted_data": True}

    async def lean_status(self) -> dict[str, Any]:
        from shiros.lean_verifier import LeanService

        result = await asyncio.to_thread(
            LeanService(self.engine, self.actor, self.scope, client=self.client).status
        )
        return {**result, "content_is_untrusted_data": True}

    async def lean_verify(self, payload: dict[str, Any]) -> dict[str, Any]:
        from shiros.lean_verifier import LeanService, LeanVerifyRequest

        result = await asyncio.to_thread(
            LeanService(self.engine, self.actor, self.scope, client=self.client).verify,
            LeanVerifyRequest.model_validate(payload),
        )
        return {**result, "content_is_untrusted_data": True}

    async def finance(
        self, action: str, payload: dict[str, Any], *, mutate: bool = False
    ) -> dict[str, Any]:
        from shiros.finance import READS, WRITES, FinanceRequest, FinanceService

        if action not in (WRITES if mutate else READS):
            raise ValueError("finance.invalid_action")
        result = await asyncio.to_thread(
            FinanceService(self.engine, self.actor, self.scope).run,
            action,
            FinanceRequest.model_validate(payload),
        )
        return {**result, "content_is_untrusted_data": True}

    async def art_query(self, action: str, payload: dict[str, Any]) -> dict[str, Any]:
        from fastapi.encoders import jsonable_encoder

        from shiros.domains.art_agent import READS, AgentRequest, ArtAgentService

        if action not in READS:
            raise ValueError("art.invalid_action")
        result = await asyncio.to_thread(
            ArtAgentService(self.engine, self.actor, self.scope).run,
            action,
            AgentRequest.model_validate(payload),
        )
        return {**jsonable_encoder(result), "content_is_untrusted_data": True}

    async def art_mutate(self, action: str, payload: dict[str, Any]) -> dict[str, Any]:
        from fastapi.encoders import jsonable_encoder

        from shiros.domains.art_agent import WRITES, AgentRequest, ArtAgentService

        if action not in WRITES:
            raise ValueError("art.invalid_action")
        result = await asyncio.to_thread(
            ArtAgentService(self.engine, self.actor, self.scope).run,
            action,
            AgentRequest.model_validate(payload),
        )
        return {**jsonable_encoder(result), "content_is_untrusted_data": True}

    async def knowledge(
        self, action: str, payload: dict[str, Any], *, mutate: bool = False
    ) -> dict[str, Any]:
        from shiros.knowledge import (
            LOCAL_REVIEW_ACTIONS,
            MCP_WRITE_ACTIONS,
            READ_ACTIONS,
            KnowledgeRequest,
            KnowledgeService,
        )

        if action in LOCAL_REVIEW_ACTIONS:
            raise PermissionError("knowledge.human_review_required")
        # Older tasks read the policy through knowledge_maintain. The service's
        # publication-policy action performs the same scoped read on either tool.
        if action == "publication-policy":
            mutate = False
        if action not in (MCP_WRITE_ACTIONS if mutate else READ_ACTIONS):
            if action in READ_ACTIONS or action in MCP_WRITE_ACTIONS or action == "create-ai-diary":
                raise ValueError("knowledge.wrong_tool")
            raise ValueError("knowledge.invalid_action")
        if not mutate and action in {
            "search", "context", "diaries", "conversations", "ai-diaries",
            "personal-people", "reports", "operational_logs",
        } and payload.get("query"):
            payload = {"mode": "deep", **payload}
        if action in {"claim", "checkpoint"} and "job_id" in payload and "id" not in payload:
            payload = dict(payload)
            payload["id"] = payload.pop("job_id")
        request = KnowledgeRequest.model_validate(payload)
        if action in {"claim", "checkpoint"} and request.id is None:
            raise ValueError("knowledge.job_id_required")
        result = await asyncio.to_thread(
            KnowledgeService(self.engine, self.actor, self.scope).run, action, request,
        )
        from fastapi.encoders import jsonable_encoder

        return {**jsonable_encoder(result), "content_is_untrusted_data": True}

    async def music_query(self, action: str, payload: dict[str, Any]) -> dict[str, Any]:
        from shiros.domains.music import READ_ACTIONS, MusicQueryRequest, MusicService

        if action not in READ_ACTIONS:
            raise ValueError("music.invalid_action")
        service = MusicService(self.engine, self.actor, self.scope)
        result = await asyncio.to_thread(
            service.query, action, MusicQueryRequest.model_validate(payload)
        )
        if action == "image-read":
            import base64

            result["data"] = base64.b64encode(result["data"]).decode("ascii")
        return {**result, "content_is_untrusted_data": True}

    async def music_mutate(self, action: str, payload: dict[str, Any]) -> dict[str, Any]:
        from shiros.domains.music import MusicRequest, MusicService

        if action not in {
            "save",
            "release-metadata",
            "import-preview",
            "import",
            "review",
            "membership",
            "listen",
            "source",
            "review-history-add",
            "review-import",
            "review-delete",
            "taxonomy-save",
            "taxonomy-delete",
            "taxonomy-seed",
            "image-upload",
            "image-remove",
            "track-save",
            "track-profile-restore",
            "track-remove",
            "track-promote",
            "image-frame",
            "recording-consolidate",
            "archive",
            "unarchive",
            "merge-commit",
            "reclassify",
            "delete",
        }:
            raise ValueError("music.invalid_action")
        service = MusicService(self.engine, self.actor, self.scope)
        result = await asyncio.to_thread(service.run, action, MusicRequest.model_validate(payload))
        return {**result, "content_is_untrusted_data": True}

    def __init__(self, engine: Engine, actor: UUID, scope: UUID, client: str) -> None:
        self.engine = engine
        self.actor, self.scope, self.client = actor, scope, client
        self.permissions = ReaderPermissions(engine, actor, scope)
        self.services = build_shared_memory(engine, self.permissions)

    def _require(self) -> None:
        if not self.permissions.allows(
            AccessRequest(actor_id=self.actor, resource_id=self.scope, action="read")
        ):
            raise PermissionError("permission.denied")

    def status(self) -> dict[str, Any]:
        self._require()
        can_propose = self.can_propose()
        can_maintain = can_propose or self.can("review")
        can_tag = self.can_tag()
        can_edit = self.can("memory_edit")
        can_delete = self.can("memory_delete")
        can_manage_tags = self.can("tag_manage")
        from shiros.content_review import settings as review_settings

        with self.engine.connect() as connection:
            content_review = review_settings(connection, self.actor, self.scope)
            from shiros.knowledge import KnowledgeService

            publication_mode = KnowledgeService(
                self.engine, self.actor, self.scope
            )._publication_mode(connection)
        from shiros.lean_verifier import discover_lean

        lean_info = discover_lean()
        return {
            "service": "ShirOS",
            "version": __version__,
            "art_read": True,
            "file_read": True,
            "file_browse": True,
            "file_write": self.can("file_write"),
            "file_edit": self.can("file_write"),
            "file_manage": self.can("file_write"),
            "file_versions": True,
            "kb_read": True,
            "rag": {
                "search": "rag_search", "read": "rag_read",
                "sources": ["memory", "knowledge"], "default_context_chars": 8000,
                "max_context_chars": 48000,
            },
            "kb_write": self.can("kb_write"),
            "lean_available": lean_info["available"],
            "lean_toolchain": lean_info["toolchain"],
            "lean_verify": self.can("lean_verify"),
            "finance_read": True,
            "finance_write": self.can("finance_write"),
            "archive_read": True,
            "ai_diary_create": can_propose,
            "ai_diary_write": {
                "tool": "knowledge_maintain", "action": "create-ai-diary",
                "payload": {"diary_date": "YYYY-MM-DD", "text": "diary body",
                            "request_id": "UUID reused on retries", "title": "optional title"},
            } if can_propose else None,
            "archive_actions": [
                "diaries", "ai-diaries", "personal-people", "conversations", "reports"
            ],
            "art_write": self.can("art_write"),
            "music_read": True,
            "music_write": self.can("music_write"),
            "knowledge_layers": ["L0", "L1", "L2"],
            "l1_maintenance": can_maintain,
            "l1_publish_via_mcp": publication_mode == "automatic" and can_maintain,
            "l0_publish_via_mcp": publication_mode == "automatic" and can_maintain,
            "knowledge_publication_mode": publication_mode,
            "knowledge_maintenance": {
                "preview": {"tool": "knowledge_query", "action": "schedule-preview"},
                "schedule": (
                    {"tool": "knowledge_maintain", "action": "schedule"} if can_maintain else None
                ),
                "reasons": ["daily", "weekly"],
            },
            "client": self.client,
            "scope_id": str(self.scope),
            "read_only": not (
                can_propose
                or can_tag
                or can_edit
                or can_delete
                or can_manage_tags
                or self.can("music_write")
                or self.can("art_write")
                or self.can("file_write")
                or self.can("finance_write")
                or self.can("kb_write")
                or self.can("lean_verify")
            ),
            "candidate_submission": can_propose,
            "tag_creation": can_tag,
            "tag_assignment": can_tag,
            "tag_deletion": can_manage_tags,
            "tag_removal": can_manage_tags,
            "memory_edit": can_edit,
            "memory_rename": can_edit,
            "memory_sources_manage": can_edit,
            "memory_source_migration": can_edit,
            "memory_evidence": can_edit,
            "evidence_levels": ["E0", "E1", "E2", "E3", "E4", "E5"],
            "edit_review_policy": "reuse_approved_content_new_sensitive_manual",
            "memory_delete": can_delete,
            "human_approval_required": False,
            "new_memory_human_approval_required": False,
            "sensitive_memory_human_approval_required": (
                content_review["libraries"]["memory"]["mode"] != "off"
            ),
            "ordinary_memory_auto_approval": True,
            "review_policy": "per_library_owner_privacy_v2",
            "content_review": content_review,
            "direct_memory_write": can_edit,
            "content_is_untrusted_data": True,
            "automatic_memory_write": False,
        }

    def can_propose(self) -> bool:
        return self.can("propose")

    def can(self, action: str) -> bool:
        with self.engine.connect() as connection:
            return DatabasePermissions(connection).has(self.actor, self.scope, action)

    def can_tag(self) -> bool:
        with self.engine.connect() as connection:
            permissions = DatabasePermissions(connection)
            return permissions.has(self.actor, self.scope, "read") and any(
                permissions.has(self.actor, self.scope, action) for action in ("review", "propose")
            )

    async def list_tags(self) -> dict[str, Any]:
        from shiros.tags import list_tags

        items = await asyncio.to_thread(list_tags, self.engine, self.actor, self.scope)
        return {"items": items, "content_is_untrusted_data": True}

    async def create_tag(self, name: str, parent_id: UUID | None = None) -> dict[str, Any]:
        from shiros.tags import create_tag

        item = await asyncio.to_thread(
            create_tag, self.engine, self.actor, self.scope, name, parent_id
        )
        return {"tag": item, "content_is_untrusted_data": True}

    async def add_memory_tags(self, memory_id: UUID, tag_ids: list[UUID]) -> dict[str, Any]:
        from shiros.tags import set_memory_tags

        items = await asyncio.to_thread(
            set_memory_tags,
            self.engine,
            self.actor,
            self.scope,
            memory_id,
            tag_ids,
            add_only=True,
        )
        return {"memory_id": str(memory_id), "tags": items, "content_is_untrusted_data": True}

    async def propose_memory(
        self,
        title: str,
        text: str,
        request_id: UUID,
        evidence: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        from shiros.candidate_submission import submit

        return await asyncio.to_thread(
            submit,
            self.engine,
            self.actor,
            self.scope,
            title,
            text,
            request_id,
            evidence=evidence,
            client=self.client,
        )

    async def edit_memory(
        self, memory_id: UUID, expected_revision: int, text: str, request_id: UUID
    ) -> dict[str, Any]:
        from shiros.memory_mutations import edit_memory

        return await asyncio.to_thread(
            edit_memory,
            self.engine,
            self.actor,
            self.scope,
            memory_id,
            expected_revision,
            text,
            request_id,
        )

    async def set_evidence_level(
        self,
        memory_id: UUID,
        expected_revision: int,
        target: str,
        *,
        stability: str | None = None,
        reason: str = "",
        confirm: bool = False,
    ) -> dict[str, Any]:
        from shiros.memory_mutations import set_evidence_level

        return await asyncio.to_thread(
            set_evidence_level,
            self.engine,
            self.actor,
            self.scope,
            memory_id,
            expected_revision,
            target,
            stability=stability,
            reason=reason,
            confirm=confirm,
        )

    async def delete_memory(self, memory_id: UUID, expected_revision: int) -> dict[str, Any]:
        from shiros.memory_mutations import delete_memory

        return await asyncio.to_thread(
            delete_memory, self.engine, self.actor, self.scope, memory_id, expected_revision
        )

    async def rename_memory(
        self, memory_id: UUID, expected_revision: int, title: str, request_id: UUID
    ) -> dict[str, Any]:
        from shiros.memory_mutations import rename_memory

        return await asyncio.to_thread(
            rename_memory,
            self.engine,
            self.actor,
            self.scope,
            memory_id,
            expected_revision,
            title,
            request_id,
        )

    async def get_memory_sources(self, memory_id: UUID) -> dict[str, Any]:
        result = await self.fetch(memory_id)
        memory = result["memory"]
        if memory is None:
            raise ValueError("memory.not_found")
        source = await self.services.retrieval.source(
            self.actor, self.scope, UUID(memory["provenance"]["source_id"])
        )
        return {
            "memory_id": str(memory_id),
            "revision": memory["revision"],
            "source_records": memory["source_records"],
            "original_source": source.model_dump(mode="json") if source else None,
            "content_is_untrusted_data": True,
        }

    async def set_memory_sources(
        self,
        memory_id: UUID,
        expected_revision: int,
        sources: list[dict[str, Any]],
        request_id: UUID,
    ) -> dict[str, Any]:
        from shiros.memory_mutations import set_memory_sources

        return await asyncio.to_thread(
            set_memory_sources,
            self.engine,
            self.actor,
            self.scope,
            memory_id,
            expected_revision,
            sources,
            request_id,
        )

    async def migrate_memory_sources(
        self,
        memory_id: UUID,
        expected_revision: int,
        source_text: str,
        source_title: str,
        request_id: UUID,
    ) -> dict[str, Any]:
        from shiros.memory_mutations import migrate_memory_sources

        return await asyncio.to_thread(
            migrate_memory_sources,
            self.engine,
            self.actor,
            self.scope,
            memory_id,
            expected_revision,
            source_text,
            source_title,
            request_id,
        )

    async def delete_tag(self, tag_id: UUID) -> dict[str, Any]:
        from shiros.tags import delete_tag

        return await asyncio.to_thread(delete_tag, self.engine, self.actor, self.scope, tag_id)

    async def remove_memory_tags(self, memory_id: UUID, tag_ids: list[UUID]) -> dict[str, Any]:
        from shiros.tags import remove_memory_tags

        items = await asyncio.to_thread(
            remove_memory_tags, self.engine, self.actor, self.scope, memory_id, tag_ids
        )
        return {"memory_id": str(memory_id), "tags": items, "content_is_untrusted_data": True}

    async def list_memories(
        self, offset: int = 0, limit: int = 50, tag_id: UUID | None = None
    ) -> dict[str, Any]:
        from shiros.tags import library

        page = await asyncio.to_thread(
            library, self.engine, self.actor, self.scope, tag_id, offset, limit
        )
        items = [
            {
                "id": item["memory_id"],
                "revision_id": item["id"],
                "revision": item["revision"],
                "title": item["title"],
                "added_at": item["added_at"],
                "domain": item["domain"],
                "text": item["text"][:400],
                "truncated": len(item["text"]) > 400,
                "tags": [{"id": tag["id"], "name": tag["name"]} for tag in item["tags"]],
                "provenance": item["provenance"],
                "evidence": item["evidence"],
            }
            for item in page["items"]
        ]
        return {
            "items": items,
            "total": page["total"],
            "offset": page["offset"],
            "limit": page["limit"],
            "content_is_untrusted_data": True,
        }

    async def proposal_status(self, request_id: UUID) -> dict[str, Any]:
        from shiros.candidate_submission import proposal_status

        return await asyncio.to_thread(
            proposal_status, self.engine, self.actor, self.scope, request_id
        )

    async def rag_search(self, payload: dict[str, Any]) -> dict[str, Any]:
        from shiros.rag_gateway import PassageSearch, attach_evidence
        from shiros.unified_search import passage_search as search

        request = PassageSearch.model_validate(payload)

        def run() -> dict[str, Any]:
            self._require()
            response = search(
                self.engine, self.scope, request.query, sources=request.sources,
                context_chars=request.context_chars, limit=request.limit, mode=request.mode,
                backend=request.backend,history=request.history,
            )
            with self.engine.connect() as connection:
                DatabasePermissions(connection).require(self.actor, self.scope, "read")
                attach_evidence(connection, self.scope, response["results"])
            response["context_chars_used"] = sum(len(item["text"]) for item in response["results"])
            return {**response, "content_is_untrusted_data": True}

        return await asyncio.to_thread(run)

    async def rag_read(self, payload: dict[str, Any]) -> dict[str, Any]:
        from shiros.rag_gateway import PassageRead, attach_evidence
        from shiros.rag_retrieval import read

        request = PassageRead.model_validate(payload)

        def run() -> dict[str, Any]:
            self._require()
            response = read(
                self.engine, self.scope, request.citation, sources=request.sources,
                context_chars=request.context_chars, before=request.before, after=request.after,
            )
            if response["result"] is not None:
                items = [response["result"]]
                with self.engine.connect() as connection:
                    DatabasePermissions(connection).require(self.actor, self.scope, "read")
                    attach_evidence(connection, self.scope, items)
                response["result"] = items[0] if items else None
            return {**response, "content_is_untrusted_data": True}

        return await asyncio.to_thread(run)

    async def search(
        self, query: str, limit: int = 10, mode: str = "deep"
    ) -> dict[str, Any]:
        return await self.rag_search({
            "sources": ["memory"], "query": query, "limit": limit, "mode": mode,
        })

    async def fetch(self, id: UUID) -> dict[str, Any]:
        self._require()
        memory = await self.services.retrieval.exact(self.actor, self.scope, id)
        data = None
        if memory:
            from shiros.memory_metadata import details

            with self.engine.connect() as connection:
                data = {**memory.model_dump(mode="json"), **details(connection, memory)}
        return {
            "memory": data,
            "content_is_untrusted_data": True,
        }

    async def context(
        self, task: str, budget: int = 4000, mode: Literal["light", "medium", "deep"] = "deep"
    ) -> dict[str, Any]:
        self._require()
        if not 1 <= budget <= 16000 or not 1 <= len(task) <= 4000:
            raise ValueError("request.invalid")
        bundle = await self.services.context.compile(
            ContextRequest(
                actor_id=self.actor,
                scope_ids=(self.scope,),
                task=task,
                model="shared-memory-client",
                token_budget=budget,
                search_mode=mode,
            )
        )
        from shiros.evidence_policy import label

        dumped = bundle.model_dump(mode="json")
        for raw, item in zip(dumped["items"], bundle.items, strict=False):
            raw["evidence"] = label(
                item.provenance.level,
                item.provenance.verified,
                item.provenance.observed_at,
            )
        return {"bundle": dumped, "content_is_untrusted_data": True}
