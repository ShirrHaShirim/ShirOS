"""Local workbench only. Build a portable Lean source set or explicitly run its main.

The compiler and interpreter are native programs. Source checks and a clean working
directory are not an OS sandbox. These actions must never be exposed as MCP tools.
"""

from __future__ import annotations

import asyncio
import os
import re
import subprocess
import tempfile
import threading
import time
from contextlib import ExitStack
from pathlib import Path
from typing import Literal
from uuid import UUID

from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator

from shiros import lean_verifier as lean
from shiros.identity import DatabasePermissions

_MODULE = re.compile(r"[A-Za-z][A-Za-z0-9_]{0,63}")
_DEVICE = re.compile(r"CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9]", re.I)
_IMPORT = re.compile(r"^\s*(?:public\s+|meta\s+)*import\s+(.+)$", re.M)
_ACTIVE: dict[tuple[UUID, UUID, UUID], threading.Event] = {}
_LOCK = threading.Lock()
_MAX_OUTPUT_BYTES = 512 * 1024


class StudioRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    run_id: UUID
    action: Literal["check", "run"]
    sources: dict[str, str] = Field(min_length=1, max_length=24)
    entry: str
    toolchain: str = Field(default="", max_length=160)
    timeout_seconds: int = Field(default=30, ge=1, le=120)
    arguments: list[str] = Field(default_factory=list, max_length=32)
    confirm_local_execution: bool = Field(default=False, strict=True)

    @model_validator(mode="after")
    def validate_sources(self):
        if self.entry not in self.sources or len({n.lower() for n in self.sources}) != len(
            self.sources
        ):
            raise ValueError("lean.invalid_entry")
        for name in self.sources:
            if not _MODULE.fullmatch(name) or _DEVICE.fullmatch(name):
                raise ValueError("lean.invalid_module")
        if sum(len(code.encode()) for code in self.sources.values()) > lean.MAX_CODE_BYTES:
            raise ValueError("lean.code_too_large")
        if any(len(arg) > 1024 or "\0" in arg for arg in self.arguments):
            raise ValueError("lean.invalid_arguments")
        if self.action == "run" and not self.confirm_local_execution:
            raise ValueError("lean.local_confirmation_required")
        return self


class StopRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    run_id: UUID


def _build_order(req: StudioRequest) -> list[str]:
    """Resolve import Foo across the submitted top-level modules. Lean resolves core imports."""
    visiting: set[str] = set()
    order: list[str] = []

    def visit(name: str) -> None:
        if name in visiting:
            raise ValueError("lean.cyclic_import")
        if name in order:
            return
        visiting.add(name)
        for imports in _IMPORT.findall(lean.strip_lean_comments(req.sources[name])):
            for dep in imports.split():
                if dep in req.sources:
                    visit(dep)
        visiting.remove(name)
        order.append(name)

    for module in req.sources:
        if module != req.entry:
            visit(module)
    visit(req.entry)
    return order


def _invoke(cmd, cwd, env, deadline, stop):
    """Drain both pipes with a combined output cap and bounded wait."""
    if stop.is_set() or time.monotonic() >= deadline:
        return None, "", "", "stopped" if stop.is_set() else "timeout"
    clipped = threading.Event()
    buffers = [bytearray(), bytearray()]

    def drain(pipe, buffer):
        with pipe:
            while block := pipe.read1(8192):
                remaining = _MAX_OUTPUT_BYTES // 2 - len(buffer)
                buffer.extend(block[:remaining])
                if len(block) > remaining:
                    clipped.set()
                    return

    with subprocess.Popen(
        cmd,
        cwd=cwd,
        env=env,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
    ) as proc:
        workers = [
            threading.Thread(target=drain, args=(stream, buf), daemon=True)
            for stream, buf in zip((proc.stdout, proc.stderr), buffers, strict=True)
        ]
        for w in workers:
            w.start()
        cause = ""
        while proc.poll() is None:
            if stop.is_set() or clipped.is_set() or time.monotonic() >= deadline:
                cause = (
                    "stopped"
                    if stop.is_set()
                    else "output_limit"
                    if clipped.is_set()
                    else "timeout"
                )
                proc.kill()
                break
            stop.wait(0.04)
        proc.wait()
        for w in workers:
            w.join()
        if clipped.is_set():
            cause = "output_limit"
        out, err = (b.decode("utf-8", errors="replace") for b in buffers)
        return proc.returncode, out, err, cause


