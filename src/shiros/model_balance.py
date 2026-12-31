"""Read DeepSeek account balances without forwarding credentials to compatible servers."""

import hashlib
import json
import re
import threading
from copy import deepcopy
from datetime import UTC, datetime
from time import monotonic
from typing import Any

import httpx

from shiros.ai_models import BASES, ModelError, Profile
from shiros.model_catalog import CatalogRequest

_BASE = "https://api.deepseek.com"
_TTL = 60
_AMOUNTS = ("total_balance", "granted_balance", "topped_up_balance")
_cache: dict[bytes, tuple[float, dict[str, Any]]] = {}
_cache_lock = threading.Lock()
# Serialize simultaneous refreshes for one key without retaining credentials or unbounded locks.
_locks = [threading.Lock() for _ in range(32)]


def _validate(data: Any) -> dict[str, Any]:
    if not isinstance(data, dict) or type(data.get("is_available")) is not bool:
        raise ModelError("balance.invalid")
    entries = data.get("balance_infos")
    if not isinstance(entries, list) or len(entries) > 2 or (not entries and data["is_available"]):
        raise ModelError("balance.invalid")
    rows = []
    seen = set()
    for entry in entries:
        if not isinstance(entry, dict) or entry.get("currency") not in ("CNY", "USD"):
            raise ModelError("balance.invalid")
        currency = entry["currency"]
        if currency in seen:
            raise ModelError("balance.invalid")
        seen.add(currency)
        row = {"currency": currency}
        for field in _AMOUNTS:
            value = entry.get(field)
            # Keep provider precision, including negative balances. Never echo raw error text.
            if not isinstance(value, str) or not re.fullmatch(
                r"-?[0-9]{1,24}(?:\.[0-9]{1,24})?", value
            ):
                raise ModelError("balance.invalid")
            row[field] = value
        rows.append(row)
    return {
        "is_available": data["is_available"],
        "balance_infos": rows,
        "checked_at": datetime.now(UTC).isoformat(),
    }


def _fetch(key: str) -> dict[str, Any]:
    headers = {"Accept": "application/json", "Authorization": "Bearer " + key}
    deadline = monotonic() + 15
    try:
        with httpx.Client(timeout=10, follow_redirects=False, trust_env=False) as client:
            with client.stream("GET", _BASE + "/user/balance", headers=headers) as response:
                if response.status_code in (401, 403):
                    raise ModelError("balance.auth")
                if response.status_code == 429:
                    raise ModelError("balance.rate_limit")
                response.raise_for_status()
                raw = bytearray()
                for chunk in response.iter_bytes():
                    if len(raw) + len(chunk) > 65536 or monotonic() > deadline:
                        raise ModelError("balance.invalid")
                    raw.extend(chunk)
        return _validate(json.loads(raw))
    except httpx.HTTPError:
        raise ModelError("balance.unavailable") from None
    except (ValueError, RecursionError):
        raise ModelError("balance.invalid") from None


def balance(
    config: CatalogRequest | None, stored: Profile | None, *, force: bool = False
) -> dict[str, Any]:
    """Require an authorized draft or an owner-bound saved profile even for a cache hit."""
    target = config or stored
    if not target or target.provider not in ("deepseek", "compatible", "custom", "opencode"):
        raise ModelError("balance.unsupported")
    endpoint = target.base.rstrip("/") or BASES[target.provider]
    if endpoint not in (_BASE, _BASE + "/v1"):
        raise ModelError("balance.unsupported")
    if not config:
        config = CatalogRequest(
            provider=target.provider,
            base=target.base,
            auth="env" if target.key_env else "stored",
            key_env=target.key_env,
        )
    _, key = config.credentials(stored)
    if not key:
        raise ModelError("key_unavailable")
    identity = hashlib.sha256(key.encode()).digest()
    started = monotonic()
    with _locks[identity[0] % len(_locks)]:
        with _cache_lock:
            previous = _cache.get(identity)
            if previous and (
                previous[0] > started or (not force and monotonic() - previous[0] < _TTL)
            ):
                return dict(deepcopy(previous[1]), cached=True)
            _cache.pop(identity, None)
        result = _fetch(key)
        with _cache_lock:
            if len(_cache) >= 64:
                _cache.pop(next(iter(_cache)))
            _cache[identity] = (monotonic(), deepcopy(result))
        return dict(result, cached=False)
