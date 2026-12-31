"""ShirCode boundary tests. No provider, editor or production store is needed."""

import asyncio
import json

import pytest

from shiros import shircode
from shiros.ai_models import PolicyDenied, Profile, Settings
from shiros.shircode import CodeRequest, proposal, syntax_check


@pytest.mark.parametrize(
    "reply, warnings",
    [
        ("~~~python\nprint(1)\n~~~", []),
        ("```lean\n#eval 1\n```", []),
        ("```python\nprint(1)\n```\n```python\nprint(2)\n```", []),
        ("```python\nprint(1)\n```", ["chat.output_limit"]),
        ("```python\nprint(1)", []),
        ("```python\n\x00\n```", []),
    ],
)
def test_invalid_proposal_is_display_only(reply, warnings):
    req = CodeRequest(language="python", task="revise", code="pass")
    assert proposal(reply, req, warnings) is None


def test_keep_newline_and_only_offer_edits_for_edit_tasks():
    req = CodeRequest(language="python", task="revise", code="pass\n")
    reply = "```py\r\nprint(1)\r\n```"
    assert proposal(reply, req, []) == "print(1)\n"
    assert proposal(reply, req.model_copy(update={"task": "explain"}), []) is None


def test_syntax_check_never_runs_top_level_code(tmp_path):
    path = tmp_path / "unexpected.txt"
    source = f"from pathlib import Path\nPath({str(path)!r}).touch()"
    assert syntax_check(source) == {"ok": True}
    assert not path.exists()
    error = syntax_check(source + "\nprint(")
    assert error["line"] == 3 and not error["ok"]


def test_external_profile_requires_explicit_confirmation():
    settings = Settings()
    settings.profiles["remote"] = Profile(
        provider="opencode",
        enabled=True,
        base="https://example.invalid",
        allow={"query", "attachment"},
    )
    req = CodeRequest(language="lean", task="review", code="#eval 42")
    with pytest.raises(PolicyDenied, match="external_confirmation"):
        shircode.run(req, settings, "remote")
    with pytest.raises(PolicyDenied, match="shircode_profile"):
        shircode.run(req, settings, "does-not-exist")
    assert shircode.run(req, settings, "GGUF").status_code == 200


def test_bound_route_never_falls_back_or_mutates_settings(monkeypatch):
    settings = Settings()
    settings.profiles["studio"] = Profile(provider="opencode", enabled=True, fallback="GGUF")
    req = CodeRequest(language="python", task="revise", code="pass", diagnostics="review")
    seen = []

    class Runtime:
        def __init__(self, route):
            self.calls, self.warnings = [], []
            seen.append(route)

        def chat(self, role, system, prompt, grants):
            assert grants == {"query", "attachment"}
            assert json.loads(prompt)["diagnostics"] == "review"
            yield "```py\n"
            yield "print(42)\n```"

    monkeypatch.setattr(shircode, "Runtime", Runtime)
    response = shircode.run(req, settings, "studio")

    async def read():
        return [json.loads(line) async for line in response.body_iterator]

    events = asyncio.run(read())
    assert events[-1]["done"] and events[-1]["code"] == "print(42)"
    assert seen[0].roles["chat"] == "studio" and not seen[0].profiles["studio"].fallback
    assert settings.roles["chat"] == "GGUF" and settings.profiles["studio"].fallback == "GGUF"
