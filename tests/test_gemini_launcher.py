"""Fixed endpoint selection must never fall back to a temporary tunnel on bad config."""

import importlib.util
import json
from pathlib import Path

import pytest

_spec = importlib.util.spec_from_file_location(
    "gemini_launcher_under_test", Path(__file__).resolve().parents[1] / "scripts/gemini_mcp.py"
)
assert _spec and _spec.loader
launcher = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(launcher)


def test_fixed_endpoint_survives_start_defaults_and_explicit_overrides(tmp_path, monkeypatch):
    monkeypatch.setattr(launcher, "STATE", tmp_path)
    assert launcher.start_endpoint(None, None) == (None, 8015)
    (tmp_path / "fixed-endpoint.json").write_text(
        json.dumps({"origin": "https://device.example.ts.net", "port": 8017})
    )
    assert launcher.start_endpoint(None, None) == ("https://device.example.ts.net", 8017)
    assert launcher.start_endpoint(None, 8020) == ("https://device.example.ts.net", 8020)
    assert launcher.start_endpoint("https://other.example", None) == ("https://other.example", 8015)


@pytest.mark.parametrize(
    "config",
    [
        [],
        {},
        {"origin": "http://example.com", "port": 8017},
        {"origin": "https://example.com/mcp", "port": 8017},
        {"origin": "https://example.com", "port": True},
        {"origin": "https://example.com", "port": "8017"},
        {"origin": "https://example.com", "port": 80},
    ],
)
def test_bad_fixed_endpoint_fails_closed(tmp_path, monkeypatch, config):
    monkeypatch.setattr(launcher, "STATE", tmp_path)
    (tmp_path / "fixed-endpoint.json").write_text(json.dumps(config))
    with pytest.raises(ValueError):
        launcher.start_endpoint(None, None)
