"""A cancelled SQL operation must finish before its connection can be reused."""

import time
from threading import Event, Timer

import pytest
from sqlalchemy import Engine, text
from sqlalchemy.exc import DBAPIError

from shiros.domains.music_search_cancel import cancellation


@pytest.mark.integration
def test_search_cancellation_and_safe_pool_return(db_engine: Engine):
    cancelled=Event()
    alarm=Timer(0.1,cancelled.set)
    alarm.start()
    start=time.monotonic()
    with pytest.raises(DBAPIError):
        with db_engine.begin() as c, cancellation(c,cancelled):
            c.execute(text("SELECT pg_sleep(8)"))
    alarm.join()
    assert time.monotonic()-start < 3
    with db_engine.begin() as c:
        assert c.scalar(text("SELECT 42"))==42
        c.execute(text("SELECT pg_sleep(0.15)"))
