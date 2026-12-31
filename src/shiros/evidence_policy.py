"""Server-owned E0-E5 evidence grading; proposals may only claim, never assign.

Pure functions only. Storage keeps the existing ``EvidenceLevel`` values; the E codes
are a presentation and policy layer. A grant is the minimum of the claim, the client
ceiling and what the supplied evidence actually satisfies. Changing an existing
memory's grade is a separate, permission-gated, audited mutation.
"""

from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from shiros.core.schemas import EvidenceLevel, UtcTimestamp

POLICY_VERSION = "evidence-e0-e5-v1"

Code = Literal["E0", "E1", "E2", "E3", "E4", "E5"]
Claim = Literal["E0", "E1", "E2", "E3", "E4", "E5", "hypothesis"]
Stability = Literal["permanent", "long", "phase", "transient"]
Freshness = Literal["fresh", "stale"]

RANK: dict[EvidenceLevel, int] = {
    EvidenceLevel.FACT: 5,
    EvidenceLevel.EXPLICIT_STATEMENT: 4,
    EvidenceLevel.DERIVED_FACT: 3,
    EvidenceLevel.PATTERN: 2,
    EvidenceLevel.INFERENCE: 1,
    EvidenceLevel.HYPOTHESIS: 0,
    EvidenceLevel.MODEL_GUESS: 0,
}
LEVEL_FOR_RANK: dict[int, EvidenceLevel] = {
    5: EvidenceLevel.FACT,
    4: EvidenceLevel.EXPLICIT_STATEMENT,
    3: EvidenceLevel.DERIVED_FACT,
    2: EvidenceLevel.PATTERN,
    1: EvidenceLevel.INFERENCE,
    0: EvidenceLevel.MODEL_GUESS,
}
LABELS: dict[int, str] = {5: "已核实", 4: "亲述", 3: "推导", 2: "模式", 1: "推断", 0: "猜测"}
# Server-written nominal values replace client-supplied floats.
NOMINAL: dict[EvidenceLevel, float] = {
    EvidenceLevel.FACT: 1.0,
    EvidenceLevel.EXPLICIT_STATEMENT: 0.9,
    EvidenceLevel.DERIVED_FACT: 0.8,
    EvidenceLevel.PATTERN: 0.6,
    EvidenceLevel.INFERENCE: 0.4,
    EvidenceLevel.HYPOTHESIS: 0.2,
    EvidenceLevel.MODEL_GUESS: 0.0,
}
REVIEW_AFTER: dict[str, timedelta | None] = {
    "permanent": None,
    "long": timedelta(days=365),
    "phase": timedelta(days=90),
    "transient": timedelta(days=7),
}
DEFAULT_STABILITY: Stability = "long"
PATTERN_MIN_EVIDENCE = 3
MAX_EVIDENCE_REFS = 20
MAX_QUOTE_CHARS = 2000

# Interactive clients have the owner present and may cite the owner's own words.
# Unknown or unattended clients cannot produce a first-person statement.
INTERACTIVE_CEILING = 4
UNATTENDED_CEILING = 3
INTERACTIVE_CLIENTS = frozenset(
    {
        "codex",
        "chatgpt",
        "work",
        "deepseek",
        "opencode",
        "deepseek-harness",
        "antigravity",
        "gemini-desktop",
        "claude-desktop",
        "zcode",
        "mcode",
    }
)
# Proposals never reach E5; the delegated re-grade tool requires confirm=true.
LOCAL_HUMAN_CEILING = 5


def client_ceiling(client: str | None) -> int:
    return INTERACTIVE_CEILING if client in INTERACTIVE_CLIENTS else UNATTENDED_CEILING


def claim_rank(claim: Claim) -> int:
    return 0 if claim == "hypothesis" else int(claim[1])


