"""Unit tests for server-owned E0-E5 evidence grading policy."""

from datetime import UTC, date, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from pydantic import ValidationError

from shiros.core.schemas import EvidenceLevel
from shiros.evidence_policy import (
    INTERACTIVE_CEILING,
    LOCAL_HUMAN_CEILING,
    UNATTENDED_CEILING,
    EvidenceInput,
    ResolvedEvidence,
    client_ceiling,
    freshness,
    grant,
    label,
    parse_ref,
    rank_of,
)


def test_default_grant_without_claim_is_e0_model_guess() -> None:
    result = grant(None, INTERACTIVE_CEILING)
    assert result.level == EvidenceLevel.MODEL_GUESS
    assert result.rank == 0
    assert result.code == "E0"
    assert result.confidence == 0.0
    assert result.reasons == ()


def test_hypothesis_claim_preserves_hypothesis_level() -> None:
    claim = EvidenceInput(claim="hypothesis")
    result = grant(claim, INTERACTIVE_CEILING)
    assert result.level == EvidenceLevel.HYPOTHESIS
    assert result.rank == 0
    assert result.code == "E0"
    assert result.confidence == 0.2


def test_e5_claim_from_remote_client_downgrades() -> None:
    now = datetime(2026, 11, 1, 12, 0, tzinfo=UTC)
    claim = EvidenceInput(
        claim="E5",
        quote="我身高175，净体重69到71",
        quote_observed_at=now - timedelta(minutes=1),
    )
    result = grant(claim, INTERACTIVE_CEILING, now=now)
    assert result.level == EvidenceLevel.EXPLICIT_STATEMENT
    assert result.rank == 4
    assert result.code == "E4"
    assert result.reasons == ("E5_requires_local_confirmation",)


def test_e4_granted_for_interactive_client_with_quote_and_time() -> None:
    now = datetime(2026, 11, 1, 12, 0, tzinfo=UTC)
    claim = EvidenceInput(
        claim="E4",
        quote="我身高175",
        quote_observed_at=now - timedelta(minutes=5),
        stability="phase",
    )
    result = grant(claim, client_ceiling("antigravity"), now=now)
    assert result.level == EvidenceLevel.EXPLICIT_STATEMENT
    assert result.rank == 4
    assert result.confidence == 0.9
    assert result.reasons == ()


def test_e4_from_unattended_client_downgrades_to_ceiling() -> None:
    now = datetime(2026, 11, 1, 12, 0, tzinfo=UTC)
    claim = EvidenceInput(
        claim="E4",
        quote="我身高175",
        quote_observed_at=now,
    )
    # Unattended client ceiling is E3; without evidence_ids it falls all the way to E0.
    result = grant(claim, client_ceiling("cron-worker"), now=now)
    assert result.rank == 0
    assert "client_ceiling" in result.reasons
    assert "evidence_missing" in result.reasons


def test_e4_missing_quote_or_future_timestamp_downgrades() -> None:
    now = datetime(2026, 11, 1, 12, 0, tzinfo=UTC)
    no_quote = EvidenceInput(claim="E4", quote="   ", quote_observed_at=now)
    res1 = grant(no_quote, INTERACTIVE_CEILING, now=now)
    assert res1.rank == 0
    assert "quote_missing" in res1.reasons

    future = EvidenceInput(
        claim="E4",
        quote="原话",
        quote_observed_at=now + timedelta(minutes=10),
    )
    res2 = grant(future, INTERACTIVE_CEILING, now=now)
    assert res2.rank == 0
    assert "quote_time_in_future" in res2.reasons


def test_e3_requires_all_evidence_at_least_e3() -> None:
    m1, m2 = str(uuid4()), str(uuid4())
    claim = EvidenceInput(claim="E3", evidence_ids=(m1, m2))
    strong = (
        ResolvedEvidence(m1, rank=4, observed_on=date(2026, 10, 1)),
        ResolvedEvidence(m2, rank=3, observed_on=date(2026, 10, 2)),
    )
    ok = grant(claim, UNATTENDED_CEILING, strong)
    assert ok.level == EvidenceLevel.DERIVED_FACT
    assert ok.rank == 3
    assert ok.reasons == ()

    weak = (
        ResolvedEvidence(m1, rank=4, observed_on=date(2026, 10, 1)),
        ResolvedEvidence(m2, rank=1, observed_on=date(2026, 10, 2)),
    )
    downgraded = grant(claim, UNATTENDED_CEILING, weak)
    assert downgraded.level == EvidenceLevel.INFERENCE
    assert downgraded.rank == 1
    assert "evidence_below_E3" in downgraded.reasons


