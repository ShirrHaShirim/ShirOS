"""Tests for Academic Python Lab, Lean toolchain switching, and Art quotes."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from shiros import lean_verifier as lean
from shiros import python_runner as pyrun

WEB = Path(__file__).parents[1] / "src/shiros/apps/web"


def test_python_env_strips_secrets(monkeypatch, tmp_path):
    monkeypatch.setenv("OPENAI_API_KEY", "secret-should-not-leak")
    monkeypatch.setenv("DATABASE_URL", "postgres://secret")
    env = pyrun._python_env(tmp_path / "python.exe")
    assert "OPENAI_API_KEY" not in env
    assert "DATABASE_URL" not in env
    assert env["PYTHONUTF8"] == "1"
    assert env["MPLBACKEND"] == "Agg"


def test_python_discovery_unique_ids_and_execution():
    info = pyrun.discover_python(refresh=True)
    assert info["available"] is True
    ids = [e["id"] for e in info["environments"]]
    assert len(ids) == len(set(ids)), f"Duplicate python env ids: {ids}"

    res = pyrun.run_python_code(
        "display_table(['a', 'b'], [['1', '2']], title='demo')\n"
        "display_latex(r'\\zeta(2) = \\frac{\\pi^2}{6}', title='basel')\n"
        "print('hello-academic')\n"
        "21 * 2\n"
    )
    assert res["status"] == "ok", res
    assert "hello-academic" in res["stdout"]
    assert "42" in res["stdout"]
    assert len(res["rich_outputs"]) == 2
    assert res["rich_outputs"][0]["kind"] == "table"
    assert res["rich_outputs"][1]["kind"] == "latex"

    err = pyrun.run_python_code("x = 1\ny = 2\nz = 1 / 0\n")
    assert err["status"] == "error"
    assert err["error"]["type"] == "ZeroDivisionError"
    assert err["error"]["line"] == 3


def test_python_academic_scientific_stack_if_present():
    info = pyrun.discover_python()
    acad = next((e for e in info["environments"] if e["id"] == "academic"), None)
    if not acad or not acad["available"]:
        pytest.skip("Dedicated academic venv not present")
    res = pyrun.run_python_code(
        "import sympy as sp, numpy as np, matplotlib.pyplot as plt\n"
        "x = sp.Symbol('x')\n"
        "display_latex(sp.diff(sp.sin(x**2), x))\n"
        "fig, ax = plt.subplots(figsize=(3, 2))\n"
        "ax.plot(np.linspace(0, 1, 10), np.linspace(0, 1, 10))\n",
        env_name="academic",
    )
    assert res["status"] == "ok", res
    assert res["rich_outputs"][0]["kind"] == "latex"
    assert len(res["images"]) == 1
    assert res["images"][0]["mime"] == "image/png"


def test_lean_standalone_toolchain_switch():
    info = lean.discover_lean(refresh=True)
    if not info["available"] or len(info.get("toolchains", [])) < 2:
        pytest.skip("Multiple local Elan toolchains not installed")
    non_default = next((t for t in info["toolchains"] if not t["is_default"]), None)
    assert non_default is not None
    res = lean.run_lean_verification(
        "theorem tc_ok : 3 + 4 = 7 := rfl\n",
        workspace="standalone",
        toolchain=non_default["id"],
    )
    assert res["status"] == "verified", res
    assert non_default["version"] in res["toolchain"]


def test_art_quotes_library_has_over_200_unique_entries():
    text = (WEB / "art-quotes.js").read_text(encoding="utf-8")
    ids = re.findall(r"id:'([^']+)'", text)
    assert len(ids) >= 204
    assert len(ids) == len(set(ids))
    for preserved in ("wilde-art", "kandinsky-colour", "shelley-poets", "keats-beauty"):
        assert preserved in ids
