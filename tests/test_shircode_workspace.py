"""Temporary workspaces only. The tests never inspect the real project tree."""

import json
import os
from pathlib import Path

import pytest

from shiros import shircode_workspace as ws


@pytest.fixture
def root(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Path:
    source = tmp_path / "Code"
    source.mkdir()
    monkeypatch.setenv("SHIROS_CODE_WORKSPACES", json.dumps({"研究": str(source)}))
    return source


def put(path: Path, value: str) -> None:
    path.parent.mkdir(exist_ok=True, parents=True)
    path.write_text(value, encoding="utf8")


@pytest.mark.parametrize("raw", ["", "{", "[]", "null", '{"a":"relative","b":3}'])
def test_invalid_env_denies_all(raw: str, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SHIROS_CODE_WORKSPACES", raw)
    assert ws.list_workspaces() == []
    with pytest.raises(PermissionError):
        ws.authorized_root("research")


def test_paths_are_not_capabilities(root: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    assert ws.list_workspaces() == ["研究"]
    assert ws.authorized_root("研究") == root
    with pytest.raises(PermissionError):
        ws.authorized_root(str(root))
    for sub in (root.parent, root / "src", root / ".."):
        with pytest.raises(PermissionError):
            ws.inspect_project(sub, "x")
    monkeypatch.delenv("SHIROS_CODE_WORKSPACES")
    with pytest.raises(PermissionError):
        ws.inspect_project(root, "x")


def test_project_files_branch_and_priority(root: Path) -> None:
    put(root / ".git/HEAD", "ref: refs/heads/研究/v2\n")
    put(root / ".git/refs/heads/研究/v2", "12345678abcdefab" + "a" * 24)
    put(root / ".git/config", '[filter "code"]\nclean = should_never_run')
    put(root / "src/算法.lean", "def twice (v : Nat) := v + v")
    put(root / "src/other.py", "def future_arch():\n    return 2")
    for i in range(90):
        put(root / f"{i}.py", f"print({i})")
    result = ws.inspect_project(root, "请检查 src/算法.lean 并审查 other.py")
    assert "def twice" in result and "future_arch" in result
    assert "研究/v2 · 12345678abcd" in result and "should_never_run" not in result
    assert str(root) not in result and len(result) <= 4000


def test_hidden_ignored_private_and_oversize(root: Path) -> None:
    put(root / ".git/info/exclude", "excluded.py\n")
    put(root / ".gitignore", "tmp/\ngenerated.*\n")
    put(root / "src/.gitignore", "*_skip.py\n")
    put(root / "src/application.py", "def allowed_fn(): return 42")
    hidden = (
        "tmp/module.py",
        "generated.py",
        "src/generated.py",
        "src/task_skip.py",
        "excluded.py",
        "node_modules/lib.js",
        ".local/read.py",
        ".env",
        "dev.env.py",
        "tokens.ts",
        "private_key.py",
        "credentials.py",
        "app.log",
    )
    for name in hidden:
        put(root / name, "do_not_return")
    for i, value in enumerate(
        (
            'APP_ACCESS_TOKEN="do_not_return"',
            '"password": "do_not_return"',
            'service = "https://test:do_not_return@localhost/"',
            's = "ghp_do_not_return123456789123456789"',
            'encoded = "api%5Fkey%3Ddo_not_return"',
            'do_not_return = "..."\n' * 8000,
            "do_not_return\x00",
        )
    ):
        put(root / f"reject{i}.py", value)
    result = ws.inspect_project(root, "do_not_return allowed_fn")
    assert "allowed_fn" in result
    assert "do_not_return" not in result and "reject" not in result
    assert all(name not in result for name in hidden)


def test_links_and_traversal_are_invisible(root: Path) -> None:
    external = root.parent / "outside.py"
    put(external, "no_external_text")
    (root / "hard.py").hardlink_to(external)
    data = ws.inspect_project(root, "../outside.py hard.py no_external_text")
    assert "hard.py" not in data and "no_external_text" not in data


def test_symlink_and_its_parent_are_denied(root: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    other = root.parent / "outside"
    put(other / "data.py", "external_code")
    try:
        (root / "redirect").symlink_to(other, target_is_directory=True)
        (root / "data.py").symlink_to(other / "data.py")
    except OSError:
        pytest.skip("user does not have symlink permission")
    assert "external_code" not in ws.inspect_project(root, "data.py")
    monkeypatch.setenv("SHIROS_CODE_WORKSPACES", json.dumps({"x": str(root / "redirect")}))
    assert ws.list_workspaces() == []


def test_worktree_gitfile_does_not_follow_external_metadata(root: Path) -> None:
    put(root / ".git", f"gitdir: {root.parent}")
    put(root / "file.py", "invisible_for_linked_worktree")
    assert "invisible_for_linked_worktree" not in ws.inspect_project(root, "file.py")


@pytest.mark.skipif(os.name != "nt", reason="Windows reparse points")
def test_junctions_at_any_level_are_rejected(root: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import _winapi

    other = root.parent / "elsewhere"
    put(other / "src/hidden.py", "junction_contents")
    junction = root / "portal"
    _winapi.CreateJunction(str(other), str(junction))
    try:
        assert "junction_contents" not in ws.inspect_project(root, "hidden.py")
        monkeypatch.setenv("SHIROS_CODE_WORKSPACES", json.dumps({"x": str(junction / "src")}))
        assert ws.list_workspaces() == []
    finally:
        junction.rmdir()


def test_query_does_not_control_git_or_shell(root: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import subprocess

    put(root / ".git/HEAD", "ref: refs/heads/../../../../outside")
    put(root / "src/entry.py", "def example(): pass")
    monkeypatch.setattr(subprocess, "Popen", lambda *_a, **_k: pytest.fail("started process"))
    out = ws.inspect_project(root, "entry.py && git anything")
    assert "def example" in out and "outside" not in out


def test_ignored_unreadable_policy_fails_closed(root: Path) -> None:
    put(root / "module/.gitignore", "# h\x00")
    put(root / "module/h.py", "invisible")
    put(root / "can_see.py", "visible")
    out = ws.inspect_project(root, "h.py can_see.py")
    assert "invisible" not in out and "visible" in out


def test_matching_excerpt_has_line_and_stays_bounded(root: Path) -> None:
    for n in range(10):
        put(root / f"trial{n}.py", "x = 1\n" * 200 + "def exact():\n" + "    pass\n" * 400)
    answer = ws.inspect_project(root, "exact")
    assert "def exact" in answer and "· L" in answer and len(answer) <= 4000
