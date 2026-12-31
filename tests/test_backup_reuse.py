"""Routine imports must not restore a database or repeat a valid full backup."""

import hashlib
import json
import os
import time
from datetime import UTC, datetime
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


def completed_backup(folder: Path, index: int, m: BackupManager) -> Path:
    path = folder / f"shiros-{index}.dump"
    path.write_bytes(f"PGDMP synthetic archive {index}".encode())
    path.with_suffix(".json").write_text(
        json.dumps(
            {
                "format": 1,
                "migration_revision": EXPECTED_REVISION,
                "database_target": m._database_target(),
                "created_at": datetime.fromtimestamp(1000 + index, UTC).isoformat(),
                "archive_size": path.stat().st_size,
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            }
        )
    )
    return path


def test_retention_keeps_latest_verified_backup_across_batch_folders(tmp_path: Path) -> None:
    output = tmp_path / "backups"
    output.mkdir()
    m = manager(output)
    paths = []
    for index in range(4):
        folder = output if index > 1 else tmp_path / f"old-batch-{index}"
        folder.mkdir(exist_ok=True)
        paths.append(completed_backup(folder, index, m))
    paths[0].with_suffix(".dump.sha256").write_text("old checksum")
    os.utime(paths[0], (9000, 9000))
    evidence = tmp_path / "old-batch-0" / "audit.json"
    evidence.write_text("{}")
    assert m.prune_backups() == [paths[2]]
    assert set(m.prune_backups(tmp_path)) == set(paths[:2])
    assert m.prune_backups(tmp_path) == []
    assert m.removed_backup_count == 3
    assert paths[-1].exists() and paths[-1].with_suffix(".json").exists()
    assert all(not p.exists() and not p.with_suffix(".json").exists() for p in paths[:-1])
    assert not paths[0].with_suffix(".dump.sha256").exists()
    assert evidence.exists()


def test_retention_ignores_incomplete_foreign_and_unrelated_dumps(tmp_path: Path) -> None:
    m = manager(tmp_path)
    good = completed_backup(tmp_path, 1, m)
    running = tmp_path / "shiros-running.dump"
    running.write_bytes(b"PGDMP partial")
    incomplete = completed_backup(tmp_path, 2, m)
    incomplete.with_suffix(".json").write_text("{")
    short = completed_backup(tmp_path, 3, m)
    short.write_bytes(b"PGDMP")
    other = completed_backup(tmp_path, 4, m)
    meta = other.with_suffix(".json")
    data = json.loads(meta.read_text())
    data["database_target"]["database"] = "elsewhere_test"
    meta.write_text(json.dumps(data))
    unmanaged = tmp_path / "other.dump"
    unmanaged.write_bytes(b"PGDMP unrelated")
    assert m.prune_backups() == []
    newest = completed_backup(tmp_path, 5, m)
    assert m.prune_backups() == [good]
    assert all(p.exists() for p in [newest, running, incomplete, short, other, unmanaged])


def test_bad_new_checksum_cannot_evict_previous_backup(tmp_path: Path) -> None:
    m = manager(tmp_path)
    good = completed_backup(tmp_path, 1, m)
    bad = completed_backup(tmp_path, 2, m)
    bad.write_bytes(bad.read_bytes()[:-1] + b"x")
    with pytest.raises(ValueError, match="checksum mismatch"):
        m.prune_backups()
    assert good.exists() and good.with_suffix(".json").exists()
    assert m.removed_backup_count == 0


def test_unreadable_catalog_preserves_previous_pair(tmp_path: Path, monkeypatch) -> None:
    m = manager(tmp_path)
    previous = completed_backup(tmp_path, 1, m)

    class Connection:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def execute(self, statement):
            self.value = EXPECTED_REVISION if "version_num" in statement else "16.0"
            return self

        def fetchone(self):
            return (self.value,)

    def run(binary, args, env):
        if binary == "pg_dump":
            Path(args[args.index("--file") + 1]).write_bytes(b"PGDMP unreadable")
            return
        assert binary == "pg_restore" and args[0] == "--list"
        raise RuntimeError("invalid catalog")

    monkeypatch.setattr("shiros.backup.psycopg.connect", lambda **kwargs: Connection())
    monkeypatch.setattr(m, "_run", run)
    with pytest.raises(RuntimeError, match="invalid catalog"):
        m.create_backup()
    assert set(tmp_path.iterdir()) == {previous, previous.with_suffix(".json")}


def test_retention_does_not_remove_files_outside_its_root(tmp_path: Path) -> None:
    m = manager(tmp_path / "backups")
    unrelated = tmp_path / "elsewhere"
    unrelated.mkdir()
    with pytest.raises(ValueError, match="Retention root"):
        m.prune_backups(unrelated)
