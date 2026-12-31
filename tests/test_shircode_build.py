"""Verify source provenance and the build gates without fetching any dependencies."""

import argparse
import importlib.util
import io
import json
import shutil
from pathlib import Path

import pytest

_root = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location(
    "build_shircode", _root / "scripts/build_shircode.py"
)
assert _spec and _spec.loader
build = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(build)


@pytest.fixture
def engine(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    dest = tmp_path / "engine"
    shutil.copytree(
        build.ENGINE, dest, ignore=shutil.ignore_patterns("node_modules", "dist", ".git")
    )
    monkeypatch.setattr(build, "ENGINE", dest)
    return dest


def test_pinned_sources_and_notices(engine: Path) -> None:
    expected = build.sources()
    manifest = build.read(engine / "UPSTREAM.json")
    assert expected["upstream"] == manifest["commit"]
    assert expected["name"] == "ShirCode"
    assert expected["protocol"] == 1
    notices = (engine / build.NOTICE).read_text(encoding="utf8")
    assert (engine / "LICENSE").read_text(encoding="utf8").strip() in notices
    assert expected["upstream"] in notices
    assert f"Bun {build.BUN_VERSION}" in notices
    for name, version in build.read(engine / "package.json")["dependencies"].items():
        assert f"{name} {version}" in notices


def test_preserved_module_changed(engine: Path) -> None:
    source = engine / "src/effect/runner.ts"
    source.write_bytes(source.read_bytes() + b"// changed\n")
    with pytest.raises(build.BuildError, match="runner.ts"):
        build.sources()


def test_compilation_requires_upstream_runtime(engine: Path) -> None:
    meta = engine / "graph.json"
    meta.write_text('{"inputs":{"src/shircode.ts":{}}}', encoding="utf8")
    with pytest.raises(build.BuildError, match="上游模块"):
        build.notices(meta)


def test_inconsistent_dependencies(engine: Path) -> None:
    path = engine / "package-lock.json"
    lock = build.read(path)
    lock["packages"][""]["dependencies"]["zod"] = "invalid"
    path.write_text(json.dumps(lock), encoding="utf8")
    with pytest.raises(build.BuildError, match="锁文件"):
        build.sources()


def test_bun_sri_before_unpacking(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    dest = tmp_path / "bun.exe"
    monkeypatch.setattr(build.urllib.request, "urlopen", lambda *a, **kw: io.BytesIO(b"bad"))
    with pytest.raises(build.BuildError, match="SHA-512"):
        build.install_bun(dest)
    assert not dest.exists()


def test_check_before_execution(engine: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    dist = engine / "dist"
    dist.mkdir()
    (dist / "ShirCode.exe").write_bytes(b"wrong")
    (dist / "ShirCode.sha256").write_text("invalid", encoding="ascii")
    monkeypatch.setattr(build, "command", lambda *a, **kw: pytest.fail("unexpected execution"))
    with pytest.raises(build.BuildError, match="SHA-256"):
        build.build(argparse.Namespace(check=True, upstream=None))


def test_wrong_identity_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    expected = build.sources()
    data = json.dumps({**expected, "name": "OpenCode"}).encode()
    monkeypatch.setattr(build, "command", lambda *a, **kw: data)
    with pytest.raises(build.BuildError, match="身份"):
        build.verify(Path("ignored"), expected)
