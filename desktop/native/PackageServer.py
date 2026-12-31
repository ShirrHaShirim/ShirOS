"""An installed workspace owns its local service and releases PostgreSQL on exit."""
import argparse
import ctypes
import threading
import subprocess
import sys
from pathlib import Path
from ctypes import wintypes

import uvicorn

from local_db import DATA, command, settings, start
from alembic import command as migrations
from alembic.config import Config
from shiros.adapters.database.connection import make_engine
from shiros.apps.workbench import create_workbench
from shiros.browser_session import start_session
from shiros.config import Settings
from shiros.identity import LocalIdentity

def run():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--parent", type=int, required=True)
    parser.add_argument("--event", required=True)
    parser.add_argument("--reuse-session", action="store_true")
    args = parser.parse_args()
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
    kernel.OpenProcess.restype = wintypes.HANDLE
    kernel.OpenEventW.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.LPCWSTR)
    kernel.OpenEventW.restype = wintypes.HANDLE
    kernel.WaitForMultipleObjects.argtypes = (wintypes.DWORD, ctypes.POINTER(wintypes.HANDLE), wintypes.BOOL, wintypes.DWORD)
    kernel.CloseHandle.argtypes = (wintypes.HANDLE,)
    parent = kernel.OpenProcess(0x100000, False, args.parent)
    shutdown = kernel.OpenEventW(0x100000, False, args.event)
    engine = None
    try:
        if not parent or not shutdown:
            return
        if not Path(".local/native-initialized").is_file():
            subprocess.run([sys.executable, "scripts/initialize_native.py"], check=True,
                           creationflags=subprocess.CREATE_NO_WINDOW)
        else:
            start(settings())
        migrations.upgrade(Config("alembic.ini"), "head")
        engine = make_engine(Settings().database_url())
        identity = LocalIdentity(engine)
        scope = identity.bootstrap()
        token = start_session(args.port, reuse=args.reuse_session)
        app = create_workbench(engine, identity, scope, args.port, token, warm=True)
        server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=args.port, access_log=False))
        def watch():
            handles = (wintypes.HANDLE * 2)(parent, shutdown)
            kernel.WaitForMultipleObjects(2, handles, False, 0xFFFFFFFF)
            server.should_exit = True
        threading.Thread(target=watch, daemon=True).start()
        server.run()
    finally:
        if engine is not None:
            engine.dispose()
        command("pg_ctl", "-D", str(DATA), "-m", "fast", "-w", "stop", check=False)
        for handle in (parent, shutdown):
            if handle:
                kernel.CloseHandle(handle)

if __name__ == "__main__":
    run()