def test_e2_pattern_requires_three_independent_dates_at_least_e3() -> None:
    ids = tuple(str(uuid4()) for _ in range(3))
    claim = EvidenceInput(claim="E2", evidence_ids=ids)
    same_day = tuple(
        ResolvedEvidence(i, rank=3, observed_on=date(2026, 10, 1)) for i in ids
    )
    res_same = grant(claim, INTERACTIVE_CEILING, same_day)
    assert res_same.rank == 1
    assert "pattern_needs_3_independent" in res_same.reasons

    distinct_days = (
        ResolvedEvidence(ids[0], rank=3, observed_on=date(2026, 10, 1)),
        ResolvedEvidence(ids[1], rank=4, observed_on=date(2026, 10, 2)),
        ResolvedEvidence(ids[2], rank=5, observed_on=date(2026, 10, 3)),
    )
    res_ok = grant(claim, INTERACTIVE_CEILING, distinct_days)
    assert res_ok.level == EvidenceLevel.PATTERN
    assert res_ok.rank == 2
    assert res_ok.reasons == ()


def test_missing_evidence_ref_downgrades() -> None:
    m1 = str(uuid4())
    claim = EvidenceInput(claim="E3", evidence_ids=(m1,))
    res = grant(claim, INTERACTIVE_CEILING, (ResolvedEvidence(m1, rank=None),))
    assert res.rank == 0
    assert "evidence_not_found" in res.reasons


def test_parse_ref_formats() -> None:
    uid = uuid4()
    assert parse_ref(str(uid)).owner == "memory"
    assert parse_ref(f"shiros://memory/{uid}").owner == "memory"
    assert parse_ref(f"shiros://music/{uid}").owner == "music"
    assert parse_ref(f"shiros://art/literature/{uid}").owner == "art"
    for invalid in ("not-a-uuid", f"shiros://unknown/{uid}", f"shiros://music/extra/{uid}"):
        with pytest.raises((ValueError, ValidationError)):
            EvidenceInput(evidence_ids=(invalid,))


def test_rank_of_and_freshness_and_label() -> None:
    assert rank_of(EvidenceLevel.FACT, verified=True) == LOCAL_HUMAN_CEILING
    assert rank_of(EvidenceLevel.FACT, verified=False) == 3
    now = datetime(2026, 11, 1, 0, 0, tzinfo=UTC)
    old = now - timedelta(days=100)
    assert freshness("phase", old, now) == "stale"
    assert freshness("long", old, now) == "fresh"
    assert freshness("permanent", old - timedelta(days=5000), now) == "fresh"
    sup = uuid4()
    info = label(
        EvidenceLevel.EXPLICIT_STATEMENT,
        False,
        old,
        stability="phase",
        superseded_by=sup,
        now=now,
    )
    assert info == {
        "ev": "E4",
        "label": "亲述",
        "at": "2026-07-24",
        "stability": "phase",
        "fresh": "stale",
        "superseded_by": str(sup),
    }


