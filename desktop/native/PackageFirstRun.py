"""First start of an installed native workspace; use the repository database initializer."""
import os
import secrets
import socket
from pathlib import Path

from local_db import initialize, settings
import ctypes
import subprocess

root = Path(__file__).resolve().parents[1]
os.chdir(root)
config = root / ".env"
local = root / ".local"
local.mkdir(exist_ok=True)
if not config.exists():
    if (local / "pgdata" / "PG_VERSION").exists():
        raise RuntimeError("Existing database needs its original connection settings")
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    password = secrets.token_urlsafe(32)
    temp = local / "native-first-run.env"
    temp.write_text(
        f"POSTGRES_DB=shiros\nPOSTGRES_USER=shiros\nPOSTGRES_PORT={port}\n"
        f"POSTGRES_PASSWORD={password}\nSHIROS_DB_HOST=127.0.0.1\n"
        f"SHIROS_DB_PORT={port}\nSHIROS_DB_NAME=shiros\nSHIROS_DB_USER=shiros\n"
        f"SHIROS_DB_PASSWORD={password}\n", encoding="utf-8"
    )
    temp.rename(config)
# initdb injects its installation path into SQL. PostgreSQL for Windows emits
# this path in the system code page, while this cluster expects UTF-8.
if not str(root).isascii() and not (local / "pgdata/PG_VERSION").is_file():
    buffer = ctypes.create_unicode_buffer(32768)
    if not ctypes.windll.kernel32.GetShortPathNameW(str(root), buffer, len(buffer)):
        raise ctypes.WinError()
    alias = Path(buffer.value)
    if not str(alias).isascii():
        raise RuntimeError("PostgreSQL needs an ASCII installation path or an enabled Windows short-name alias")
    bin_dir = alias / ".local/postgres/Library/bin"
    password_file = alias / ".local/init-password-native.tmp"
    try:
        password_file.write_text(settings().db_password.get_secret_value(), encoding="ascii")
        subprocess.run([bin_dir / "initdb.exe", "-D", alias / ".local/pgdata", "-U", "shiros",
                        "-A", "scram-sha-256", "--pwfile=" + str(password_file), "--encoding=UTF8",
                        "--locale=C"], cwd=alias, env=dict(os.environ, PATH=str(bin_dir) + os.pathsep + os.environ.get("PATH", "")),
                       creationflags=subprocess.CREATE_NO_WINDOW, check=True)
    finally:
        password_file.unlink(missing_ok=True)
initialize()
(local / "native-initialized").touch()
