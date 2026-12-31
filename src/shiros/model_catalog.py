"""Opt-in, owner-scoped discovery. Never return raw provider payloads or credentials."""

import json
import os
import re
import time
from typing import Literal

import httpx
from pydantic import BaseModel, ConfigDict, Field, SecretStr

from shiros.ai_credentials import unlock
from shiros.ai_models import ModelError, Profile


class CatalogRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    provider: Literal[
        "openai", "compatible", "deepseek", "anthropic", "gemini", "custom", "opencode"
    ]
    base: str = Field("", max_length=2048)
    auth: Literal["stored", "key", "env", "none"]
    key: SecretStr | None = Field(None, max_length=4096, repr=False)
    key_env: str = Field("", pattern=r"^(SHIROS_AI_[A-Z0-9_]{1,64})?$")

    def credentials(self, stored: Profile | None) -> tuple[str, str]:
        target = Profile(provider=self.provider, base=self.base)
        if target.managed_local:
            raise ModelError("catalog.invalid")
        if self.auth == "stored":
            if not (
                stored
                and stored._credential
                and stored.provider == target.provider
                and stored.endpoint == target.endpoint
            ):
                raise ModelError("key_unavailable")
            key = unlock(stored._credential)
        elif self.auth == "env":
            if not (
                stored
                and stored.key_env
                and stored.key_env == self.key_env
                and stored.provider == target.provider
                and stored.endpoint == target.endpoint
            ):
                raise ModelError("catalog.save_env")
            key = os.environ.get(self.key_env, "")
        elif self.auth == "key":
            key = self.key.get_secret_value().strip() if self.key else ""
        else:
            return target.endpoint, ""
        if not re.fullmatch(r"[!-~]{1,4096}", key):
            raise ModelError("key_unavailable")
        return target.endpoint, key


def _entry(item):
    if not isinstance(item, dict):
        return None
    mid = item.get("id") or item.get("name")
    if not isinstance(mid, str) or not re.fullmatch(r"[^\s\x00-\x1f\x7f]{1,200}", mid):
        return None
    result = dict(id=mid)
    for field, low, high, keys in (
        ("window", 1024, 4194304, ("context_window", "context_length", "inputTokenLimit")),
        ("output", 32, 393216, ("max_output_tokens", "max_completion_tokens", "outputTokenLimit")),
    ):
        for name in keys:
            value = item.get(name)
            if type(value) is int and low <= value <= high:
                result[field] = value
                break
    efforts = item.get("supported_reasoning_efforts") or item.get("reasoning_efforts")
    if isinstance(efforts, list):
        result["efforts"] = [
            e for e in ("none", "minimal", "low", "medium", "high", "xhigh", "max") if e in efforts
        ]
    modes = item.get("input_modalities") or item.get("inputModalities")
    if isinstance(modes, list):
        result["images"] = "image" in modes
    return result


def discover(config, stored):
    base, key = config.credentials(stored)
    claude = config.provider == "anthropic"
    headers = {"Accept": "application/json"}
    if claude:
        headers["anthropic-version"] = "2023-06-01"
        if key:
            headers["x-api-key"] = key
    elif key:
        headers["Authorization"] = "Bearer " + key
    models, cursors, params = {}, set(), {}
    deadline = time.monotonic() + 30
    remaining = 8_000_000
    try:
        with httpx.Client(timeout=12, follow_redirects=False, trust_env=False) as client:
            while True:
                with client.stream("GET", base + "/models", headers=headers, params=params) as r:
                    if r.status_code in (401, 403):
                        raise ModelError("catalog.auth")
                    r.raise_for_status()
                    raw = bytearray()
                    for chunk in r.iter_bytes():
                        remaining -= len(chunk)
                        if remaining < 0 or time.monotonic() > deadline:
                            raise ModelError("catalog.limit")
                        raw.extend(chunk)
                data = json.loads(raw)
                items = data.get("data", data.get("models"))
                if not isinstance(items, list):
                    raise ModelError("catalog.invalid")
                for item in items:
                    entry = _entry(item)
                    if entry and (not key or key not in entry["id"]):
                        models[entry["id"]] = entry
                token = data.get("nextPageToken")
                if not data.get("has_more") and not token:
                    break
                cursor = token or data.get("last_id")
                if (
                    not isinstance(cursor, str)
                    or not cursor
                    or len(cursor) > 2048
                    or cursor in cursors
                    or len(cursors) >= 99
                    or time.monotonic() > deadline
                ):
                    raise ModelError("catalog.invalid")
                cursors.add(cursor)
                params = {"pageToken" if token else "after_id" if claude else "after": cursor}
    except (httpx.HTTPError, ValueError, TypeError, AttributeError, RecursionError):
        raise ModelError("catalog.invalid") from None
    if not models:
        raise ModelError("catalog.empty")
    return {"models": list(models.values())}
