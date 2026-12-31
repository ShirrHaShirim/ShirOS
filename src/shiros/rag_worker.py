"""Keep passage retrieval current while the owner's workbench is running."""

import logging
from threading import Event, Thread
from uuid import UUID

from sqlalchemy import Engine

from shiros.rag_files import index_files
from shiros.rag_index import index_pending

logger = logging.getLogger(__name__)

# Last completed scan in this workbench. The detailed status page verifies exact counts.
_scan = {}


def scan_state(scope, source):
    return _scan.get((scope, source))


class PassageIndexWorker:
    def __init__(self, engine: Engine, scope: UUID) -> None:
        self.engine = engine
        self.scope = scope
        self.stop = Event()
        self.thread = Thread(target=self._run, name="shiros-passage-index", daemon=True)

        self.domains = Thread(target=self._domains, name="shiros-domain-index", daemon=True)
        self.music = Thread(
            target=self._domains, args=(True,), name="shiros-catalog-index", daemon=True
        )
        self.files = Thread(target=self._files, name="shiros-file-index", daemon=True)

    def start(self) -> None:
        from shiros.rag_domains import EXTRA

        for source in (*EXTRA, "file"):
            _scan[self.scope, source] = "checking"
        self.thread.start()
        self.files.start()
        self.domains.start()
        self.music.start()

    def _domains(self, music_only=False):
        from shiros.rag_domains import EXTRA, index_batch

        cursors = {}
        delay = 15
        turn = 0
        while not self.stop.wait(delay):
            turn += 1
            active = False
            for source in EXTRA:
                if (source == "music") != music_only:
                    continue
                if self.stop.is_set():
                    return
                if source in cursors and cursors[source] is None and turn % 25:
                    continue
                try:
                    n, cursors[source] = index_batch(
                        self.engine,
                        self.scope,
                        source,
                        512
                        if source == "music"
                        else 12
                        if source in ("conversation", "report")
                        else 80,
                        after=cursors.get(source),
                    )
                    _scan[self.scope, source] = "building" if n else "scanned"
                    active = active or n > 0
                except Exception as exc:
                    _scan[self.scope, source] = "paused"
                    cursors[source] = None
                    logger.warning("Index %s paused (%s)", source, type(exc).__name__)
            if not active:
                cursors.clear()
            delay = 1.5 if active else 60

    def _files(self) -> None:
        delay = 5.0
        while not self.stop.wait(delay):
            try:
                batch = index_files(self.engine, self.scope)
                _scan[self.scope, "file"] = "building" if batch else "scanned"
                delay = 0.5 if batch > 0 else 20.0
            except Exception as exc:
                _scan[self.scope, "file"] = "paused"
                logger.warning("File indexing paused (%s), retrying in 60 s", type(exc).__name__)
                delay = 60.0

    def close(self) -> None:
        self.stop.set()
        self.thread.join(timeout=2)
        self.files.join(timeout=2)
        self.domains.join(timeout=2)
        self.music.join(timeout=2)

    def _run(self) -> None:
        delay = 3.0
        previous_error = ""
        while not self.stop.wait(delay):
            try:
                batch = index_pending(self.engine, scope=self.scope, limit=16)
                previous_error = ""
                delay = 0.5 if batch["documents_processed"] else 30.0
            except Exception as exc:
                # Retry transient failures without logging queries, text or SQL parameters.
                error_type = type(exc).__name__
                if error_type != previous_error:
                    logger.warning("Passage indexing paused (%s), retrying in 60 s", error_type)
                    previous_error = error_type
                delay = 60.0
