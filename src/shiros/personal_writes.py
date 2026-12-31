"""Scoped idempotency receipts shared by personal-domain writes."""

import hashlib
import json
from typing import Any
from uuid import UUID

from sqlalchemy import Connection, text


def fingerprint(value: Any) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, default=str).encode()).hexdigest()


def replay(
    c: Connection, actor: UUID, scope: UUID, domain: str, request: UUID, digest: str
) -> dict[str, Any] | None:
    row = (
        c.execute(
            text(
                "SELECT payload_hash,result FROM personal_write_receipts WHERE "
                "actor_id=:a AND scope_id=:s AND domain=:d AND request_id=:r"
            ),
            {"a": actor, "s": scope, "d": domain, "r": request},
        )
        .mappings()
        .first()
    )
    if row is not None:
        if row["payload_hash"] != digest:
            raise ValueError(domain + ".request_conflict")
        return dict(row["result"])
    return None


def remember(
    c: Connection,
    actor: UUID,
    scope: UUID,
    domain: str,
    request: UUID,
    digest: str,
    result: dict[str, Any],
) -> dict[str, Any]:
    c.execute(
        text(
            "INSERT INTO personal_write_receipts "
            "(actor_id,scope_id,domain,request_id,payload_hash,result) "
            "VALUES (:a,:s,:d,:r,:h,CAST(:v AS jsonb))"
        ),
        {
            "a": actor,
            "s": scope,
            "d": domain,
            "r": request,
            "h": digest,
            "v": json.dumps(result, default=str),
        },
    )
    return result