class EvidenceInput(BaseModel):
    """Optional client claim attached to a memory proposal."""

    model_config = ConfigDict(extra="forbid", frozen=True, hide_input_in_errors=True)
    claim: Claim = "E0"
    quote: str | None = Field(default=None, max_length=MAX_QUOTE_CHARS)
    quote_observed_at: UtcTimestamp | None = None
    evidence_ids: tuple[str, ...] = Field(default=(), max_length=MAX_EVIDENCE_REFS)
    stability: Stability = DEFAULT_STABILITY
    supersedes: UUID | None = None

    @field_validator("quote")
    @classmethod
    def _strip_quote(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None

    @field_validator("evidence_ids")
    @classmethod
    def _unique_refs(cls, value: tuple[str, ...]) -> tuple[str, ...]:
        refs = tuple(dict.fromkeys(item.strip() for item in value if item.strip()))
        for ref in refs:
            parse_ref(ref)
        return refs


@dataclass(frozen=True)
class EvidenceRef:
    owner: Literal["memory", "music", "art", "file"]
    id: UUID
    revision: int | None = None


def parse_ref(ref: str) -> EvidenceRef:
    """Accept a bare memory UUID or shiros://memory|music|art[/<domain>]/<uuid>."""
    value = ref.strip()
    if value.startswith("shiros://"):
        parts = value.removeprefix("shiros://").split("/")
        owner = parts[0]
        if owner == "file":
            try:
                if len(parts) == 2:
                    return EvidenceRef("file", UUID(parts[1]))
                if len(parts) == 4 and parts[2] == "v" and int(parts[3]) > 0:
                    return EvidenceRef("file", UUID(parts[1]), int(parts[3]))
            except (ValueError, IndexError):
                pass
            raise ValueError("evidence.invalid_ref")
        if owner not in ("memory", "music", "art") or len(parts) not in (2, 3):
            raise ValueError("evidence.invalid_ref")
        if owner != "art" and len(parts) != 2:
            raise ValueError("evidence.invalid_ref")
        try:
            return EvidenceRef(owner, UUID(parts[-1]))  # type: ignore[arg-type]
        except ValueError as error:
            raise ValueError("evidence.invalid_ref") from error
    try:
        return EvidenceRef("memory", UUID(value))
    except ValueError as error:
        raise ValueError("evidence.invalid_ref") from error


@dataclass(frozen=True)
class ResolvedEvidence:
    """A reference after a scope-bound lookup. ``rank`` is None when not visible."""

    ref: str
    rank: int | None
    observed_on: date | None = None
    revision: int | None = None
    sha256: str | None = None


@dataclass(frozen=True)
class Grant:
    level: EvidenceLevel
    rank: int
    confidence: float
    claimed: int
    reasons: tuple[str, ...] = field(default=())

    @property
    def code(self) -> str:
        return f"E{self.rank}"


def grant(
    claim: EvidenceInput | None,
    ceiling: int,
    evidence: tuple[ResolvedEvidence, ...] = (),
    *,
    now: datetime | None = None,
) -> Grant:
    """Return the highest level whose requirement is actually satisfied."""
    if claim is None:
        level = EvidenceLevel.MODEL_GUESS
        return Grant(level, 0, NOMINAL[level], 0)
    requested = claim_rank(claim.claim)
    reasons: list[str] = []
    if requested > ceiling:
        reasons.append("E5_requires_local_confirmation" if requested == 5 else "client_ceiling")
        requested = ceiling
    visible = [item for item in evidence if item.rank is not None]
    if len(visible) != len(evidence):
        reasons.append("evidence_not_found")
    current = (now or datetime.now(UTC)).astimezone(UTC)
    for rank in range(requested, 0, -1):
        if rank == 5:
            # Only the local workbench grants E5, through a separate confirmation path.
            reasons.append("E5_requires_local_confirmation")
            continue
        if rank == 4:
            problem = _quote_problem(claim, current)
            if problem is None:
                return _granted(4, requested, reasons)
            reasons.append(problem)
            continue
        if rank == 3:
            if (
                evidence
                and len(visible) == len(evidence)
                and all(item.rank is not None and item.rank >= 3 for item in visible)
            ):
                return _granted(3, requested, reasons)
            reasons.append("evidence_missing" if not evidence else "evidence_below_E3")
            continue
        if rank == 2:
            strong = [item for item in visible if item.rank is not None and item.rank >= 3]
            dates = {item.observed_on for item in strong if item.observed_on is not None}
            if (
                len(visible) == len(evidence)
                and len(strong) == len(visible)
                and len(strong) >= PATTERN_MIN_EVIDENCE
                and len(dates) >= PATTERN_MIN_EVIDENCE
            ):
                return _granted(2, requested, reasons)
            reasons.append("pattern_needs_3_independent")
            continue
        if visible:
            return _granted(1, requested, reasons)
        reasons.append("evidence_missing")
    level = EvidenceLevel.HYPOTHESIS if claim.claim == "hypothesis" else EvidenceLevel.MODEL_GUESS
    return Grant(level, 0, NOMINAL[level], claim_rank(claim.claim), tuple(dict.fromkeys(reasons)))


def _quote_problem(claim: EvidenceInput, now: datetime) -> str | None:
    if not claim.quote:
        return "quote_missing"
    if claim.quote_observed_at is None:
        return "quote_time_missing"
    if claim.quote_observed_at > now + timedelta(minutes=5):
        return "quote_time_in_future"
    return None


def _granted(rank: int, requested: int, reasons: list[str]) -> Grant:
    level = LEVEL_FOR_RANK[rank]
    return Grant(level, rank, NOMINAL[level], requested, tuple(dict.fromkeys(reasons)))


def rank_of(level: EvidenceLevel | str, verified: bool = False) -> int:
    value = EvidenceLevel(level)
    if value == EvidenceLevel.FACT and not verified:
        # An unconfirmed "fact" (legacy or imported) is treated as a derived record.
        return 3
    return RANK[value]


def freshness(stability: str, observed_at: datetime, now: datetime | None = None) -> Freshness:
    window = REVIEW_AFTER.get(stability, REVIEW_AFTER[DEFAULT_STABILITY])
    if window is None:
        return "fresh"
    current = (now or datetime.now(UTC)).astimezone(UTC)
    return "stale" if observed_at.astimezone(UTC) + window < current else "fresh"


def label(
    level: EvidenceLevel | str,
    verified: bool,
    observed_at: datetime,
    stability: str | None = None,
    superseded_by: UUID | None = None,
    *,
    now: datetime | None = None,
) -> dict[str, object]:
    """Compact evidence label for clients; replaces reading raw provenance floats."""
    rank = rank_of(level, verified)
    kept = stability or DEFAULT_STABILITY
    data: dict[str, object] = {
        "ev": f"E{rank}",
        "label": LABELS[rank],
        "at": observed_at.astimezone(UTC).date().isoformat(),
        "stability": kept,
        "fresh": freshness(kept, observed_at, now),
    }
    if EvidenceLevel(level) == EvidenceLevel.HYPOTHESIS:
        data["hypothesis"] = True
    if superseded_by is not None:
        data["superseded_by"] = str(superseded_by)
    return data
