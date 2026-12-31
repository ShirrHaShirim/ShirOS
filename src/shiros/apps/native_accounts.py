"""Private, local account slots. Only IDs and user-chosen names live here."""

import json
import threading
from pathlib import Path
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, SecretStr, StrictBool

from shiros.agent_transport import PROFILES, ROOT, AgentError, family

LIMITS = {"codex": 8, "antigravity": 1, "deepseek": 8, "opencode": 8}
BASE = ("codex", "codex-alt", "antigravity", "deepseek", "opencode", "opencode-2")
FILE = ROOT / "accounts.json"
_LOCK = threading.Lock()


def _profile(base: str, index: int) -> str:
    if not index:
        return base
    return "codex-alt" if base == "codex" and index == 1 else f"{base}-{index + 1}"


def _label(base: str, index: int) -> str:
    if base == "antigravity":
        return "当前账号"
    if base == "opencode":
        return (
            "本机 Gemma" if not index else "原生账号" if index == 1 else "账号 " + chr(64 + index)
        )
    return "账号 " + chr(65 + index)


class Edit(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True, str_strip_whitespace=True)
    profile: str = Field(max_length=24)
    label: str = Field("", max_length=32, pattern=r"^[^\x00-\x1f\x7f]*$")
    key: SecretStr | None = Field(None, repr=False, max_length=4096)
    confirm: StrictBool = False


def _names(path: Path) -> dict[str, str]:
    if not path.exists():
        return {}
    try:
        names = json.loads(path.read_text("utf-8"))
        if not isinstance(names, dict) or any(
            not valid(k) or not isinstance(v, str) or len(v) > 32 for k, v in names.items()
        ):
            raise ValueError
        return names
    except (OSError, ValueError):
        raise AgentError("account_list") from None


def valid(profile: str) -> bool:
    return profile in PROFILES and (not profile.startswith("antigravity-"))


def registered(profile: str) -> bool:
    return valid(profile) and (profile in BASE or profile in _names(FILE))


def _items(names: dict[str, str]) -> list[dict[str, str]]:
    return [
        {"id": slot, "label": names.get(slot) or _label(base, index)}
        for base, limit in LIMITS.items()
        for index in range(limit)
        if (slot := _profile(base, index)) in BASE or slot in names
    ]


def manage(action: str, edit: Edit) -> dict:
    profile = edit.profile
    if not valid(profile):
        raise AgentError("account_isolation" if profile.startswith("antigravity-") else "profile")
    if action == "account-key":
        if (
            not edit.confirm
            or family(profile) != "deepseek"
            or not registered(profile)
            or not edit.key
        ):
            raise AgentError("confirm")
        from shiros.deepseek_bridge import configure

        configure(profile, edit.key)
        return {"saved": True}
    if edit.key is not None:
        raise AgentError("invalid")
    with _LOCK:
        names = _names(FILE)
        if action == "accounts":
            return {"items": _items(names), "limits": LIMITS}
        if not edit.confirm or action not in {"account-add", "account-name"}:
            raise AgentError("confirm")
        base = family(profile)
        if action == "account-add":
            if base != profile:
                raise AgentError("profile")
            slot = next(
                (
                    k
                    for i in range(LIMITS[base])
                    if (k := _profile(base, i)) not in BASE and k not in names
                ),
                None,
            )
            if not slot:
                raise AgentError("account_limit")
        else:
            if not registered(profile) or not edit.label:
                raise AgentError("profile")
            slot = profile
        if edit.label:
            from shiros.knowledge_base import _check_no_secrets

            try:
                _check_no_secrets(edit.label)
            except (ValueError, PermissionError):
                raise AgentError("sensitive") from None
        names[slot] = edit.label
        items = _items(names)
        labels = [e["label"].casefold() for e in items if family(e["id"]) == base]
        if len(labels) != len(set(labels)):
            raise AgentError("account_duplicate")
        FILE.parent.mkdir(parents=True, exist_ok=True)
        temp = FILE.with_suffix("." + uuid4().hex + ".tmp")
        try:
            temp.write_text(json.dumps(names, ensure_ascii=False), encoding="utf-8")
            temp.replace(FILE)
        finally:
            temp.unlink(missing_ok=True)
        return {"profile": slot, "items": items, "limits": LIMITS}
