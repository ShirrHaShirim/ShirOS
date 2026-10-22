"""Cancel only a borrowed search connection, before it returns to the pool."""

from collections.abc import Iterator
from contextlib import contextmanager
from threading import Event, Thread

from sqlalchemy import Connection


@contextmanager
def cancellation(connection: Connection, cancelled: Event | None) -> Iterator[None]:
    if cancelled is None:
        yield
        return
    finished = Event()
    driver = connection.connection.driver_connection
    assert driver is not None

    def watch() -> None:
        while not finished.is_set():
            if cancelled.wait(0.025):
                if not finished.is_set():
                    try:
                        driver.cancel_safe(timeout=1)
                    except Exception:
                        # Timeout still bounds the statement. Never log connection secrets.
                        pass
                return

    worker = Thread(target=watch, daemon=True)
    worker.start()
    try:
        if cancelled.is_set():
            raise InterruptedError("music.search_cancelled")
        yield
    finally:
        finished.set()
        # Join before the connection is pooled: a late cancellation must never
        # reach the next request borrowing this connection.
        worker.join()
