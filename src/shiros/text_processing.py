"""Bounded memoization shared only within one synchronous ingestion request."""

import unicodedata
from collections.abc import Callable, Iterator
from concurrent.futures import ProcessPoolExecutor
from contextlib import contextmanager
from contextvars import ContextVar
from functools import wraps
from multiprocessing import get_context
from sys import getsizeof
from threading import Lock
from typing import Any, cast

_cache: ContextVar[dict[tuple[object, ...], Any] | None] = ContextVar("text_cache", default=None)
_MAX_BYTES = 64 * 1024 * 1024
CPU_TEXT_CHARS = 500_000
_pool: ProcessPoolExecutor | None = None
_pool_lock = Lock()


def cpu_task[**P, T](fn: Callable[P, T], *args: P.args, **kwargs: P.kwargs) -> T:
    """Keep long regex passes out of the web/MCP process's GIL."""
    global _pool
    with _pool_lock:
        if _pool is None:
            _pool = ProcessPoolExecutor(max_workers=1, mp_context=get_context("spawn"))
        pool = _pool
    return pool.submit(fn, *args, **kwargs).result()


@contextmanager
def text_scope() -> Iterator[None]:
    if _cache.get() is not None:
        yield
        return
    token = _cache.set({("_bytes",): 0})
    try:
        yield
    finally:
        _cache.reset(token)


def text_processing[**P, T](fn: Callable[P, T]) -> Callable[P, T]:
    @wraps(fn)
    def call(*args: P.args, **kwargs: P.kwargs) -> T:
        with text_scope():
            return fn(*args, **kwargs)

    return call


def remember[T](key: tuple[object, ...], compute: Callable[[], T]) -> T:
    cache = _cache.get()
    if cache is not None and key in cache:
        return cast(T, cache[key])
    result = compute()
    size = sum(getsizeof(value) for value in key if isinstance(value, str))
    if cache is not None and len(cache) < 128 and cache[("_bytes",)] + size <= _MAX_BYTES:
        cache[key] = result
        cache[("_bytes",)] += size
    return result


def normalized(value: str) -> str:
    return remember(("nfkc", value), lambda: unicodedata.normalize("NFKC", value))
