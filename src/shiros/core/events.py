"""Append-only events; checkpoints belong to jobs, not human conversations."""

from typing import Protocol
from uuid import UUID

from pydantic import Field

from shiros.core.records import PersistentRecord


class Event(PersistentRecord):
    entity_id: UUID
    record_id: UUID
    event_type: str
    sequence: int = Field(ge=1)
    # Transaction batch, not a total commit-order promise. Legacy events have none.
    batch_id: str | None = None


class EventStore(Protocol):
    """Append immutable events; sequence is identity, batch_id groups a transaction."""

    async def append(self, event: Event) -> None: ...

    async def read_after(self, sequence: int, limit: int = 100) -> list[Event]:
        """Numeric lookup, not a durable commit cursor; consumers track event receipts."""
        ...
