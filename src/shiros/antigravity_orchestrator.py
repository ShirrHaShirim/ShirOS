"""Documented Antigravity roles, narrowed to variants in the active ACP catalog."""

from __future__ import annotations

import json
from typing import Any

from shiros.agent_transport import AgentError

# https://antigravity.google/docs/models/#orchestrator
PRESETS = {
    "gemini-pro-orchestrator-neon": "gemini-4-neon",
    "gemini-pro-orchestrator": "gemini-4-carbon",
}
ROLES = {
    "planner": ("gemini-4-neon", "gemini-4-carbon", "gemini-4-argon", "claude-opus-5-5"),
    "executor": ("gemini-helium", "gemini-4-hydrogen", "gemini-4-neon", "claude-sonnet-5-5"),
}
EFFORTS = ("none", "low", "medium", "high", "xhigh", "max")


def add_choices(caps: dict[str, dict[str, Any]]) -> None:
    """The preset itself has no thought_level. Its two underlying models do."""
    choices = {
        role + "s": [model for model in models if caps.get(model, {}).get("efforts")]
        for role, models in ROLES.items()
    }
    if all(choices.values()):
        for preset, planner in PRESETS.items():
            if preset in caps:
                caps[preset]["orchestrator"] = {**choices, "preset": planner}


def check(selection: dict[str, str], caps: dict[str, dict[str, Any]] | None = None) -> None:
    """Only exact, role-specific model IDs can enter a CLI settings object."""
    if not isinstance(selection, dict) or selection.keys() != ROLES.keys():
        raise AgentError("orchestrator")
    for role, value in selection.items():
        if not isinstance(value, str):
            raise AgentError("orchestrator")
        model, _, level = value.rpartition("-")
        if model not in ROLES[role] or level not in EFFORTS:
            raise AgentError("orchestrator")
        if caps is not None and level not in caps.get(model, {}).get("efforts", []):
            raise AgentError("orchestrator")


def command(args: list[str], selection: dict[str, str]) -> list[str]:
    """Apply the CLI's in-memory overlay to one disposable ACP process, never settings.json."""
    check(selection)
    settings = json.dumps({"orchestrator": selection}, separators=(",", ":"))
    # --settings is a root flag. Start this request's ACP worker directly so the
    # override cannot be lost when a front process re-execs itself for a session.
    return [args[0], "--settings", settings, *(a for a in args[1:] if a != "--process-per-session")]
