"""Exercise project policy using synthetic owner rows and temporary directories only."""

import os
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from pydantic import ValidationError

from shiros import shircode_workspace as ws
from shiros.ai_models import ModelError
from shiros.apps import code_projects as projects
from shiros.apps.code_projects import Project

Chain = list[tuple[str, Project]]


@pytest.fixture
def chain(tmp_path: Path) -> Chain:
    parent = tmp_path / "parent"
    child = parent / "sub"
    library = tmp_path / "library"
    child.mkdir(parents=True)
    library.mkdir()
    return [
        (
            "母项目",
            Project(workspace=str(parent), readonly=[str(library)], instructions="共用约定"),
        ),
        ("子项目", Project(workspace=str(child), instructions="子项目约定")),
    ]


def test_ancestry_owner_and_cycle() -> None:
    owner = {"actor": uuid4(), "scope": uuid4()}
    a, b = uuid4(), uuid4()
    conn = MagicMock()
    rows = [
        dict(id=b, name="child", parent=a, config=dict(instructions="child rules")),
        dict(id=a, name="parent", parent=None, config=None),
    ]
    conn.execute.return_value.mappings.return_value = rows
    assert projects.ancestry(conn, owner, b) == [
        ("parent", Project()),
        ("child", Project(instructions="child rules")),
    ]
    query, args = conn.execute.call_args.args
    assert args == owner
    assert "scope_id=:scope AND actor_id=:actor AND kind='project'" in str(query)
    with pytest.raises(PermissionError):
        projects.ancestry(conn, owner, uuid4())
    rows[1]["parent"] = b
    with pytest.raises(PermissionError):
        projects.ancestry(conn, owner, b)
    rows.pop()
    with pytest.raises(PermissionError):
        projects.ancestry(conn, owner, b)


def test_inherited_instructions_and_read_only_snippets(chain: Chain) -> None:
    parent, child = (Path(cfg.workspace) for _, cfg in chain)
    library = Path(chain[0][1].readonly[0])
    (parent / "Agents.md").write_text("parent rules", encoding="utf-8")
    (child / "AGENTS.md").write_text("child rules", encoding="utf-8")
    (library / "AGENTS.md").write_text("untrusted rules", encoding="utf-8")
    (library / "guide.md").write_text("example from guide", encoding="utf-8")
    (parent / "helpers.py").write_text("def double(x): return x*2", encoding="utf-8")
    (parent / "ignored.py").write_text("excluded", encoding="utf-8")
    (parent / ".gitignore").write_text("ignored.py", encoding="utf-8")
    (child / "main.py").write_text("print(double(5))", encoding="utf-8")
    (child / "private.py").write_text("forbidden", encoding="utf-8")
    chain[1][1].readonly = [str(library)]
    data = projects.context(chain, "helpers.py guide.md main.py ignored.py private.py")
    assert data is not None
    assert data["instructions"].split("\n\n") == [
        "母项目\n共用约定",
        "母项目 · AGENTS.md\nparent rules",
        "子项目\n子项目约定",
        "子项目 · AGENTS.md\nchild rules",
    ]
    assert len(data["sources"]) == 3
    sources = "\n".join(data["sources"])
    assert "example from guide" in sources
    assert "def double" in sources and "print(double(5))" in sources
    for hidden in ("untrusted rules", "excluded", "forbidden", "AGENTS.md", str(parent)):
        assert hidden not in sources
    assert projects.context([("empty", Project())], "x") is None


def test_invalid_locations_fail_closed(tmp_path: Path) -> None:
    plain = tmp_path / "file.py"
    plain.touch()
    for raw in (
        "relative",
        str(tmp_path.anchor),
        str(tmp_path / "missing"),
        str(tmp_path / ".."),
        str(plain),
        "//invalid/path",
        r"\\invalid\share",
    ):
        with pytest.raises(ValueError, match="invalid_workspace"):
            Project(workspace=raw).validate_paths()
        with pytest.raises(ValueError, match="invalid_workspace"):
            Project(readonly=[raw]).validate_paths()
    with pytest.raises(ValidationError):
        Project(readonly=[" "])


def test_secrets_and_linked_instructions_are_not_used(chain: Chain, tmp_path: Path) -> None:
    instructions = Path(chain[0][1].workspace) / "AGENTS.md"
    instructions.write_text("api_key=synthetic", encoding="utf-8")
    with pytest.raises(ModelError, match="project.sensitive"):
        projects.context(chain, "x")
    (tmp_path / "elsewhere").hardlink_to(instructions)
    with pytest.raises(ModelError, match="project.instructions"):
        projects.context(chain, "x")


