"""Routine imports must not restore a database or repeat a valid full backup."""

import hashlib
import json
import os
import time
from pathlib import Path

import pytest

from shiros.adapters.database.connection import EXPECTED_REVISION
from shiros.backup import BackupManager
from shiros.config import Settings


def manager(root: Path) -> BackupManager:
    return BackupManager(Settings(_env_file=None, db_password="synthetic-test"), root)


def archive(root: Path, target: dict, *, age_hours: float = 0) -> Path:
    path = root / "shiros-fixture.dump"
    path.write_bytes(b"synthetic-archive")
    meta = path.with_suffix(".json")
    meta.write_text(
        json.dumps(
            {
                "format": 1,
                "migration_revision": EXPECTED_REVISION,
                "database_target": target,
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            }
        )
    )
    stamp = time.time() - age_hours * 3600
    for p in (path, meta):
        os.utime(p, (stamp, stamp))
    return path


def test_recent_backup_checks_age_target_schema_and_bytes(tmp_path: Path) -> None:
    m = manager(tmp_path)
    p = archive(tmp_path, m._database_target())
    assert m._recent_backup(24) == p
    p.write_bytes(b"corrupted")
    assert m._recent_backup(24) is None
    archive(tmp_path, {**m._database_target(), "database": "different_test"})
    assert m._recent_backup(24) is None
    archive(tmp_path, m._database_target(), age_hours=25)
    assert m._recent_backup(24) is None
    archive(tmp_path, m._database_target())
    meta = p.with_suffix(".json")
    value = json.loads(meta.read_text())
    value["migration_revision"] = "old_schema"
    meta.write_text(json.dumps(value))
    assert m._recent_backup(24) is None


def test_import_reuses_backup_without_creating_or_restoring(tmp_path: Path, monkeypatch) -> None:
    m = manager(tmp_path)
    p = archive(tmp_path, m._database_target())
    statements = []

    class Connection:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def execute(self, sql):
            statements.append(sql)

    monkeypatch.setattr("shiros.backup.psycopg.connect", lambda **kwargs: Connection())
    monkeypatch.setattr(m, "create_backup", lambda: pytest.fail("unexpected full dump"))
    monkeypatch.setattr(m, "restore", lambda *args: pytest.fail("unexpected restore"))
    assert m.ensure_recent_backup() == p
    assert statements == [
        "SELECT pg_advisory_lock(73194022)",
        "SELECT pg_advisory_unlock(73194022)",
    ]


def test_failed_backup_releases_the_backup_lock(tmp_path: Path, monkeypatch) -> None:
    m = manager(tmp_path)
    statements = []

    class Connection:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def execute(self, sql):
            statements.append(sql)

    def fail():
        raise RuntimeError("synthetic failure")

    monkeypatch.setattr("shiros.backup.psycopg.connect", lambda **kwargs: Connection())
    monkeypatch.setattr(m, "create_backup", fail)
    with pytest.raises(RuntimeError, match="synthetic failure"):
        m.ensure_recent_backup()
    assert statements[-1] == "SELECT pg_advisory_unlock(73194022)"


def test_retention_keeps_two_newest_archives_across_batch_folders(tmp_path: Path) -> None:
    output = tmp_path / "backups"
    output.mkdir()
    m = manager(output)
    paths = []
    for index in range(4):
        folder = output if index > 1 else tmp_path / f"old-batch-{index}"
        folder.mkdir(exist_ok=True)
        p = folder / f"snapshot-{index}.dump"
        p.write_bytes(b"PGDMP synthetic archive")
        p.with_suffix(".json").write_text("{}")
        os.utime(p, (1000 + index, 1000 + index))
        paths.append(p)
    evidence = tmp_path / "old-batch-0" / "audit.json"
    evidence.write_text("{}")
    assert set(m.prune_backups(tmp_path)) == set(paths[:2])
    assert all(p.exists() and p.with_suffix(".json").exists() for p in paths[2:])
    assert all(not p.exists() and not p.with_suffix(".json").exists() for p in paths[:2])
    assert evidence.exists()


def test_retention_does_not_remove_files_outside_its_root(tmp_path: Path) -> None:
    m = manager(tmp_path / "backups")
    unrelated = tmp_path / "elsewhere"
    unrelated.mkdir()
    with pytest.raises(ValueError, match="Retention root"):
        m.prune_backups(unrelated)
