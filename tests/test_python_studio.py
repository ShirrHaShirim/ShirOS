"""Python studio runner regressions. No live repository, profiles or DB writes."""

import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from uuid import UUID, uuid4

import pytest
from pydantic import ValidationError
from sqlalchemy import create_engine, event, text

from shiros import python_runner as runner


@pytest.fixture(autouse=True)
def isolated_python(monkeypatch, tmp_path):
    monkeypatch.setattr(runner, "LOCAL_PYTHON_RUNS", tmp_path / "runs")
    monkeypatch.setattr(
        runner,
        "discover_python",
        lambda **kwargs: {
            "available": True,
            "_executables": {"isolated": sys.executable},
            "environments": [{"id": "isolated", "version": sys.version.split()[0]}],
            "default_env": "isolated",
        },
    )


def test_editor_has_source_and_input_without_eager_scientific_imports():
    result = runner.run_python_code(
        "import sys\n"
        "assert 'matplotlib' not in sys.modules and 'sympy' not in sys.modules\n"
        "assert open(__file__, encoding='utf-8').read().startswith('import sys')\n"
        "print(input(), input())\n"
        "6 * 7",
        stdin="甲\n乙\n",
    )
    assert result["status"] == "ok", result
    assert result["stdout"] == "甲 乙\n42\n"
    assert not list(runner.LOCAL_PYTHON_RUNS.iterdir())


def test_diagnostics_use_python_character_offsets_and_show_source():
    result = runner.run_python_code('pass\n名称 = "🍃"; x = 1 / 0')
    assert result["error"]["line"] == 2
    if sys.version_info >= (3, 11) and not sys.flags.optimize:
        assert result["error"]["column"] == len('名称 = "🍃"; x = ') + 1
    assert '名称 = "🍃"; x = 1 / 0' in result["stderr"]
    syntax = runner.run_python_code("pass\nif True print(0)\n")
    assert syntax["error"]["line"] == 2
    assert syntax["error"]["column"] == 9


def test_timeout_retains_output_and_capped_pipes_continue_draining():
    result = runner.run_python_code(
        "import sys,time\n"
        "print('α'*140000)\n"
        "print('中'*140000,file=sys.stderr)\n"
        "time.sleep(8)\n",
        timeout_seconds=2,
    )
    assert result["status"] == "timeout"
    assert result["error"]["line"] == 0  # No bogus jump to line one
    assert result["stdout"] == "α" * runner.MAX_OUTPUT_CHARS
    assert result["stderr"] == "中" * runner.MAX_OUTPUT_CHARS
    assert set(result["truncated"]) == {"stdout", "stderr"}
    assert not list(runner.LOCAL_PYTHON_RUNS.iterdir())


def test_cancel_only_acting_user_and_scope_and_remove_handle(monkeypatch, tmp_path):
    actor, scope, run_id = uuid4(), uuid4(), uuid4()
    monkeypatch.setattr(runner.PythonLabService, "_require_run", lambda self: None)
    service = runner.PythonLabService(None, actor, scope)
    request = runner.PythonStopRequest(run_id=run_id)
    ready = tmp_path / "ready"
    script = (
        "import time, pathlib\n"
        "print('started')\n"
        f"pathlib.Path({str(ready)!r}).touch()\n"
        "time.sleep(10)\n"
    )
    job = runner.PythonRunRequest(code=script, run_id=run_id, stdin="stdin-private")
    with ThreadPoolExecutor(max_workers=1) as executor:
        future = executor.submit(service.run, job)
        deadline = time.monotonic() + 6
        while not ready.is_file() and time.monotonic() < deadline:
            time.sleep(0.02)
        assert ready.exists()
        for who, where in [(actor, uuid4()), (uuid4(), scope)]:
            other = runner.PythonLabService(None, who, where)
            assert not other.stop(request)["stopped"]
        with pytest.raises(ValueError, match="already_running"):
            service.run(job)
        assert not future.done()
        assert service.stop(request)["stopped"]
        result = future.result(timeout=3)
    assert result["status"] == "stopped" and result["stdout"] == "started\n"
    assert not service.stop(request)["stopped"]
    assert result["used_stdin"] and "stdin-private" not in service._history_path().read_text()
    assert not list(runner.LOCAL_PYTHON_RUNS.glob("run-*"))
    assert not list(runner.LOCAL_PYTHON_RUNS.glob("*.tmp"))


def test_stop_checks_permissions_and_run_input_limits(monkeypatch):
    def deny(self):
        raise PermissionError

    monkeypatch.setattr(runner.PythonLabService, "_require_run", deny)
    with pytest.raises(PermissionError):
        service = runner.PythonLabService(None, uuid4(), uuid4())
        service.stop(runner.PythonStopRequest(run_id=uuid4()))
    with pytest.raises(ValidationError):
        runner.PythonRunRequest(code="1", stdin="x" * 64001)