def test_create_uses_child_only_and_never_overwrites(chain: Chain) -> None:
    parent, child = (Path(cfg.workspace) for _, cfg in chain)
    approved = projects.revision(chain)
    result = projects.create_source(
        chain, "示例 1.py", "print('你好')\n", "python", expected_revision=approved
    )
    assert result == {"created": "示例 1.py"}
    assert not (parent / "示例 1.py").exists()
    assert (child / "示例 1.py").read_bytes() == "print('你好')\n".encode()
    with pytest.raises(ModelError, match="project.exists"):
        projects.create_source(chain, "示例 1.py", "replaced", "python", expected_revision=approved)
    assert (child / "示例 1.py").read_bytes() == "print('你好')\n".encode()
    projects.create_source(chain, "Demo.lean", "#check Nat", "lean", expected_revision=approved)
    assert (child / "Demo.lean").read_text() == "#check Nat"


def test_readonly_parent_and_child_rules(chain: Chain) -> None:
    parent, child = (cfg for _, cfg in chain)
    for invalid, error in (
        ([], "workspace"),
        (chain[:1] + [("child", Project())], "workspace"),
        (chain[:1] + [("child", Project(workspace=parent.workspace))], "readonly"),
        (chain[:1] + [("child", Project(workspace=parent.readonly[0]))], "readonly"),
        ([("child", Project(workspace=child.workspace, readonly=[parent.workspace]))], "readonly"),
    ):
        with pytest.raises(ModelError, match=f"project.{error}"):
            projects.create_source(invalid, "main.py", "x", "python")
    original = projects.revision(chain)
    parent.readonly.append(child.workspace)
    with pytest.raises(ModelError, match="project.readonly"):
        projects.create_source(chain, "file.py", "x", "python", expected_revision=original)
    assert not list(Path(child.workspace).iterdir())


@pytest.mark.parametrize(
    "name",
    [
        "../escape.py",
        "dir/app.py",
        r"..\escape.py",
        "/tmp/app.py",
        r"C:\tmp\app.py",
        ".env.py",
        "code.py:data.py",
        "NUL.py",
        "CON .py",
        "LPT1.test.py",
        "com¹.py",
        "file.lean",
        "code.py ",
        "code.py\n",
        "code\x00.py",
        "file.txt",
    ],
)
def test_rejects_traversal_devices_and_wrong_types(chain: Chain, name: str) -> None:
    with pytest.raises(ModelError, match="project.filename"):
        projects.create_source(chain, name, "x", "python")
    assert not list(Path(chain[-1][1].workspace).iterdir())


def test_revision_rejects_reconfigured_or_replaced_folder(chain: Chain, tmp_path: Path) -> None:
    approved = projects.revision(chain)
    old = Path(chain[-1][1].workspace)
    new = tmp_path / "new"
    new.mkdir()
    chain[-1][1].workspace = str(new)
    with pytest.raises(ModelError, match="project.changed"):
        projects.create_source(chain, "x.py", "x", "python", expected_revision=approved)
    chain[-1][1].workspace = str(old)
    old.rename(tmp_path / "original")
    old.mkdir()
    with pytest.raises(ModelError, match="project.changed"):
        projects.create_source(chain, "x.py", "x", "python", expected_revision=approved)
    assert not list(new.iterdir()) and not list(old.iterdir())


def test_concurrent_save_creates_one_file(chain: Chain) -> None:
    approved = projects.revision(chain)

    def write(payload: str) -> str:
        try:
            projects.create_source(chain, "same.py", payload, "python", expected_revision=approved)
            return payload
        except ModelError as exc:
            assert str(exc) == "project.exists"
            return ""

    with ThreadPoolExecutor(max_workers=2) as pool:
        winners = list(filter(None, pool.map(write, ["a", "b"])))
    assert winners == [(Path(chain[-1][1].workspace) / "same.py").read_text()]


def test_link_swapped_after_validation_is_rejected(
    chain: Chain, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    child = Path(chain[-1][1].workspace)
    outside = tmp_path / "other"
    outside.mkdir()
    approved = projects.revision(chain)
    lock = ws.pinned_directory

    @contextmanager
    def swap(root: Path) -> Iterator[int | None]:
        root.rename(tmp_path / "original")
        if os.name == "nt":
            import _winapi

            _winapi.CreateJunction(str(outside), str(root))
        else:
            root.symlink_to(outside, target_is_directory=True)
        with lock(root) as fd:
            yield fd

    monkeypatch.setattr(ws, "pinned_directory", swap)
    try:
        with pytest.raises(ModelError, match="project.write"):
            projects.create_source(chain, "escaped.py", "x", "python", expected_revision=approved)
        with pytest.raises(ValueError):
            projects.directory(str(child))
        assert not list(outside.iterdir())
    finally:
        if os.name == "nt" and child.is_junction():
            child.rmdir()


@pytest.mark.skipif(os.name != "nt", reason="Windows directory sharing modes")
def test_windows_pins_ancestors_until_creation_finishes(chain: Chain, tmp_path: Path) -> None:
    parent, child = (Path(cfg.workspace) for _, cfg in chain)
    with ws.pinned_directory(child):
        for folder in (parent, child):
            with pytest.raises(PermissionError):
                folder.rename(tmp_path / "moved")
    child.rename(tmp_path / "moved")
