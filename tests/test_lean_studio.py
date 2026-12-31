"""Lean studio regression tests. No data writes or network downloads."""

import threading
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from shiros import lean_studio as studio
from shiros import lean_verifier as lean


def project(**changes):
    params = dict(
        run_id=uuid4(),
        entry="Main",
        action="check",
        sources={
            "Main": "import Library\ntheorem applied (n : Nat) : P n := law n",
            "Library": "axiom P : Nat → Prop\naxiom law : ∀ n, P n",
        },
    )
    return studio.StudioRequest(**(params | changes))


@pytest.mark.parametrize(
    "name", ["../Main", "c:Main", "A.B", "NUL", "con", "com2", "Main/Main", "a b"]
)
def test_paths_and_reserved_modules_are_never_allowed(name):
    with pytest.raises(ValidationError):
        project(entry=name, sources={name: "def f := 1"})


def test_import_order_validation_and_local_execution_opt_in():
    assert studio._build_order(project()) == ["Library", "Main"]
    with pytest.raises(ValueError, match="cyclic_import"):
        studio._build_order(project(sources={"Main": "import Util", "Util": "import Main"}))
    with pytest.raises(ValidationError):
        project(action="run")
    with pytest.raises(ValidationError):
        project(action="run", confirm_local_execution="true")
    with pytest.raises(ValidationError):
        project(sources={"Main": "a", "MAIN": "b"})
    with pytest.raises(ValidationError):
        project(sources={"Main": "α" * lean.MAX_CODE_BYTES})
    with pytest.raises(ValidationError):
        project(sources={"Main": "def a := 1"}, arguments=["\0"])


def test_reject_entire_source_set_before_compilation(monkeypatch):
    monkeypatch.setattr(lean, "discover_lean", lambda: pytest.fail("should not start"))
    out = studio.build(
        project(sources={"Main": "def x := 0", "Other": '#eval IO.getEnv "TEST"'}),
        threading.Event(),
    )
    assert out["status"] == "rejected"
    assert out["diagnostics"][0]["module"] == "Other"


def test_unicode_theorem_and_section_dependency_audit():
    assert lean.extract_theorems(
        "namespace 世界\nsection\nend\ntheorem 一' : True := trivial\nend 世界"
    ) == ["世界.一'"]
    _, axioms, *_ = lean.parse_lean_diagnostics(
        '{"severity":"information","pos":{"line":9},'
        """"data":"'世界.一'' depends on axioms: [法则]"}""",
        "",
        6,
    )
    assert axioms == {"世界.一'": ["法则"]}


def test_endpoints_require_lean_permission(monkeypatch):
    from contextlib import nullcontext
    from types import SimpleNamespace

    app = FastAPI()
    engine = SimpleNamespace(connect=lambda: nullcontext(None))
    workflow = SimpleNamespace(_actor=lambda c, s, p: uuid4())

    def deny(*args):
        assert args[-1] == "lean_verify"
        raise PermissionError

    monkeypatch.setattr(studio, "DatabasePermissions", lambda _: SimpleNamespace(require=deny))
    monkeypatch.setattr(studio, "build", lambda *_: pytest.fail("must not run"))
    studio.mount_lean_studio(app, engine, workflow, uuid4())
    with TestClient(app) as client:
        assert (
            client.post("/ui-api/lean/studio", json=project().model_dump(mode="json")).status_code
            == 403
        )
        assert (
            client.post("/ui-api/lean/studio-stop", json={"run_id": str(uuid4())}).status_code
            == 403
        )


def test_real_program_dependencies_errors_and_cleanup(monkeypatch, tmp_path):
    if not lean.discover_lean()["available"]:
        pytest.skip("Lean 4 not installed")
    monkeypatch.setattr(lean, "LOCAL_RUNS", tmp_path)
    modules = project().sources
    modules["Main"] += "\ndef main (args : List String) : IO Unit := IO.println (args.length + 10)"
    request = project(
        action="run", confirm_local_execution=True, sources=modules, arguments=["A", "B"]
    )
    out = studio.build(request, threading.Event())
    assert out["status"] == "ran", out
    assert out["stdout"].strip() == "12"
    assert out["exit_code"] == 0
    assert out["modules"] == ["Library", "Main"]
    assert out["custom_axioms"] == ["P", "law"]
    assert out["axioms"]["Main.lean · applied"] == ["P", "law"]
    assert not list(tmp_path.iterdir())

    # An error in a dependency must not reach main.
    bad = studio.build(
        project(
            action="run",
            confirm_local_execution=True,
            sources=modules | {"Library": "def wrong : Nat := true"},
        ),
        threading.Event(),
    )
    assert bad["status"] == "failed"
    assert bad["stdout"] == "" and bad["diagnostics"][0]["module"] == "Library"
    assert not list(tmp_path.iterdir())

    unsafe = studio.build(
        project(
            action="run",
            confirm_local_execution=True,
            sources={
                "Main": "theorem incomplete : True := by sorry\n"
                'def main : IO Unit := IO.println "skipped"'
            },
        ),
        threading.Event(),
    )
    assert unsafe["status"] == "sorry" and unsafe["stdout"] == ""
    assert not list(tmp_path.iterdir())

    stop = threading.Event()
    stop.set()
    assert studio.build(request, stop)["status"] == "stopped"
    assert not list(tmp_path.iterdir())


