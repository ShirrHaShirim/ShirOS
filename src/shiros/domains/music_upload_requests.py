"""Idempotent, durable image-upload receipts; interrupted work stays unknown."""

import hashlib
import time
from contextvars import ContextVar

from sqlalchemy import text

from shiros.content_review import dumps, review_mutation
from shiros.identity import DatabasePermissions

_normalize_ms: ContextVar[float | None] = ContextVar("upload_normalize_ms", default=None)


def normalize_timed(fn, value):
    start = time.perf_counter()
    try:
        return fn(value)
    finally:
        _normalize_ms.set(round((time.perf_counter() - start) * 1000, 2))


_execution_ms: ContextVar[float | None] = ContextVar("upload_execution_ms", default=None)
_review_ms: ContextVar[float | None] = ContextVar("upload_review_ms", default=None)


def timed_execution(fn):
    start = time.perf_counter()
    try:
        return fn()
    finally:
        _execution_ms.set(round((time.perf_counter() - start) * 1000, 2))


def timed_review(fn):
    start = time.perf_counter()
    try:
        return fn()
    finally:
        _review_ms.set(round((time.perf_counter() - start) * 1000, 2))


def _lock_key(service, request):
    return f"music-image-upload:{service.scope}:{service.actor}:{request.upload_request_id}"


def _identity(service, request):
    return {"s": service.scope, "a": service.actor, "r": request.upload_request_id}


def status(service, request):
    if request.upload_request_id is None:
        raise ValueError("music.upload_request_id_required")
    with service.engine.connect() as c:
        DatabasePermissions(c).require(service.actor, service.scope, "read")
        row = (
            c.execute(
                text(
                    "SELECT status,result,error_code,timings,started_at,finished_at "
                    "FROM music_image_requests "
                    "WHERE scope_id=:s AND actor_id=:a AND request_id=:r"
                ),
                _identity(service, request),
            )
            .mappings()
            .first()
        )
        if row is None:
            raise ValueError("music.upload_request_not_found")
        output = dict(row)
        if row["status"] == "processing":
            acquired = c.scalar(
                text("SELECT pg_try_advisory_xact_lock(hashtextextended(:key,0))"),
                {"key": _lock_key(service, request)},
            )
            if acquired:
                # Re-read while holding the lock: the executor may have committed
                # between the first read and this lock acquisition.
                current = (
                    c.execute(
                        text(
                            "SELECT status,result,error_code,timings,started_at,finished_at "
                            "FROM music_image_requests WHERE scope_id=:s "
                            "AND actor_id=:a AND request_id=:r"
                        ),
                        _identity(service, request),
                    )
                    .mappings()
                    .one()
                )
                row = current
                output = dict(current)
                if current["status"] == "processing":
                    output["status"] = "interrupted"
        if row["status"] == "pending_review" and row["result"]:
            candidate = row["result"].get("candidate_id")
            if candidate:
                decision = (
                    c.execute(
                        text(
                            "SELECT status,result FROM art_review_states WHERE candidate_id=:id "
                            "ORDER BY revision DESC LIMIT 1"
                        ),
                        {"id": candidate},
                    )
                    .mappings()
                    .first()
                )
                if decision and decision["status"] == "approved":
                    output["status"] = "succeeded"
                    output["result"] = decision["result"]
                elif decision and decision["status"] == "rejected":
                    output["status"] = "failed"
                    output["error_code"] = "music.review_rejected"
        output["request_id"] = str(request.upload_request_id)
        return output


def finish_in_transaction(c, service, request, result):
    state = {"pending": "pending_review", "approved": "succeeded", "rejected": "failed"}.get(
        result.get("status"), "succeeded"
    )
    item = result.get("item") or {}
    summary = (
        {"candidate_id": result.get("candidate_id")}
        if result.get("candidate_id")
        else {
            "id": item.get("id"),
            "revision": item.get("revision"),
            "image_id": item.get("image_id"),
        }
    )
    c.execute(
        text(
            "UPDATE music_image_requests SET status=:status,result=CAST(:result AS jsonb),"
            "finished_at=now(),timings=jsonb_build_object("
            "'normalize_ms',CAST(:normalize AS double precision), "
            "'execution_ms',CAST(:execution AS double precision), "
            "'review_ms',CAST(:review AS double precision), "
            "'total_ms',round(extract(epoch from (clock_timestamp()-started_at))*1000)) "
            "WHERE scope_id=:s AND actor_id=:a AND request_id=:r"
        ),
        {
            **_identity(service, request),
            "status": state,
            "result": dumps(summary),
            "normalize": _normalize_ms.get(),
            "execution": _execution_ms.get(),
            "review": _review_ms.get(),
        },
    )