def build(req: StudioRequest, stop: threading.Event) -> dict:
    """Do not modify existing Lake projects, persist program runs, or update KB proof states."""
    started = time.monotonic()
    deadline = started + req.timeout_seconds
    result = {
        "workspace": "standalone",
        "toolchain": "",
        "action": req.action,
        "diagnostics": [],
        "axioms": {},
        "modules": [],
        "has_sorry": False,
        "exit_code": None,
        "stdout": "",
        "stderr": "",
        "audit_missing": [],
        "audit_status": "not_started",
        "compile_exit_code": None,
        "program_status": "not_started" if req.action == "run" else "not_requested",
        "program_exit_code": None,
    }

    def finish(status, name=None, reason=None):
        if reason:
            result["diagnostics"].append(
                {
                    "severity": "error",
                    "module": name,
                    "line": 1,
                    "column": 0,
                    "kind": status,
                    "message": reason,
                }
            )
        custom = sorted(
            {
                a
                for dependencies in result["axioms"].values()
                for a in dependencies
                if a not in lean.STANDARD_AXIOMS and a != "sorryAx"
            }
        )
        return dict(
            result,
            status=status,
            custom_axioms=custom,
            has_custom_axioms=bool(custom),
            duration_ms=int((time.monotonic() - started) * 1000),
        )

    targets = {}
    for name, code in req.sources.items():
        if stop.is_set():
            return finish("stopped")
        blocked = lean.check_lean_safety(code)
        if blocked:
            return finish("rejected", name, ", ".join(blocked))
        try:
            targets[name] = lean.extract_theorems(code)
        except lean.AuditLimit as exc:
            result["audit_status"] = "incomplete"
            result["audit_missing"].append(f"{name}.lean · {exc.omitted}")
            return finish("failed", name, str(exc))
    order = _build_order(req)
    info = lean.discover_lean()
    runtime = info["runtimes"]["standalone"]
    if req.toolchain:
        if req.toolchain not in {t["id"] for t in info.get("toolchains", [])}:
            return finish("unavailable", req.entry, "选择的工具链未安装。")
        runtime = lean._standalone_toolchain_runtime(info, req.toolchain)
    result["toolchain"] = runtime["toolchain"]
    if not runtime["available"] or not runtime["lean_path"]:
        return finish("unavailable", req.entry, runtime.get("message") or "未找到 Lean。")
    binary = Path(runtime["lean_path"]).resolve()
    home = Path(info["elan_home"]) if info.get("elan_home") else None
    env = lean._lean_env(home, binary.parent)
    lean.LOCAL_RUNS.mkdir(parents=True, exist_ok=True)
    with lean.execution_slot(deadline, stop) as waiting, ExitStack() as stack:
        if waiting:
            message = "已停止排队。" if waiting == "stopped" else "等待 Lean 执行资源超时。"
            return finish(waiting, req.entry, message)
        tmp = stack.enter_context(
            tempfile.TemporaryDirectory(dir=lean.LOCAL_RUNS, prefix="studio-")
        )
        folder = Path(tmp)
        result["audit_status"] = "incomplete"
        env["LEAN_PATH"] = str(folder)
        for name in order:
            code = req.sources[name].replace("\r\n", "\n")
            claims = targets[name]
            audit = "".join(f"#print axioms {claim}\n" for claim in claims)
            src = folder / f"{name}.lean"
            src.write_text(code + "\n\n" + audit, encoding="utf-8")
            cmd = [str(binary), "--json", "-o", f"{name}.olean", src.name]
            rc, out, err, cause = _invoke(cmd, folder, env, deadline, stop)
            result["compile_exit_code"] = rc
            if req.action == "check":
                result["exit_code"] = rc
            if cause:
                result["audit_missing"].extend(f"{name}.lean · {c}" for c in claims)
                return finish(cause, name, f"{name}.lean · {cause}")
            diags, axioms, sorry, audit_error = lean.parse_lean_diagnostics(
                out,
                err,
                code.count("\n") + 1,
            )
            result["diagnostics"].extend(dict(d, module=name) for d in diags)
            result["has_sorry"] |= sorry
            result["axioms"].update({f"{name}.lean · {k}": v for k, v in axioms.items()})
            result["audit_missing"].extend(f"{name}.lean · {c}" for c in claims if c not in axioms)
            if (
                rc
                or audit_error
                or result["audit_missing"]
                or any(d["severity"] == "error" for d in diags)
            ):
                message = (
                    None
                    if any(d["severity"] == "error" for d in diags)
                    else (
                        "无法读取声明的公理依赖。"
                        if audit_error or result["audit_missing"]
                        else (err or out or f"Lean exited {rc}")[:4000]
                    )
                )
                return finish("failed", name, message)
            result["modules"].append(name)
        result["audit_status"] = "complete"
        if result["has_sorry"]:
            return finish("sorry")
        if req.action == "run":
            # Execute only the original entry point, without synthetic audit statements.
            src = folder / f"{req.entry}.lean"
            src.write_text(req.sources[req.entry], encoding="utf-8")
            cmd = [str(binary), "--run", src.name, *req.arguments]
            rc, out, err, cause = _invoke(cmd, folder, env, deadline, stop)
            status = cause or ("ran" if rc == 0 else "failed")
            result.update(
                exit_code=rc,
                program_exit_code=rc,
                program_status=status if rc is not None else "not_started",
                stdout=out,
                stderr=err,
            )
            return finish(status)
        return finish("verified")


def mount_lean_studio(app, engine, workflow, scope_id):
    def actor():
        with engine.connect() as c:
            who = workflow._actor(c, scope_id, "read")
            DatabasePermissions(c).require(who, scope_id, "lean_verify")
            return who

    @app.post("/ui-api/lean/studio")
    async def lean_studio(value: StudioRequest):
        try:
            key = (actor(), scope_id, value.run_id)
            signal = threading.Event()
            with _LOCK:
                if key in _ACTIVE:
                    return JSONResponse({"error": "lean.already_running"}, status_code=409)
                _ACTIVE[key] = signal
            try:
                return await asyncio.to_thread(build, value, signal)
            finally:
                signal.set()
                with _LOCK:
                    _ACTIVE.pop(key, None)
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)
        except ValueError as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)
        except OSError:
            return JSONResponse({"error": "lean.process_failed"}, status_code=500)

    @app.post("/ui-api/lean/studio-stop")
    def lean_studio_stop(value: StopRequest):
        try:
            key = (actor(), scope_id, value.run_id)
            with _LOCK:
                event = _ACTIVE.get(key)
                if event is not None:
                    event.set()
            return {"stopped": event is not None}
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)