@pytest.mark.integration
async def test_e4_proposal_supersession_and_local_e5_confirmation(db_engine: object) -> None:
    from sqlalchemy import Engine, text

    from shiros.content_review import set_mode
    from shiros.memory_gateway import MemoryGateway
    from shiros.operational_logs import apply_local_evidence_decision

    assert isinstance(db_engine, Engine)
    owner, proposer, scope = uuid4(), uuid4(), uuid4()
    with db_engine.begin() as connection:
        for uid, role in ((owner, "owner"), (proposer, "proposer")):
            connection.execute(
                text("INSERT INTO local_identities(id,principal) VALUES (:id,:p)"),
                {"id": uid, "p": "synthetic:" + str(uid)},
            )
            connection.execute(
                text("INSERT INTO local_grants VALUES (:a,:s,:r)"),
                {"a": uid, "s": scope, "r": role},
            )
        set_mode(connection, owner, scope, "memory", "off", 0)
    gateway = MemoryGateway(db_engine, proposer, scope, "antigravity")

    # 1. Propose an E4 explicit statement memory
    t1 = datetime.now(UTC) - timedelta(minutes=2)
    res1 = await gateway.propose_memory(
        "阅读｜笔记规范｜现行规范",
        "阅读笔记区分证据与待证问题。",
        uuid4(),
        evidence={
            "claim": "E4",
            "quote": "我的阅读笔记一直区分证据与待证问题",
            "quote_observed_at": t1.isoformat(),
            "stability": "long",
        },
    )
    assert res1["status"] == "approved"
    assert res1["granted_level"] == "E4"
    assert res1["downgrade_reasons"] == []
    m1_id = UUID(res1["memory_id"])
    fetched1 = (await gateway.fetch(m1_id))["memory"]
    assert fetched1["evidence"]["ev"] == "E4"
    assert fetched1["evidence"]["label"] == "亲述"
    assert any(r["kind"] == "conversation" for r in fetched1["source_records"])

    # 2. Propose a superseding memory and verify old memory is hidden from list/search
    res2 = await gateway.propose_memory(
        "阅读｜笔记规范｜现行规范",
        "阅读笔记区分E0至E5证据层级与待证问题。",
        uuid4(),
        evidence={
            "claim": "E4",
            "quote": "现在阅读笔记按E0到E5区分证据层级",
            "quote_observed_at": datetime.now(UTC).isoformat(),
            "stability": "long",
            "supersedes": str(m1_id),
        },
    )
    assert res2["status"] == "approved"
    m2_id = UUID(res2["memory_id"])

    listed_ids = [item["id"] for item in (await gateway.list_memories())["items"]]
    assert str(m2_id) in listed_ids
    assert str(m1_id) not in listed_ids

    old_fetched = (await gateway.fetch(m1_id))["memory"]
    assert old_fetched["evidence"]["superseded_by"] == str(m2_id)

    # 3. Promote m2 to E5 via local confirmation (append-only evidence state)
    confirmed = apply_local_evidence_decision(
        db_engine,
        owner,
        scope,
        [m2_id],
        target_code="E5",
        stability="permanent",
        reason="Local workbench confirmation",
    )
    assert confirmed["granted_level"] == "E5"
    assert confirmed["verified"] is True
    fetched2 = (await gateway.fetch(m2_id))["memory"]
    assert fetched2["evidence"]["ev"] == "E5"
    assert fetched2["evidence"]["label"] == "已核实"
    assert fetched2["evidence"]["stability"] == "permanent"


@pytest.mark.integration
async def test_operational_report_routed_to_operational_logs(db_engine: object) -> None:
    from sqlalchemy import Engine, text

    from shiros.content_review import set_mode
    from shiros.memory_gateway import MemoryGateway

    assert isinstance(db_engine, Engine)
    owner, proposer, scope = uuid4(), uuid4(), uuid4()
    with db_engine.begin() as connection:
        for uid, role in ((owner, "owner"), (proposer, "proposer")):
            connection.execute(
                text("INSERT INTO local_identities(id,principal) VALUES (:id,:p)"),
                {"id": uid, "p": "synthetic:" + str(uid)},
            )
            connection.execute(
                text("INSERT INTO local_grants VALUES (:a,:s,:r)"),
                {"a": uid, "s": scope, "r": role},
            )
        set_mode(connection, owner, scope, "memory", "off", 0)
    gateway = MemoryGateway(db_engine, proposer, scope, "antigravity")

    normal = await gateway.propose_memory(
        "音乐｜古典偏好｜长期画像",
        "长期偏爱巴赫键盘作品。",
        uuid4(),
    )
    normal_id = normal["memory_id"]

    report = await gateway.propose_memory(
        "音乐｜测试批次｜续作报告",
        f"本批次完成核验并关联记忆 {normal_id}。",
        uuid4(),
    )
    assert report["status"] == "approved"
    report_id = UUID(report["memory_id"])

    # Operational report is excluded from normal list_memories and search
    listed_ids = [item["id"] for item in (await gateway.list_memories())["items"]]
    assert normal_id in listed_ids
    assert str(report_id) not in listed_ids

    # Fetch and tagging still work on operational report
    fetched = (await gateway.fetch(report_id))["memory"]
    assert fetched["operational_log"] is True
    assert fetched["log_category"] == "continuation_report"
    assert fetched["evidence"]["ev"] == "E3"

    # Queryable via knowledge("operational_logs")
    logs = await gateway.knowledge("operational_logs", {"category": "continuation_report"})
    assert logs["total"] == 1
    assert logs["items"][0]["memory_id"] == str(report_id)
    reports = await gateway.knowledge("reports", {"query": "测试批次", "limit": 1})
    assert reports["total"] == 1
    assert reports["items"][0]["memory_id"] == str(report_id)
    assert len(reports["items"][0]["text"]) <= 400
    assert (await gateway.knowledge("reports", {"query": "无此工作报告"}))["total"] == 0