def run_upload(service, request, cancelled):
    _normalize_ms.set(None)
    _execution_ms.set(None)
    _review_ms.set(None)
    if request.id is None:
        raise ValueError("music.id_required")
    args = _identity(service, request)
    digest = hashlib.sha256(
        dumps(request.model_dump(mode="json", exclude_unset=True)).encode()
    ).hexdigest()
    key = {"key": _lock_key(service, request)}
    with service.engine.connect() as lock_connection:
        # The lock and the write transaction share this exact database session.
        # Losing the executor session therefore also aborts its transaction.
        with lock_connection.begin():
            perms = DatabasePermissions(lock_connection)
            perms.require(service.actor, service.scope, "read")
            perms.require(service.actor, service.scope, "music_write")
            acquired = lock_connection.scalar(
                text("SELECT pg_try_advisory_lock(hashtextextended(:key,0))"), key
            )
        if not acquired:
            # The original executor owns the key; never block or duplicate it.
            result = status(service, request)
            with service.engine.connect() as c:
                existing = c.scalar(
                    text(
                        "SELECT payload_hash FROM music_image_requests "
                        "WHERE scope_id=:s AND actor_id=:a AND request_id=:r"
                    ),
                    args,
                )
            if existing != digest:
                raise ValueError("music.upload_request_conflict")
            return result
        try:
            with lock_connection.begin():
                inserted = lock_connection.scalar(
                    text(
                        "INSERT INTO music_image_requests(scope_id,actor_id,request_id,"
                        "payload_hash,object_id,status) "
                        "VALUES (:s,:a,:r,:hash,:object,'processing') "
                        "ON CONFLICT DO NOTHING RETURNING 1"
                    ),
                    {**args, "hash": digest, "object": request.id},
                )
                if not inserted:
                    row = (
                        lock_connection.execute(
                            text(
                                "SELECT payload_hash,status FROM music_image_requests "
                                "WHERE scope_id=:s AND actor_id=:a AND request_id=:r"
                            ),
                            args,
                        )
                        .mappings()
                        .one()
                    )
                    if row["payload_hash"] != digest:
                        raise ValueError("music.upload_request_conflict")
                    if row["status"] != "processing":
                        return status(service, request)
                    # Executor lock is free and its transaction is gone; the same
                    # payload can safely resume with the same idempotency key.
            try:
                return review_mutation(
                    service,
                    "music",
                    "image-upload",
                    request,
                    lambda: timed_execution(
                        lambda: service._execute("image-upload", request, cancelled=cancelled)
                    ),
                    connection=lock_connection,
                )
            except Exception as exc:
                if lock_connection.invalidated:
                    raise
                with lock_connection.begin():
                    lock_connection.execute(
                        text(
                            "UPDATE music_image_requests SET status='failed',"
                            "error_code=:error,finished_at=now(),"
                            "timings=jsonb_build_object("
                            "'normalize_ms',CAST(:normalize AS double precision),"
                            "'execution_ms',CAST(:execution AS double precision),"
                            "'review_ms',CAST(:review AS double precision),'total_ms',"
                            "round(extract(epoch from (clock_timestamp()-started_at))*1000)) "
                            "WHERE scope_id=:s AND actor_id=:a "
                            "AND request_id=:r AND status='processing'"
                        ),
                        {
                            **args,
                            "error": type(exc).__name__,
                            "normalize": _normalize_ms.get(),
                            "execution": _execution_ms.get(),
                            "review": _review_ms.get(),
                        },
                    )
                raise
        finally:
            if not lock_connection.invalidated:
                if lock_connection.in_transaction():
                    lock_connection.rollback()
                lock_connection.execute(
                    text("SELECT pg_advisory_unlock(hashtextextended(:key,0))"), key
                )
                lock_connection.commit()