def test_real_late_axiom_is_never_silently_skipped(monkeypatch, tmp_path):
    code = (
        "axiom law : True\n"
        + "".join(f"theorem proof_{i} : True := True.intro\n" for i in range(64))
        + "theorem finalClaim : True := law\n"
    )
    assert len(lean.extract_theorems(code)) == 65
    if not lean.discover_lean()["available"]:
        pytest.skip("Lean 4 not installed")
    monkeypatch.setattr(lean, "LOCAL_RUNS", tmp_path)
    for result, key in [
        (lean.run_lean_verification(code), "finalClaim"),
        (
            studio.build(project(sources={"Main": code}), threading.Event()),
            "Main.lean · finalClaim",
        ),
    ]:
        assert result["status"] == "verified", result
        assert result["audit_status"] == "complete" and not result["audit_missing"]
        assert result["custom_axioms"] == ["law"]
        assert result["axioms"][key] == ["law"]
        assert len(result["axioms"]) == 65


def test_oversized_audit_fails_before_build(monkeypatch):
    monkeypatch.setattr(lean, "discover_lean", lambda: pytest.fail("must not compile"))
    source = "".join(
        f"theorem proof_{i} : True := trivial\n" for i in range(lean.MAX_AUDIT_DECLARATIONS + 1)
    )
    request = project(action="run", confirm_local_execution=True, sources={"Main": source})
    program = studio.build(request, threading.Event())
    assert program["program_status"] == "not_started" and program["program_exit_code"] is None
    for result in [lean.run_lean_verification(source), program]:
        assert result["status"] == "failed"
        assert result["audit_status"] == "incomplete"
        assert result["audit_missing"][0].endswith(f"proof_{lean.MAX_AUDIT_DECLARATIONS}")
        assert "公理审计" in result["diagnostics"][0]["message"]
    monkeypatch.setattr(lean, "MAX_AUDIT_BYTES", 12)
    with pytest.raises(lean.AuditLimit):
        lean.extract_theorems("theorem abc : True := trivial")


def _fake_runtime(monkeypatch, tmp_path):
    import sys

    runtime = dict(available=True, toolchain="test", lean_path=sys.executable, lake_path=None)
    monkeypatch.setattr(lean, "LOCAL_RUNS", tmp_path)
    monkeypatch.setattr(
        lean, "discover_lean", lambda: {"runtimes": {"standalone": runtime}, "elan_home": None}
    )


def test_missing_compiler_audit_output_blocks_entry_and_proof(monkeypatch, tmp_path):
    _fake_runtime(monkeypatch, tmp_path)
    calls = []

    def empty(cmd, *_):
        calls.append(cmd)
        return 0, "", "", ""

    monkeypatch.setattr(studio, "_invoke", empty)
    monkeypatch.setattr(
        lean.subprocess, "run", lambda *a, **kw: lean.subprocess.CompletedProcess(a, 0, "", "")
    )
    code = "theorem demo : True := trivial\ndef main : IO Unit := pure ()"
    program = studio.build(
        project(action="run", confirm_local_execution=True, sources={"Main": code}),
        threading.Event(),
    )
    assert len(calls) == 1 and "--run" not in calls[0]
    assert program["compile_exit_code"] == 0
    assert program["program_status"] == "not_started" and program["exit_code"] is None
    for result in [program, lean.run_lean_verification(code)]:
        assert result["status"] == "failed"
        assert result["audit_status"] == "incomplete" and result["audit_missing"]
        assert result["diagnostics"][-1]["severity"] == "error"


@pytest.mark.parametrize("cancel", [True, False])
def test_queue_wait_can_stop_or_time_out(monkeypatch, tmp_path, cancel):
    import time

    _fake_runtime(monkeypatch, tmp_path)
    sem = threading.Semaphore(0)
    monkeypatch.setattr(lean, "_RUN_SEMAPHORE", sem)
    monkeypatch.setattr(studio, "_invoke", lambda *_: pytest.fail("must not start"))
    event = threading.Event()
    # Ensure a broken semaphore wait fails the test instead of hanging the suite.
    guard = threading.Timer(3, sem.release)
    guard.start()
    if cancel:
        threading.Timer(0.1, event.set).start()
    try:
        start = time.monotonic()
        out = studio.build(project(timeout_seconds=1), event)
        elapsed = time.monotonic() - start
        assert out["status"] == ("stopped" if cancel else "timeout")
        assert elapsed < (0.9 if cancel else 2)
        assert not list(tmp_path.iterdir())
        assert not sem.acquire(blocking=False)
    finally:
        guard.cancel()


def test_program_failure_is_distinct_from_successful_compile(monkeypatch, tmp_path):
    _fake_runtime(monkeypatch, tmp_path)
    monkeypatch.setattr(
        studio,
        "_invoke",
        lambda cmd, *_: (7, "output", "program error", "") if "--run" in cmd else (0, "", "", ""),
    )
    out = studio.build(
        project(
            action="run",
            confirm_local_execution=True,
            sources={"Main": "def main : IO Unit := pure ()"},
        ),
        threading.Event(),
    )
    assert out["audit_status"] == "complete" and out["compile_exit_code"] == 0
    assert out["status"] == out["program_status"] == "failed"
    assert out["exit_code"] == out["program_exit_code"] == 7
