"""Toolchain selection and actionable project diagnostics, without a database."""

import json
import os
import subprocess
from pathlib import Path

import pytest

from shiros import lean_verifier as lean


@pytest.mark.parametrize(
    ("live", "cached", "expected"),
    [
        ({"Err": "offline"}, "v4.35.0", "v4.35.0"),
        ({"Ok": "v4.35.0"}, "v4.36.0", "v4.35.0"),
        ({"Ok": "uninstalled"}, "v4.35.0", ""),
        ({"Err": "offline"}, None, ""),
    ],
)
def test_offline_elan_selects_only_its_active_installed_binary(
    monkeypatch, tmp_path, live, cached, expected
):
    suffix = ".exe" if os.name == "nt" else ""
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    elan = bin_dir / ("elan" + suffix)
    elan.touch()
    shim = bin_dir / ("lean" + suffix)
    os.link(elan, shim)
    paths = {}
    for name in ("v4.35.0", "v4.36.0"):
        path = tmp_path / name / "bin" / shim.name
        path.parent.mkdir(parents=True)
        path.touch()
        paths[name] = path
    cwd = tmp_path / "test-project"
    cwd.mkdir()
    state = {
        "toolchains": {
            "installed": [
                {"resolved_name": name, "path": str(path.parent.parent)}
                for name, path in paths.items()
            ],
            "resolved_active": {"live": live, "cached": cached},
        }
    }

    def run(cmd, **kwargs):
        assert cmd == [str(elan), "dump-state", "--no-net"]
        assert kwargs["cwd"] == cwd
        return subprocess.CompletedProcess(cmd, 0, json.dumps(state), "")

    monkeypatch.setattr(lean.subprocess, "run", run)
    active, error = lean._active_lean_path(shim, tmp_path, cwd)
    assert active == paths.get(expected)
    assert bool(error) == (not expected)
    custom = bin_dir / ("custom-lean" + suffix)
    custom.touch()
    assert lean._active_lean_path(custom, tmp_path, cwd) == (custom, "")


def test_discovery_probes_once_per_default_directory(monkeypatch, tmp_path):
    home = tmp_path / "elan"
    binary = home / "bin" / ("lean.exe" if os.name == "nt" else "lean")
    binary.parent.mkdir(parents=True)
    binary.touch()
    monkeypatch.setattr(lean, "ROOT", tmp_path)
    monkeypatch.setattr(lean, "LOCAL_ELAN", home)
    monkeypatch.setattr(lean, "LOCAL_WORKSPACES", tmp_path / "workspaces")
    monkeypatch.setattr(lean, "_DISCOVERY_CACHE", None)
    monkeypatch.setenv("SHIROS_LEAN_BIN", str(binary))
    monkeypatch.chdir(tmp_path)
    calls = []
    other = tmp_path / "other"
    other.mkdir()

    def run(cmd, *, cwd, **kwargs):
        assert cmd == [str(binary), "--version"]
        calls.append(cwd)
        if calls.count(cwd) > 1:
            raise subprocess.TimeoutExpired(cmd, timeout=8)
        ver = "4.35.0" if cwd == other else "4.36.0"
        return subprocess.CompletedProcess(cmd, 0, f"Lean (version {ver})", "")

    monkeypatch.setattr(lean.subprocess, "run", run)
    result = lean.discover_lean()
    assert calls == [tmp_path]
    assert result["toolchain"] == result["runtimes"]["standalone"]["toolchain"]
    assert result["available"] and result["runtimes"]["standalone"]["available"]

    calls.clear()
    monkeypatch.chdir(other)
    result = lean.discover_lean()
    assert sorted(calls) == sorted([tmp_path, other])
    assert result["toolchain"] == "Lean (version 4.35.0)"
    assert result["runtimes"]["standalone"]["toolchain"] == "Lean (version 4.36.0)"


def test_environment_exposes_build_tools_but_not_secrets(monkeypatch, tmp_path):
    git = tmp_path / "git-bin" / "git.exe"
    monkeypatch.setenv("API_KEY", "must-not-be-inherited")
    monkeypatch.setenv("PATH", "untrusted-extra-directory")
    monkeypatch.setattr(lean.shutil, "which", lambda name: str(git) if name == "git" else None)
    env = lean._lean_env(tmp_path / "elan", tmp_path / "lean-bin")
    assert str(git.parent) in env["PATH"].split(os.pathsep)
    assert "untrusted-extra-directory" not in env["PATH"]
    assert "API_KEY" not in env