@pytest.fixture
def history_accounts(monkeypatch):
    """Synthetic grants plus immutable bootstrap evidence, entirely in memory."""
    engine = create_engine("sqlite://")
    owner, reader = uuid4(), uuid4()
    scope = uuid4()
    sibling = UUID(str(scope)[:8] + str(uuid4())[8:])
    monkeypatch.setattr(runner, "os_principal", lambda: "unix:1")

    @event.listens_for(engine, "before_cursor_execute", retval=True)
    def bind_ids(conn, cursor, statement, parameters, context, executemany):
        return statement, tuple(str(x) if isinstance(x, UUID) else x for x in parameters)

    with engine.begin() as c:
        for ddl in (
            "local_identities(id, principal)",
            "local_grants(actor_id, scope_id, role)",
            "review_audit(actor_id, scope_id, subject_id, action)",
            "client_capability_grants(actor_id, scope_id, capability)",
        ):
            c.exec_driver_sql("CREATE TABLE " + ddl)
        params = {"a": owner, "b": reader, "s": scope}
        c.execute(
            text("INSERT INTO local_identities VALUES (:a,'unix:1'), (:b,'unix:2')"), params
        )
        c.execute(
            text("INSERT INTO local_grants VALUES (:a,:s,'owner'), (:b,:s,'reader')"), params
        )
        c.execute(text("INSERT INTO review_audit VALUES (:a,:s,:a,'bootstrap')"), params)

    yield (
        runner.PythonLabService(engine, owner, scope),
        runner.PythonLabService(engine, reader, scope),
        runner.PythonLabService(engine, owner, sibling),
    )
    engine.dispose()


def _legacy_file(service):
    runner.LOCAL_PYTHON_RUNS.mkdir(exist_ok=True)
    path = runner.LOCAL_PYTHON_RUNS / f"history-{str(service.scope)[:8]}.json"
    path.write_text(json.dumps([{"id": "old", "code": "old-private", "status": "ok"}]))
    return path


def _grant_sibling(service):
    with service.engine.begin() as c:
        c.execute(
            text("INSERT INTO local_grants VALUES (:a,:s,'owner')"),
            {"a": service.actor, "s": service.scope},
        )


def test_history_is_private_even_with_read_permission_and_matching_prefix(history_accounts):
    owner, reader, sibling = history_accounts
    _grant_sibling(sibling)
    owner._save_history_entry({"id": "a", "code": "private", "status": "ok"})
    assert str(owner.scope) in owner._history_path().name
    assert str(owner.actor) in owner._history_path().name
    for other in [reader, sibling]:
        assert other._history_path() != owner._history_path()
        assert other.status()["stats"]["total"] == 0
        assert other.list_runs(runner.PythonRunsQuery()) == {"items": [], "total": 0}
        with pytest.raises(ValueError, match="run_not_found"):
            other.list_runs(runner.PythonRunsQuery(id="a"))
    sibling._save_history_entry({"id": "a", "code": "sibling-private", "status": "error"})
    assert sibling.list_runs(runner.PythonRunsQuery(id="a"))["code"] == "sibling-private"
    assert owner.list_runs(runner.PythonRunsQuery(id="a"))["code"] == "private"


def test_legacy_history_is_read_only_for_verified_owner(history_accounts, monkeypatch):
    owner, reader, sibling = history_accounts
    legacy = _legacy_file(owner)
    original = legacy.read_bytes()
    assert owner.list_runs(runner.PythonRunsQuery(id="old"))["code"] == "old-private"
    assert not owner._history_path().exists()
    assert reader.status()["stats"]["total"] == 0
    monkeypatch.setattr(runner, "os_principal", lambda: "unix:2")
    assert reader.list_runs(runner.PythonRunsQuery())["total"] == 0
    assert owner.list_runs(runner.PythonRunsQuery())["total"] == 0
    monkeypatch.setattr(runner, "os_principal", lambda: "unix:1")
    owner._save_history_entry({"id": "new", "code": "new-private", "status": "ok"})
    assert "old-private" not in owner._history_path().read_text()
    assert owner.status()["stats"]["total"] == 2
    _grant_sibling(sibling)
    assert owner.status()["stats"]["total"] == 1
    assert sibling.status()["stats"]["total"] == 0
    for other in (owner, reader, sibling):
        with pytest.raises(ValueError, match="run_not_found"):
            other.list_runs(runner.PythonRunsQuery(id="old"))
    assert legacy.read_bytes() == original


@pytest.mark.parametrize(
    "sql",
    [
        "DELETE FROM review_audit",
        "INSERT INTO review_audit VALUES (:owner,:other_scope,:owner,'grant')",
        "UPDATE local_grants SET role='owner' WHERE actor_id=:reader",
        "INSERT INTO client_capability_grants VALUES (:reader,:scope,'lean_verify')",
        "UPDATE local_grants SET role='reader' WHERE actor_id=:owner",
    ],
)
def test_unattributable_history_remains_untouched(history_accounts, sql):
    owner, reader, sibling = history_accounts
    legacy = _legacy_file(owner)
    original = legacy.read_bytes()
    with owner.engine.begin() as c:
        c.execute(
            text(sql),
            {
                "owner": owner.actor,
                "reader": reader.actor,
                "scope": owner.scope,
                "other_scope": sibling.scope,
            },
        )
    assert owner.status()["stats"]["total"] == 0
    assert owner.list_runs(runner.PythonRunsQuery())["items"] == []
    assert not owner._history_path().exists()
    assert legacy.read_bytes() == original
