"""Run the OAuth-protected Gemini endpoint, optionally through a temporary tunnel."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import secrets
import socket
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from shiros.adapters.mcp.remote import (  # noqa: E402
    OwnerOAuthProvider,
    create_remote_app,
    password_hash,
    public_origin,
)

STATE = ROOT / ".local/gemini-remote"


def private_state() -> None:
    for path in (ROOT / ".local", STATE):
        if path.is_symlink() or path.is_junction():
            raise ValueError("remote.invalid_state_directory")
    STATE.mkdir(parents=True, exist_ok=True)
    if os.name == "nt":
        from shiros.identity import os_principal

        subprocess.run(
            [
                "icacls.exe",
                str(STATE),
                "/inheritance:r",
                "/grant:r",
                f"*{os_principal().removeprefix('windows:')}:(OI)(CI)F",
            ],
            check=True,
            capture_output=True,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
    else:
        STATE.chmod(0o700)


def owner_credentials() -> dict[str, str]:
    private_state()
    path = STATE / "owner.json"
    if not path.exists():
        password, salt = secrets.token_urlsafe(24), secrets.token_hex(16)
        data = {"salt": salt, "password_hash": password_hash(password, salt)}
        # The owner needs this only in the first-party consent form, never in Gemini's URL.
        (STATE / "接入密码.txt").write_text(password + "\n", encoding="utf-8")
        path.write_text(json.dumps(data), encoding="utf-8")
    result: dict[str, str] = json.loads(path.read_text(encoding="utf-8"))
    return result


def serve(origin: str, port: int) -> None:
    import uvicorn

    from shiros.adapters.database.connection import make_engine
    from shiros.config import Settings
    from shiros.memory_bridge import ClientProfile, profile_path
    from shiros.memory_gateway import MemoryGateway

    os.chdir(ROOT)
    credentials = owner_credentials()
    profile = ClientProfile.model_validate_json(
        profile_path("gemini-desktop").read_text(encoding="utf-8")
    )
    if profile.client != "gemini-desktop":
        raise ValueError("remote.invalid_profile")
    engine = make_engine(Settings().database_url())
    try:
        gateway = MemoryGateway(engine, profile.actor, profile.scope, "gemini-desktop")
        # Confirm the intended identity is still granted access before listening.
        gateway.status()
        issuer_id = hashlib.sha256(origin.encode()).hexdigest()[:16]
        provider = OwnerOAuthProvider(
            STATE / f"oauth-{issuer_id}.sqlite3",
            origin,
            credentials["salt"],
            credentials["password_hash"],
        )
        app = create_remote_app(gateway, provider, diagnostics_path=STATE / "requests.jsonl")
        uvicorn.run(
            app,
            host="127.0.0.1",
            port=port,
            access_log=False,
            proxy_headers=False,
            server_header=False,
            log_level="warning",
            limit_concurrency=32,
        )
    finally:
        engine.dispose()


def _local_ready(origin: str, port: int) -> bool:
    import httpx

    try:
        response = httpx.get(
            f"http://127.0.0.1:{port}/healthz",
            headers={"Host": origin.removeprefix("https://")},
            timeout=2,
            trust_env=False,
        )
        return (
            response.status_code == 200
            and response.json().get("ready") is True
            and response.json().get("service") == "ShirOS Gemini MCP"
        )
    except (httpx.HTTPError, ValueError):
        return False


def _load_running() -> dict[str, Any] | None:
    path = STATE / "runtime.json"
    if not path.is_file():
        return None
    data: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
    return data if _local_ready(data["origin"], data["port"]) else None


def start_endpoint(origin: str | None, port: int | None) -> tuple[str | None, int]:
    """Keep a configured fixed endpoint across restarts; never silently downgrade it."""
    path = STATE / "fixed-endpoint.json"
    if origin is None and path.is_file():
        data = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(data, dict) or not isinstance(data.get("origin"), str):
            raise ValueError("remote.invalid_fixed_endpoint")
        origin = public_origin(data["origin"])
        if port is None:
            port = data.get("port")
    port = 8015 if port is None else port
    if type(port) is not int or not 1024 <= port <= 65535:
        raise ValueError("remote.invalid_port")
    return public_origin(origin) if origin is not None else None, port


def _network_environment() -> dict[str, str]:
    env = os.environ.copy()
    proxy = env.get("SHIROS_TUNNEL_PROXY") or env.get("HTTPS_PROXY")
    status_path = ROOT / ".local/runtime/status.json"
    if not proxy and status_path.is_file():
        try:
            candidate = json.loads(status_path.read_text(encoding="utf-8-sig"))["proxy"]["Url"]
            from urllib.parse import urlsplit

            parts = urlsplit(candidate)
            if parts.scheme == "http" and parts.hostname in ("127.0.0.1", "localhost"):
                with socket.create_connection((parts.hostname, parts.port or 80), timeout=1):
                    proxy = candidate
        except (OSError, ValueError, KeyError, TypeError):
            pass
    if proxy:
        env["HTTP_PROXY"] = env["HTTPS_PROXY"] = proxy
    env["NO_PROXY"] = "127.0.0.1,localhost,::1"
    return env


def _public_ready(origin: str, proxy: str | None) -> bool:
    import httpx

    try:
        with httpx.Client(proxy=proxy, timeout=8, trust_env=False) as client:
            metadata = client.get(origin + "/.well-known/oauth-authorization-server")
            denied = client.post(origin + "/mcp", json={})
            return (
                metadata.status_code == 200
                and metadata.json().get("issuer") == origin
                and denied.status_code == 401
                and "resource_metadata" in denied.headers.get("www-authenticate", "")
            )
    except (httpx.HTTPError, ValueError):
        return False


def stop() -> None:
    """Stop only the exact Windows processes recorded for this endpoint."""
    state_path = STATE / "runtime.json"
    if not state_path.exists():
        print("No Gemini endpoint is recorded.")
        return
    runtime = json.loads(state_path.read_text(encoding="utf-8"))
    if os.name != "nt":
        raise RuntimeError("Use the host service manager to stop non-Windows deployments")
    expected_origin = public_origin(runtime["origin"])
    for key in ("server_pid", "tunnel_pid"):
        value = runtime.get(key)
        if not isinstance(value, int) or value <= 0:
            continue
        command = (
            f"Get-CimInstance Win32_Process -Filter 'ProcessId={value}' | "
            "Select-Object ExecutablePath,CommandLine | ConvertTo-Json -Compress"
        )
        result = subprocess.run(
            ["powershell.exe", "-NoProfile", "-Command", command],
            check=True,
            capture_output=True,
            text=True,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
        if not result.stdout.strip():
            continue
        actual = json.loads(result.stdout)
        line = (actual.get("CommandLine") or "").replace("\\", "/").lower()
        executable = (actual.get("ExecutablePath") or "").replace("\\", "/").lower()
        if key == "server_pid":
            matches = (
                str(Path(__file__).resolve()).replace("\\", "/").lower() in line
                and expected_origin in line
                and "serve" in line
                and executable
                in {
                    str(ROOT / ".venv/Scripts/python.exe").replace("\\", "/").lower(),
                    str(ROOT / ".venv/Scripts/pythonw.exe").replace("\\", "/").lower(),
                }
            )
        else:
            matches = (
                executable
                == str(ROOT / ".local/tunnel-client/bin/cloudflared.exe").replace("\\", "/").lower()
                and f"http://127.0.0.1:{runtime['port']}" in line
            )
        if not matches:
            raise RuntimeError("Recorded PID does not match the Gemini endpoint; left untouched")
        subprocess.run(
            ["taskkill.exe", "/PID", str(value), "/T", "/F"],
            check=True,
            capture_output=True,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
    state_path.unlink()
    (STATE / "MCP地址.txt").unlink(missing_ok=True)
    print("Gemini endpoint stopped. Other ShirOS services were not touched.")


def start(port: int, origin: str | None) -> None:
    credentials = owner_credentials()
    assert credentials["password_hash"]
    running = _load_running()
    if running:
        if origin is not None and public_origin(origin) != running["origin"]:
            raise RuntimeError("A different Gemini endpoint is running; migrate it explicitly")
        print("ShirOS endpoint is already running: " + running["mcp_url"])
        return
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", port))
    flags = (
        subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0
    )
    tunnel: subprocess.Popen[bytes] | None = None
    server: subprocess.Popen[bytes] | None = None
    network_env = _network_environment()
    try:
        if origin is None:
            binary = ROOT / ".local/tunnel-client/bin/cloudflared.exe"
            if not binary.is_file():
                raise FileNotFoundError("Install official cloudflared, or use --public-url")
            with (STATE / "tunnel.log").open("wb") as log:
                tunnel = subprocess.Popen(
                    [
                        str(binary),
                        "tunnel",
                        "--url",
                        f"http://127.0.0.1:{port}",
                        "--protocol",
                        "http2",
                        "--no-autoupdate",
                    ],
                    cwd=ROOT,
                    stdin=subprocess.DEVNULL,
                    stdout=log,
                    stderr=log,
                    creationflags=flags,
                    env=network_env,
                )
            deadline = time.monotonic() + 60
            while time.monotonic() < deadline:
                content = (STATE / "tunnel.log").read_text(encoding="utf-8", errors="replace")
                match = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com\b", content)
                if match:
                    origin = match.group(0)
                    break
                if tunnel.poll() is not None:
                    raise RuntimeError("Tunnel exited; see .local/gemini-remote/tunnel.log")
                time.sleep(0.5)
            if origin is None:
                raise TimeoutError(
                    "Tunnel address unavailable; see .local/gemini-remote/tunnel.log"
                )
        origin = public_origin(origin)
        python = Path(sys.executable)
        if os.name == "nt" and python.with_name("pythonw.exe").is_file():
            python = python.with_name("pythonw.exe")
        with (STATE / "server.log").open("ab") as log:
            server = subprocess.Popen(
                [
                    str(python),
                    str(Path(__file__).resolve()),
                    "serve",
                    "--public-url",
                    origin,
                    "--port",
                    str(port),
                ],
                cwd=ROOT,
                stdin=subprocess.DEVNULL,
                stdout=log,
                stderr=log,
                creationflags=flags,
            )
        deadline = time.monotonic() + 25
        while time.monotonic() < deadline:
            if _local_ready(origin, port):
                break
            if server.poll() is not None:
                raise RuntimeError("OAuth endpoint exited; see .local/gemini-remote/server.log")
            time.sleep(0.5)
        else:
            raise TimeoutError("OAuth endpoint not ready; see .local/gemini-remote/server.log")
        deadline = time.monotonic() + 40
        while not _public_ready(origin, network_env.get("HTTPS_PROXY")):
            if time.monotonic() >= deadline:
                raise TimeoutError(
                    "Public OAuth endpoint unavailable; see tunnel.log and server.log"
                )
            if tunnel and tunnel.poll() is not None:
                raise RuntimeError("Tunnel exited before public verification")
            time.sleep(1)
        runtime = {
            "origin": origin,
            "mcp_url": origin + "/mcp",
            "port": port,
            "server_pid": server.pid,
            "tunnel_pid": tunnel.pid if tunnel else None,
            "temporary_url": tunnel is not None,
        }
        (STATE / "runtime.json").write_text(json.dumps(runtime, indent=2), encoding="utf-8")
        (STATE / "MCP地址.txt").write_text(origin + "/mcp\n", encoding="utf-8")
        print("Gemini MCP URL: " + origin + "/mcp")
        print("Consent password file: " + str(STATE / "接入密码.txt"))
        print("Paste the URL into Gemini; use the password only on the ShirOS consent page.")
        if tunnel:
            print("Temporary tunnel URLs change after restart. Keep this PC online.")
        else:
            print("Fixed HTTPS endpoint. Keep this PC and its tunnel service online.")
    except BaseException:
        # Only processes created by this attempt are ours to stop.
        for process in (server, tunnel):
            if process and process.poll() is None:
                process.terminate()
        raise


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("prepare", "start", "serve", "status", "stop"))
    parser.add_argument("--public-url")
    parser.add_argument("--port", type=int)
    args = parser.parse_args()
    port = args.port if args.port is not None else 8015
    if not 1024 <= port <= 65535:
        parser.error("Invalid port")
    if args.command == "prepare":
        owner_credentials()
        print("Private owner credentials prepared; password not displayed.")
    elif args.command == "serve":
        if not args.public_url:
            parser.error("serve requires --public-url")
        serve(public_origin(args.public_url), port)
    elif args.command == "status":
        print(json.dumps(_load_running() or {"running": False}))
    elif args.command == "stop":
        stop()
    else:
        origin, port = start_endpoint(args.public_url, args.port)
        start(port, origin)


if __name__ == "__main__":
    main()