def test_project_resolves_its_installed_version_not_the_default(monkeypatch, tmp_path):
    monkeypatch.setattr(lean, "LOCAL_WORKSPACES", tmp_path / "workspaces")
    project = lean.LOCAL_WORKSPACES / "example"
    project.mkdir(parents=True)
    (project / "lakefile.toml").write_text('name = "Example"', encoding="utf-8")
    (project / "lean-toolchain").write_text("leanprover/lean4:v4.35.0\n", encoding="utf-8")
    home = tmp_path / "elan"
    bin_dir = home / "toolchains" / "leanprover--lean4---v4.35.0" / "bin"
    bin_dir.mkdir(parents=True)
    binary = bin_dir / ("lean.exe" if os.name == "nt" else "lean")
    binary.touch()
    binary.with_name("lake.exe" if os.name == "nt" else "lake").touch()
    calls = []

    def run(command, **kwargs):
        calls.append((command, kwargs))
        return subprocess.CompletedProcess(command, 0, "Lean (version 4.35.0)\n", "")

    monkeypatch.setattr(lean.subprocess, "run", run)
    runtime = lean._workspace_runtime(
        {"elan_home": str(home), "lean_path": "default-4.36", "lake_path": "default-lake"},
        "example",
    )
    assert runtime["available"]
    assert runtime["toolchain"] == "Lean (version 4.35.0)"
    assert calls[0][0] == [str(binary), "--version"]
    assert calls[0][1]["cwd"] == project

    binary.unlink()
    calls.clear()
    runtime = lean._workspace_runtime({"elan_home": str(home)}, "example")
    assert not runtime["available"]
    assert "4.35.0" in runtime["message"]
    assert not calls  # No implicit Elan installation / network request.


@pytest.mark.parametrize("workspace", ["../escape", "a/b", "a\\b"])
def test_workspace_names_cannot_escape_the_library(workspace):
    with pytest.raises(ValueError, match="invalid_workspace"):
        lean._workspace_runtime({}, workspace)


def test_project_run_reports_effective_version_and_process_failure(monkeypatch, tmp_path):
    monkeypatch.setattr(lean, "LOCAL_WORKSPACES", tmp_path / "workspaces")
    monkeypatch.setattr(lean, "LOCAL_RUNS", tmp_path / "runs")
    project = lean.LOCAL_WORKSPACES / "example"
    project.mkdir(parents=True)
    runtime = {
        "available": True,
        "toolchain": "Lean (version 4.35.0)",
        "lean_path": str(tmp_path / "4.35" / "lean"),
        "lake_path": str(tmp_path / "4.35" / "lake"),
    }
    monkeypatch.setattr(
        lean,
        "discover_lean",
        lambda: {
            "available": True,
            "toolchain": "Lean (version 4.36.0)",
            "elan_home": None,
            "runtimes": {"example": runtime},
        },
    )
    calls = []

    def run(command, **kwargs):
        calls.append((command, kwargs))
        return subprocess.CompletedProcess(command, 1, "", "error: failed to execute 'git'")

    monkeypatch.setattr(lean.subprocess, "run", run)
    result = lean.run_lean_verification("theorem test : True := True.intro", workspace="example")
    assert result["toolchain"] == "Lean (version 4.35.0)"
    assert result["status"] == "failed"
    assert result["diagnostics"][0]["kind"] == "process"
    assert "git" in result["diagnostics"][0]["message"]
    assert calls[0][0][:3] == [runtime["lake_path"], "env", runtime["lean_path"]]
    assert calls[0][1]["cwd"] == project


def test_real_project_toolchain_switch(monkeypatch, tmp_path):
    info = lean.discover_lean()
    if not info["available"] or not info["elan_home"]:
        pytest.skip("Local Lean / Elan is unavailable")
    home = Path(info["elan_home"])
    if not (home / "toolchains" / "leanprover--lean4---v4.35.0").is_dir():
        pytest.skip("Pinned Lean 4.35.0 is not installed")
    monkeypatch.setattr(lean, "LOCAL_WORKSPACES", tmp_path / "workspaces")
    monkeypatch.setattr(lean, "LOCAL_RUNS", tmp_path / "runs")
    monkeypatch.setattr(lean, "_DISCOVERY_CACHE", None)
    project = lean.LOCAL_WORKSPACES / "pinned"
    project.mkdir(parents=True)
    (project / "lakefile.toml").write_text('name = "Smoke"\n', encoding="utf-8")
    (project / "lean-toolchain").write_text("leanprover/lean4:v4.35.0\n", encoding="utf-8")
    result = lean.run_lean_verification("theorem smoke : 1 + 1 = 2 := by rfl", workspace="pinned")
    assert result["status"] == "verified", result
    assert "version 4.35.0" in result["toolchain"]
    assert result["axioms"]["smoke"] == []
