"""Built-in Lean 4 formal verification engine with sandboxed execution and axiom auditing."""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Connection, Engine, text

from shiros.identity import DatabasePermissions

ROOT = Path(__file__).resolve().parents[2]
LOCAL_ELAN = ROOT / ".local" / "elan"
LOCAL_WORKSPACES = ROOT / ".local" / "lean-workspaces"
LOCAL_RUNS = ROOT / ".local" / "lean-runs"

MAX_CODE_BYTES = 512 * 1024
MAX_OUTPUT_CHARS = 32_000
MAX_AUDIT_DECLARATIONS = 512
MAX_AUDIT_BYTES = 128 * 1024
MAX_TIMEOUT_SECONDS = 120
DEFAULT_TIMEOUT_SECONDS = 30
STANDARD_AXIOMS = frozenset({"propext", "Classical.choice", "Quot.sound"})

_RUN_SEMAPHORE = threading.Semaphore(2)
_DISCOVERY_LOCK = threading.Lock()
_DISCOVERY_CACHE: tuple[float, tuple[str, str, str, str], dict[str, Any]] | None = None
_DISCOVERY_TTL_SECONDS = 60.0
_WORKSPACE_RE = re.compile(r"^[a-zA-Z0-9_-]{1,80}$")

# Patterns blocked in sandbox mode to prevent arbitrary host execution / filesystem reads via Lean.
_UNSAFE_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("extern", re.compile(r"@\[[^\]]*\bextern\b|\bextern\s+\"", re.IGNORECASE)),
    ("implemented_by", re.compile(r"@\[[^\]]*\bimplemented_by\b", re.IGNORECASE)),
    ("unsafe_keyword", re.compile(r"(?<![\w'])unsafe(?![\w'])")),
    ("io_process", re.compile(r"\bIO\.Process\b|\bProcess\.spawn\b|\bProcess\.output\b")),
    ("io_fs", re.compile(r"\bIO\.FS\b|\bSystem\.FilePath\b|\bIO\.getEnv\b|\bIO\.currentDir\b")),
    ("open_io", re.compile(r"\bopen\s+(?:scoped\s+)?(?:IO|System)\b")),
    ("eval_io", re.compile(r"#eval\s+.*\bIO\b")),
    ("run_cmd", re.compile(r"\brun_cmd\b|\b#eval\s+Lean\.")),
    ("lean_elab_meta", re.compile(r"\bLean\.Elab\.Command\.liftIO\b|\bMonadLiftT\s+IO\b")),
)

_AXIOM_NONE_RE = re.compile(r"^'(.+)' does not depend on any axioms$")
_AXIOM_LIST_RE = re.compile(r"^'(.+)' depends on axioms: \[([^\]]*)\]$")
_TEXT_DIAG_RE = re.compile(
    r"^(?P<file>.+?):(?P<line>\d+):(?P<col>\d+):\s*(?P<sev>error|warning|info|information):\s*(?P<msg>.*)$"
)
_DECL_RE = re.compile(
    r"^(?:@\[[^\]]*\]\s*)*"
    r"(?P<mods>(?:(?:private|protected|public|local|noncomputable|unsafe|partial)\s+)*)"
    r"(?P<kw>theorem|lemma)\s+(?P<name>[^\W\d][\w'.]*)"
)
_NAMESPACE_RE = re.compile(r"^namespace\s+([^\W\d][\w'.]*)")
_END_RE = re.compile(r"^end(?:\s+([^\W\d][\w'.]*))?\s*$")

TEMPLATES: list[dict[str, str]] = [
    {
        "key": "group_identity",
        "title": "群单位元唯一性 (Uniqueness of Identity)",
        "category": "algebra",
        "code": (
            "-- Uniqueness of two-sided identity in a magma / group\n"
            "structure Magma where\n"
            "  carrier : Type\n"
            "  mul : carrier → carrier → carrier\n\n"
            "theorem identity_unique (M : Magma) (e₁ e₂ : M.carrier)\n"
            "    (h₁ : ∀ x, M.mul e₁ x = x)\n"
            "    (h₂ : ∀ x, M.mul x e₂ = x) : e₁ = e₂ := by\n"
            "  calc\n"
            "    e₁ = M.mul e₁ e₂ := (h₂ e₁).symm\n"
            "    _  = e₂          := h₁ e₂\n"
        ),
    },
    {
        "key": "category_basic",
        "title": "范畴恒等态射与结合律 (Category Axioms)",
        "category": "category",
        "code": (
            "-- Minimal Category definition & identity uniqueness\n"
            "structure SmallCat where\n"
            "  Obj : Type\n"
            "  Hom : Obj → Obj → Type\n"
            "  id : ∀ X, Hom X X\n"
            "  comp : ∀ {X Y Z}, Hom Y Z → Hom X Y → Hom X Z\n"
            "  id_comp : ∀ {X Y} (f : Hom X Y), comp (id Y) f = f\n"
            "  comp_id : ∀ {X Y} (f : Hom X Y), comp f (id X) = f\n"
            "  assoc : ∀ {W X Y Z} (h : Hom Y Z) (g : Hom X Y) (f : Hom W X),\n"
            "    comp h (comp g f) = comp (comp h g) f\n\n"
            "theorem id_unique (C : SmallCat) (X : C.Obj) (e : C.Hom X X)\n"
            "    (he : ∀ {Y} (f : C.Hom X Y), C.comp f e = f) : e = C.id X := by\n"
            "  calc\n"
            "    e = C.comp (C.id X) e := (C.id_comp e).symm\n"
            "    _ = C.id X            := he (C.id X)\n"
        ),
    },
    {
        "key": "nat_induction",
        "title": "自然数归纳与加法交换律 (Induction & Commutativity)",
        "category": "foundations",
        "code": (
            "-- Proof by induction on Nat\n"
            "theorem add_zero_left (n : Nat) : 0 + n = n := by\n"
            "  induction n with\n"
            "  | zero => rfl\n"
            "  | succ k ih =>\n"
            "    calc\n"
            "      0 + (k + 1) = (0 + k) + 1 := rfl\n"
            "      _           = k + 1       := congrArg Nat.succ ih\n\n"
            "theorem add_comm_self (a b : Nat) : a + b = b + a :=\n"
            "  Nat.add_comm a b\n"
        ),
    },
    {
        "key": "classical_logic",
        "title": "经典逻辑与德摩根律 (De Morgan's Law)",
        "category": "logic",
        "code": (
            "-- Propositional logic equivalence\n"
            "theorem not_or_iff (P Q : Prop) : ¬(P ∨ Q) ↔ ¬P ∧ ¬Q := by\n"
            "  constructor\n"
            "  · intro h\n"
            "    exact ⟨fun hp => h (Or.inl hp), fun hq => h (Or.inr hq)⟩\n"
            "  · intro ⟨hnp, hnq⟩ hpq\n"
            "    cases hpq with\n"
            "    | inl hp => exact hnp hp\n"
            "    | inr hq => exact hnq hq\n"
        ),
    },
]


class LeanStatusRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    refresh: bool = False


class LeanVerifyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    code: str | None = Field(default=None, max_length=MAX_CODE_BYTES)
    file_id: UUID | None = None
    kb_entry_id: UUID | None = None
    title: str = Field(default="", max_length=250)
    workspace: str = Field(default="standalone", max_length=80)
    toolchain: str = Field(default="", max_length=160)
    timeout_seconds: int = Field(default=DEFAULT_TIMEOUT_SECONDS, ge=1, le=MAX_TIMEOUT_SECONDS)
    check_axioms: bool = True
    save_record: bool = True


class LeanRunsQuery(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    id: UUID | None = None
    kb_entry_id: UUID | None = None
    file_id: UUID | None = None
    status: Literal["verified", "sorry", "failed", "timeout", "unavailable", "rejected"] | None = (
        None
    )
    offset: int = Field(default=0, ge=0)
    limit: int = Field(default=20, ge=1, le=100)


def strip_lean_comments(code: str) -> str:
    """Remove Lean line and nested block comments while preserving line count."""
    out: list[str] = []
    i = 0
    n = len(code)
    depth = 0
    in_string = False
    while i < n:
        ch = code[i]
        nxt = code[i + 1] if i + 1 < n else ""
        if depth == 0 and not in_string:
            if ch == "-" and nxt == "-":
                while i < n and code[i] != "\n":
                    i += 1
                continue
            if ch == "/" and nxt == "-":
                depth = 1
                i += 2
                continue
            if ch == '"':
                in_string = True
                out.append(ch)
                i += 1
                continue
            out.append(ch)
            i += 1
        elif in_string:
            out.append(ch)
            if ch == "\\" and i + 1 < n:
                out.append(code[i + 1])
                i += 2
                continue
            if ch == '"':
                in_string = False
            i += 1
        else:
            if ch == "/" and nxt == "-":
                depth += 1
                i += 2
            elif ch == "-" and nxt == "/":
                depth -= 1
                i += 2
            else:
                if ch == "\n":
                    out.append("\n")
                i += 1
    return "".join(out)


def check_lean_safety(code: str) -> list[str]:
    """Return list of safety violation tags if code uses forbidden host/FFI primitives."""
    if not code or not code.strip():
        return ["empty_code"]
    raw = code.encode("utf-8", errors="surrogatepass")
    if len(raw) > MAX_CODE_BYTES:
        return ["code_too_large"]
    if "\x00" in code:
        return ["null_byte"]
    stripped = strip_lean_comments(code)
    violations = [tag for tag, pattern in _UNSAFE_PATTERNS if pattern.search(stripped)]
    return violations


class AuditLimit(ValueError):
    """Reject an incomplete audit instead of treating its prefix as the full set."""

    def __init__(self, name: str) -> None:
        self.omitted = name[:256]
        super().__init__(
            f"公理审计超出每文件 {MAX_AUDIT_DECLARATIONS} 个声明或 "
            f"{MAX_AUDIT_BYTES // 1024} KiB 审计指令上限，未执行验证。"
            f"请拆分文件，超限位置为 {self.omitted}。"
        )


@contextmanager
def execution_slot(deadline: float, stop: threading.Event | None = None):
    """Count queue time towards the request deadline, with cancellation while queued."""
    while True:
        if stop is not None and stop.is_set():
            yield "stopped"
            return
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            yield "timeout"
            return
        if _RUN_SEMAPHORE.acquire(timeout=min(remaining, 0.05)):
            break
    try:
        if stop is not None and stop.is_set():
            yield "stopped"
        elif time.monotonic() >= deadline:
            yield "timeout"
        else:
            yield ""
    finally:
        _RUN_SEMAPHORE.release()


def extract_theorems(code: str) -> list[str]:
    """Extract non-private theorem/lemma names (with active namespace prefixes) for axiom audit."""
    stripped = strip_lean_comments(code)
    namespaces: list[list[str]] = []
    names: list[str] = []
    seen: set[str] = set()
    audit_bytes = 0
    for raw_line in stripped.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        ns_match = _NAMESPACE_RE.match(line)
        if ns_match:
            namespaces.append(ns_match.group(1).split("."))
            continue
        if re.fullmatch(r"(?:(?:noncomputable|public)\s+)?section(?:\s+\S+)?", line):
            namespaces.append([])
            continue
        end_match = _END_RE.match(line)
        if end_match and namespaces:
            target = end_match.group(1)
            if target is None or not namespaces[-1]:
                namespaces.pop()
            else:
                parts = target.split(".")
                if namespaces[-1] == parts:
                    namespaces.pop()
            continue
        decl = _DECL_RE.match(line)
        if decl:
            mods = decl.group("mods") or ""
            if "private" in mods or "local" in mods:
                continue
            short = decl.group("name")
            prefix = [seg for group in namespaces for seg in group]
            full = ".".join([*prefix, short]) if prefix else short
            if full not in seen:
                audit_bytes += len(f"#print axioms {full}\n".encode())
                if len(names) >= MAX_AUDIT_DECLARATIONS or audit_bytes > MAX_AUDIT_BYTES:
                    raise AuditLimit(full)
                seen.add(full)
                names.append(full)
    return names


def discover_lean(*, refresh: bool = False) -> dict[str, Any]:
    """Locate portable or system Lean 4 / Lake executables and available Lake workspaces."""
    global _DISCOVERY_CACHE
    env_bin = os.environ.get("SHIROS_LEAN_BIN", "").strip()
    cwd = Path.cwd()
    cache_key = (env_bin, str(LOCAL_ELAN), str(LOCAL_WORKSPACES), str(cwd))
    now = time.monotonic()
    if not refresh:
        with _DISCOVERY_LOCK:
            if (
                _DISCOVERY_CACHE is not None
                and _DISCOVERY_CACHE[1] == cache_key
                and (now - _DISCOVERY_CACHE[0]) < _DISCOVERY_TTL_SECONDS
            ):
                cached = _DISCOVERY_CACHE[2]
                return {**cached, "workspaces": list(cached["workspaces"])}

    exe = "lean.exe" if os.name == "nt" else "lean"
    lake_exe = "lake.exe" if os.name == "nt" else "lake"
    candidates: list[tuple[Path, Path | None]] = []

    if env_bin:
        p = Path(env_bin)
        candidates.append((p, p.parent.parent if p.parent.name == "bin" else None))

    candidates.append((LOCAL_ELAN / "bin" / exe, LOCAL_ELAN))
    user_elan = Path.home() / ".elan"
    candidates.append((user_elan / "bin" / exe, user_elan))
    which_lean = shutil.which("lean")
    if which_lean:
        p = Path(which_lean)
        candidates.append((p, p.parent.parent if p.parent.name == "bin" else None))

    lean_path: Path | None = None
    elan_home: Path | None = None
    for candidate, home in candidates:
        if candidate.is_file():
            lean_path = candidate
            elan_home = home
            break

    lake_path: Path | None = None
    if lean_path is not None:
        sibling = lean_path.with_name(lake_exe)
        if sibling.is_file():
            lake_path = sibling
    if lake_path is None:
        found_lake = shutil.which("lake")
        if found_lake:
            lake_path = Path(found_lake)

    workspaces = ["standalone"]
    if LOCAL_WORKSPACES.is_dir():
        for entry in sorted(LOCAL_WORKSPACES.iterdir()):
            if (
                entry.is_dir()
                and _WORKSPACE_RE.fullmatch(entry.name)
                and ((entry / "lakefile.lean").is_file() or (entry / "lakefile.toml").is_file())
            ):
                workspaces.append(entry.name)

    result: dict[str, Any] = {
        "lean_path": str(lean_path) if lean_path else None,
        "lake_path": str(lake_path) if lake_path else None,
        "elan_home": str(elan_home) if elan_home else None,
        "workspaces": workspaces,
    }
    # Temporary standalone proof directories inherit Elan's selection from their parent.
    standalone_cwd = ROOT
    if _elan_proxy(lean_path):
        standalone_cwd = next(p for p in (LOCAL_RUNS, *LOCAL_RUNS.parents) if p.is_dir())
    result["runtimes"] = {
        name: _workspace_runtime(result, name, standalone_cwd=standalone_cwd)
        for name in workspaces
    }
    standalone = result["runtimes"]["standalone"]
    toolchain = standalone["toolchain"]
    if cwd != standalone_cwd and lean_path is not None:
        active, _ = _active_lean_path(lean_path, elan_home, cwd)
        if active is None:
            toolchain = ""
        elif str(active) != standalone["lean_path"] or not _elan_proxy(lean_path):
            toolchain, _ = _probe_lean_version(active, elan_home, cwd)
    result["available"] = bool(toolchain)
    result["toolchain"] = toolchain
    result["toolchains"] = _discover_toolchains(elan_home, toolchain)
    with _DISCOVERY_LOCK:
        _DISCOVERY_CACHE = (time.monotonic(), cache_key, result)
    return {
        **result,
        "workspaces": list(workspaces),
        "toolchains": [dict(t) for t in result["toolchains"]],
    }


def _escape_toolchain_name(spec: str) -> str:
    normalized = spec.strip()
    if re.fullmatch(r"v?\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?", normalized):
        normalized = "leanprover/lean4:" + (
            normalized if normalized.startswith("v") else "v" + normalized
        )
    name = normalized.replace("/", "--").replace(":", "---").replace("\\", "--")
    if not name or name in {".", ".."} or "/" in name or "\\" in name or ".." in name:
        raise ValueError("lean.invalid_toolchain")
    return name


def _unescape_toolchain_id(dirname: str) -> str:
    return dirname.replace("---", ":").replace("--", "/")


def _discover_toolchains(
    elan_home: Path | None, default_version_banner: str
) -> list[dict[str, Any]]:
    """Enumerate installed Elan toolchains without triggering downloads."""
    items: list[dict[str, Any]] = []
    if elan_home is None:
        return items
    tc_root = elan_home / "toolchains"
    if not tc_root.is_dir():
        return items
    exe = "lean.exe" if os.name == "nt" else "lean"
    default_ver_match = re.search(
        r"version\s+([0-9.]+(?:-[A-Za-z0-9.-]+)?)", default_version_banner
    )
    default_ver = default_ver_match.group(1) if default_ver_match else ""
    for entry in sorted(tc_root.iterdir(), reverse=True):
        if not entry.is_dir():
            continue
        lean_bin = entry / "bin" / exe
        if not lean_bin.is_file():
            continue
        tc_id = _unescape_toolchain_id(entry.name)
        ver_match = re.search(r"v?(\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?)", tc_id)
        ver = ver_match.group(1) if ver_match else entry.name
        items.append(
            {
                "id": tc_id,
                "dir_name": entry.name,
                "version": ver,
                "label": f"Lean {ver}",
                "is_default": bool(default_ver and ver == default_ver),
                "available": True,
            }
        )
    return items


def _elan_proxy(lean: Path | None) -> bool:
    if lean is None:
        return False
    try:
        return lean.samefile(lean.with_name("elan.exe" if os.name == "nt" else "elan"))
    except OSError:
        return False


def _active_lean_path(lean: Path, home: Path | None, cwd: Path) -> tuple[Path | None, str]:
    if not _elan_proxy(lean):
        return lean, ""
    elan = lean.with_name("elan.exe" if os.name == "nt" else "elan")
    try:
        probe = subprocess.run(
            [str(elan), "dump-state", "--no-net"],
            cwd=cwd,
            env=_lean_env(home, lean.parent),
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=3,
            check=True,
            creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
        )
        state = json.loads(probe.stdout)["toolchains"]
        active = state.get("resolved_active") or {}
        name = active.get("live", {}).get("Ok") or active.get("cached")
        if not name:
            return None, "Elan has no resolved offline toolchain for this directory."
        for installed in state["installed"]:
            if installed["resolved_name"] == name:
                binary = Path(installed["path"]) / "bin" / lean.name
                if binary.is_file():
                    return binary, ""
        return None, f"Lean toolchain is not installed: {name}"
    except (OSError, subprocess.SubprocessError, ValueError, TypeError, KeyError, AttributeError):
        return None, "Elan could not resolve its active toolchain offline."


def _probe_lean_version(lean: Path, home: Path | None, cwd: Path) -> tuple[str, str]:
    try:
        probe = subprocess.run(
            [str(lean), "--version"],
            cwd=cwd,
            env=_lean_env(home, lean.parent),
            capture_output=True,
            text=True,
            timeout=8,
            creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        return "", str(exc)[:1000]
    output = (probe.stdout or probe.stderr).strip()
    if probe.returncode == 0 and output:
        return output.splitlines()[0], ""
    return "", (probe.stderr or probe.stdout).strip()[:1000]


def _standalone_toolchain_runtime(info: dict[str, Any], toolchain_spec: str) -> dict[str, Any]:
    """Resolve an explicit installed Elan toolchain for standalone runs without downloads."""
    home = Path(info["elan_home"]) if info.get("elan_home") else None
    escaped = _escape_toolchain_name(toolchain_spec)
    exe = "lean.exe" if os.name == "nt" else "lean"
    lake_exe = "lake.exe" if os.name == "nt" else "lake"
    lean = (home / "toolchains" / escaped / "bin" / exe) if home else None
    lake = lean.with_name(lake_exe) if lean else None
    result = {
        "workspace": "standalone",
        "required_toolchain": toolchain_spec.strip(),
        "toolchain": "",
        "available": False,
        "built": True,
        "has_mathlib": False,
        "lean_path": str(lean) if lean else None,
        "lake_path": str(lake) if lake else None,
        "message": "",
    }
    if lean is None or not lean.is_file():
        result["message"] = f"Lean toolchain is not installed: {toolchain_spec.strip()}"
        return result
    result["toolchain"], result["message"] = _probe_lean_version(lean, home, ROOT)
    result["available"] = bool(result["toolchain"])
    return result


def _lean_env(elan_home: Path | None, bin_dir: Path | None) -> dict[str, str]:
    env: dict[str, str] = {}
    for key in ("SYSTEMROOT", "WINDIR", "COMSPEC", "TEMP", "TMP", "HOME", "USERPROFILE"):
        val = os.environ.get(key)
        if val:
            env[key] = val
    if elan_home is not None:
        env["ELAN_HOME"] = str(elan_home)
    path_parts: list[str] = []
    if bin_dir is not None:
        path_parts.append(str(bin_dir))
    # Lake needs Git even for local pinned dependencies. Do not inherit the
    # caller's entire environment (which may contain API keys or credentials).
    for command in ("git", "curl", "tar"):
        executable = shutil.which(command)
        if executable:
            path_parts.append(str(Path(executable).parent))
    if os.name == "nt":
        sysroot = os.environ.get("SYSTEMROOT", r"C:\Windows")
        path_parts.append(str(Path(sysroot) / "System32"))
    else:
        path_parts.append("/usr/bin:/bin")
    env["PATH"] = os.pathsep.join(dict.fromkeys(path_parts))
    return env


def _workspace_runtime(
    info: dict[str, Any], workspace: str, *, standalone_cwd: Path | None = None
) -> dict[str, Any]:
    """Resolve an installed project toolchain without downloading or building anything."""
    if workspace != "standalone" and not _WORKSPACE_RE.fullmatch(workspace):
        raise ValueError("lean.invalid_workspace")
    cwd = (standalone_cwd or ROOT) if workspace == "standalone" else LOCAL_WORKSPACES / workspace
    if workspace != "standalone" and not (
        (cwd / "lakefile.lean").is_file() or (cwd / "lakefile.toml").is_file()
    ):
        raise ValueError("lean.workspace_not_found")
    home = Path(info["elan_home"]) if info.get("elan_home") else None
    required = ""
    pin = cwd / "lean-toolchain"
    if workspace != "standalone" and pin.is_file():
        required = pin.read_text(encoding="utf-8").strip()[:1000]
    lean = Path(info["lean_path"]) if info.get("lean_path") else None
    lake = Path(info["lake_path"]) if info.get("lake_path") else None
    selection_error = ""
    if lean is not None and _elan_proxy(lean):
        lean, selection_error = _active_lean_path(lean, home, cwd)
        lake = lean.with_name("lake.exe" if os.name == "nt" else "lake") if lean else None
    elif required:
        # Elan stores named and linked toolchains under this escaped directory.
        normalized = required
        if re.fullmatch(r"v?\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?", required):
            normalized = "leanprover/lean4:" + (
                required if required.startswith("v") else "v" + required
            )
        name = normalized.replace("/", "--").replace(":", "---").replace("\\", "--")
        if name in {".", ".."}:
            raise ValueError("lean.invalid_toolchain")
        lean = (
            (home / "toolchains" / name / "bin" / ("lean.exe" if os.name == "nt" else "lean"))
            if home
            else None
        )
        lake = lean.with_name("lake.exe" if os.name == "nt" else "lake") if lean else None
    built = workspace == "standalone" or (cwd / ".lake" / "build").is_dir()
    has_mathlib = False
    if workspace != "standalone":
        if (cwd / ".lake" / "packages" / "mathlib").is_dir():
            has_mathlib = True
        else:
            for lf in (cwd / "lakefile.toml", cwd / "lakefile.lean"):
                if lf.is_file():
                    try:
                        if "mathlib" in lf.read_text(encoding="utf-8", errors="ignore").lower():
                            has_mathlib = True
                            break
                    except OSError:
                        pass
    result = {
        "workspace": workspace,
        "required_toolchain": required,
        "toolchain": "",
        "available": False,
        "built": built,
        "has_mathlib": has_mathlib,
        "lean_path": str(lean) if lean else None,
        "lake_path": str(lake) if lake else None,
        "message": "",
    }
    if (
        lean is None
        or not lean.is_file()
        or (workspace != "standalone" and (lake is None or not lake.is_file()))
    ):
        result["message"] = selection_error or (
            f"Lean toolchain is not installed: {required or workspace}"
        )
        return result
    result["toolchain"], result["message"] = _probe_lean_version(lean, home, cwd)
    result["available"] = bool(result["toolchain"])
    return result


def parse_lean_diagnostics(
    stdout: str, stderr: str, user_line_count: int
) -> tuple[list[dict[str, Any]], dict[str, list[str]], bool, bool]:
    """Parse Lean 4 `--json` output (or text fallback) into user diagnostics & axiom audit."""
    user_diags: list[dict[str, Any]] = []
    axioms: dict[str, list[str]] = {}
    has_sorry = False
    synthetic_error = False
    parsed_json = False

    for line in stdout.splitlines():
        raw = line.strip()
        if not raw or not raw.startswith("{"):
            continue
        try:
            item = json.loads(raw)
        except json.JSONDecodeError:
            continue
        if not isinstance(item, dict) or "severity" not in item:
            continue
        parsed_json = True
        pos = item.get("pos") or {}
        end = item.get("endPos") or {}
        line_no = int(pos.get("line", 0) or 0)
        col_no = int(pos.get("column", 0) or 0)
        severity = str(item.get("severity", "information"))
        message = str(item.get("data", "")).strip()
        kind = str(item.get("kind", ""))

        if line_no > user_line_count:
            if severity == "information":
                m_none = _AXIOM_NONE_RE.match(message)
                m_list = _AXIOM_LIST_RE.match(message)
                if m_none:
                    axioms[m_none.group(1)] = []
                elif m_list:
                    parsed = [a.strip() for a in m_list.group(2).split(",") if a.strip()]
                    axioms[m_list.group(1)] = parsed
                    if "sorryAx" in parsed:
                        has_sorry = True
            elif severity == "error":
                synthetic_error = True
            continue

        if kind == "hasSorry" or ("declaration uses" in message and "sorry" in message):
            has_sorry = True
        user_diags.append(
            {
                "severity": severity,
                "line": line_no,
                "column": col_no,
                "end_line": int(end.get("line", line_no) or line_no),
                "end_column": int(end.get("column", col_no) or col_no),
                "kind": kind,
                "message": message,
            }
        )

    if not parsed_json:
        combined = "\n".join(part for part in (stdout, stderr) if part)
        for raw in combined.splitlines():
            m = _TEXT_DIAG_RE.match(raw.strip())
            if not m:
                continue
            line_no = int(m.group("line"))
            sev = "information" if m.group("sev") == "info" else m.group("sev")
            msg = m.group("msg").strip()
            if line_no > user_line_count:
                if sev == "error":
                    synthetic_error = True
                continue
            if "declaration uses" in msg and "sorry" in msg:
                has_sorry = True
            user_diags.append(
                {
                    "severity": sev,
                    "line": line_no,
                    "column": int(m.group("col")),
                    "end_line": line_no,
                    "end_column": int(m.group("col")),
                    "kind": "",
                    "message": msg,
                }
            )

    return user_diags, axioms, has_sorry, synthetic_error


def run_lean_verification(
    code: str,
    *,
    workspace: str = "standalone",
    toolchain: str = "",
    timeout_seconds: int = DEFAULT_TIMEOUT_SECONDS,
    check_axioms: bool = True,
    sandbox: bool = True,
) -> dict[str, Any]:
    """Execute Lean 4 on source text and return structured verification result."""
    if workspace != "standalone" and not _WORKSPACE_RE.fullmatch(workspace):
        raise ValueError("lean.invalid_workspace")
    timeout_seconds = max(1, min(timeout_seconds, MAX_TIMEOUT_SECONDS))
    code_sha = hashlib.sha256(code.encode("utf-8", errors="replace")).hexdigest()
    try:
        theorems = extract_theorems(code)
    except AuditLimit as exc:
        return {
            "status": "failed",
            "toolchain": "",
            "workspace": workspace,
            "code_sha256": code_sha,
            "exit_code": None,
            "duration_ms": 0,
            "has_sorry": False,
            "has_custom_axioms": False,
            "custom_axioms": [],
            "theorem_names": [],
            "axioms": {},
            "audit_status": "incomplete",
            "audit_missing": [exc.omitted],
            "diagnostics": [
                {
                    "severity": "error",
                    "line": 1,
                    "column": 0,
                    "end_line": 1,
                    "end_column": 0,
                    "kind": "audit_limit",
                    "message": str(exc),
                }
            ],
            "stdout": "",
            "stderr": "",
        }

    if sandbox:
        violations = check_lean_safety(code)
        if violations:
            return {
                "status": "rejected",
                "toolchain": "",
                "workspace": workspace,
                "code_sha256": code_sha,
                "exit_code": None,
                "duration_ms": 0,
                "has_sorry": False,
                "has_custom_axioms": False,
                "custom_axioms": [],
                "theorem_names": theorems,
                "axioms": {},
                "diagnostics": [
                    {
                        "severity": "error",
                        "line": 1,
                        "column": 0,
                        "end_line": 1,
                        "end_column": 0,
                        "kind": "sandbox",
                        "message": "Blocked by Lean sandbox policy: " + ", ".join(violations),
                    }
                ],
                "stdout": "",
                "stderr": "",
            }

    discovered = discover_lean()
    if workspace == "standalone" and toolchain.strip():
        runtime = _standalone_toolchain_runtime(discovered, toolchain.strip())
    else:
        runtime = discovered.get("runtimes", {}).get(workspace)
        if runtime is None:
            runtime = _workspace_runtime(discovered, workspace)
    info = {**discovered, **runtime}
    if not info["available"] or not info["lean_path"]:
        return {
            "status": "unavailable",
            "toolchain": "",
            "workspace": workspace,
            "code_sha256": code_sha,
            "exit_code": None,
            "duration_ms": 0,
            "has_sorry": False,
            "has_custom_axioms": False,
            "custom_axioms": [],
            "theorem_names": theorems,
            "axioms": {},
            "diagnostics": [
                {
                    "severity": "error",
                    "line": 1,
                    "column": 0,
                    "end_line": 1,
                    "end_column": 0,
                    "kind": "toolchain",
                    "message": (
                        info.get("message")
                        or "Lean 4 toolchain is not installed. "
                        "Install elan into .local/elan or set SHIROS_LEAN_BIN."
                    ),
                }
            ],
            "stdout": "",
            "stderr": "",
        }

    lean_path = Path(info["lean_path"])
    lake_path = Path(info["lake_path"]) if info["lake_path"] else None
    elan_home = Path(info["elan_home"]) if info["elan_home"] else None
    env = _lean_env(elan_home, lean_path.parent)

    ws_dir: Path | None = None
    if workspace != "standalone":
        candidate_ws = LOCAL_WORKSPACES / workspace
        if not candidate_ws.is_dir() or lake_path is None:
            raise ValueError("lean.workspace_not_found")
        ws_dir = candidate_ws

    normalized = code.replace("\r\n", "\n")
    user_line_count = normalized.count("\n") + 1
    full_source = normalized
    if check_axioms and theorems:
        if not full_source.endswith("\n"):
            full_source += "\n"
        full_source += "\n-- __SHIROS_AXIOM_AUDIT__\n"
        for name in theorems:
            full_source += f"#print axioms {name}\n"

    LOCAL_RUNS.mkdir(parents=True, exist_ok=True)
    started = time.perf_counter()
    deadline = time.monotonic() + timeout_seconds
    with (
        execution_slot(deadline) as waiting,
        tempfile.TemporaryDirectory(dir=LOCAL_RUNS, prefix="run-") as tmpdir,
    ):
        src_file = Path(tmpdir) / "Main.lean"
        src_file.write_text(full_source, encoding="utf-8")
        if ws_dir is not None and lake_path is not None:
            cmd = [str(lake_path), "env", str(lean_path), "--json", str(src_file)]
            cwd = ws_dir
        else:
            cmd = [str(lean_path), "--json", str(src_file)]
            cwd = Path(tmpdir)
        try:
            if waiting:
                raise subprocess.TimeoutExpired(cmd, timeout_seconds)
            completed = subprocess.run(
                cmd,
                cwd=cwd,
                env=env,
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=max(0.001, deadline - time.monotonic()),
                creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
            )
        except subprocess.TimeoutExpired:
            elapsed = int((time.perf_counter() - started) * 1000)
            return {
                "status": "timeout",
                "toolchain": info["toolchain"],
                "workspace": workspace,
                "code_sha256": code_sha,
                "exit_code": None,
                "duration_ms": elapsed,
                "has_sorry": False,
                "has_custom_axioms": False,
                "custom_axioms": [],
                "theorem_names": theorems,
                "axioms": {},
                "diagnostics": [
                    {
                        "severity": "error",
                        "line": 1,
                        "column": 0,
                        "end_line": 1,
                        "end_column": 0,
                        "kind": "timeout",
                        "message": f"Lean verification timed out after {timeout_seconds}s.",
                    }
                ],
                "stdout": "",
                "stderr": "",
            }

    elapsed = int((time.perf_counter() - started) * 1000)
    # Audit before truncating the raw display. A large #eval can otherwise hide a sorry.
    stdout = (completed.stdout or "")[:MAX_OUTPUT_CHARS]
    stderr = (completed.stderr or "")[:MAX_OUTPUT_CHARS]
    diagnostics, axioms, has_sorry, synthetic_error = parse_lean_diagnostics(
        completed.stdout or "", completed.stderr or "", user_line_count
    )
    for d in diagnostics:
        if len(d["message"]) > MAX_OUTPUT_CHARS:
            d["message"] = d["message"][:MAX_OUTPUT_CHARS] + "…"
    if completed.returncode != 0 and not any(d["severity"] == "error" for d in diagnostics):
        diagnostics.append(
            {
                "severity": "error",
                "line": 1,
                "column": 0,
                "end_line": 1,
                "end_column": 0,
                "kind": "process",
                "message": stderr.strip()
                or stdout.strip()
                or f"Lean exited with code {completed.returncode}.",
            }
        )
    missing = [n for n in theorems if n not in axioms] if check_axioms else []
    if missing or synthetic_error:
        diagnostics.append(
            {
                "severity": "error",
                "line": 1,
                "column": 0,
                "end_line": 1,
                "end_column": 0,
                "kind": "audit_incomplete",
                "message": "公理审计不完整，未能核实全部声明的依赖。"
                + "、".join(missing[:8])[:1024],
            }
        )
    user_errors = [d for d in diagnostics if d["severity"] == "error"]
    custom_axioms = sorted(
        {
            ax
            for ax_list in axioms.values()
            for ax in ax_list
            if ax not in STANDARD_AXIOMS and ax != "sorryAx"
        }
    )
    if user_errors or (completed.returncode != 0 and not synthetic_error):
        status = "failed"
    elif has_sorry:
        status = "sorry"
    else:
        status = "verified"

    return {
        "status": status,
        "audit_status": (
            "disabled"
            if not check_axioms
            else "incomplete"
            if missing or synthetic_error
            else "complete"
        ),
        "audit_missing": missing,
        "toolchain": info["toolchain"],
        "workspace": workspace,
        "code_sha256": code_sha,
        "exit_code": completed.returncode,
        "duration_ms": elapsed,
        "has_sorry": has_sorry,
        "has_custom_axioms": bool(custom_axioms),
        "custom_axioms": custom_axioms,
        "theorem_names": theorems,
        "axioms": axioms,
        "diagnostics": diagnostics,
        "stdout": stdout,
        "stderr": stderr,
    }


class LeanService:
    def __init__(self, engine: Engine, actor: UUID, scope: UUID, client: str = "local") -> None:
        self.engine = engine
        self.actor = actor
        self.scope = scope
        self.client = client

    def status(self, *, refresh: bool = False) -> dict[str, Any]:
        with self.engine.connect() as c:
            perms = DatabasePermissions(c)
            perms.require(self.actor, self.scope, "read")
            can_verify = perms.has(self.actor, self.scope, "lean_verify")
            counts = (
                c.execute(
                    text(
                        "SELECT status, count(*) AS cnt FROM lean_verifications "
                        "WHERE scope_id=:s GROUP BY status"
                    ),
                    {"s": self.scope},
                )
                .mappings()
                .all()
            )
        stats = {row["status"]: int(row["cnt"]) for row in counts}
        info = discover_lean(refresh=refresh)
        return {
            "available": info["available"],
            "toolchain": info["toolchain"],
            "workspaces": info["workspaces"],
            "toolchains": info.get("toolchains", []),
            "workspace_details": {
                name: {
                    key: value
                    for key, value in runtime.items()
                    if key not in {"lean_path", "lake_path"}
                }
                for name, runtime in info["runtimes"].items()
            },
            "can_verify": can_verify,
            "stats": {
                "total": sum(stats.values()),
                "verified": stats.get("verified", 0),
                "sorry": stats.get("sorry", 0),
                "failed": stats.get("failed", 0),
                "timeout": stats.get("timeout", 0),
            },
            "templates": TEMPLATES,
        }

    def verify(self, req: LeanVerifyRequest) -> dict[str, Any]:
        code = req.code
        title = req.title.strip()
        file_revision: int | None = None
        workspace = req.workspace or "standalone"
        entry_revision = None
        linked_revision = None

        with self.engine.connect() as c:
            perms = DatabasePermissions(c)
            perms.require(self.actor, self.scope, "read")
            perms.require(self.actor, self.scope, "lean_verify")

            if req.file_id is not None:
                frow = (
                    c.execute(
                        text(
                            "SELECT filename,content,revision FROM library_files "
                            "WHERE id=:id AND scope_id=:s"
                        ),
                        {"id": req.file_id, "s": self.scope},
                    )
                    .mappings()
                    .first()
                )
                if frow is None:
                    raise ValueError("files.not_found")
                file_revision = int(frow["revision"])
                if not title:
                    title = str(frow["filename"])
                if code is None:
                    try:
                        code = bytes(frow["content"]).decode("utf-8")
                    except UnicodeDecodeError:
                        raise ValueError("files.not_text") from None

            if req.kb_entry_id is not None:
                erow = (
                    c.execute(
                        text(
                            "SELECT e.title,e.revision,e.lean_code,e.lean_file_id,p.lean_workspace "
                            "FROM kb_entries e LEFT JOIN kb_projects p "
                            "ON p.id=e.project_id AND p.scope_id=e.scope_id "
                            "WHERE e.id=:id AND e.scope_id=:s AND NOT e.deleted"
                        ),
                        {"id": req.kb_entry_id, "s": self.scope},
                    )
                    .mappings()
                    .first()
                )
                if erow is None:
                    raise ValueError("kb.entry_not_found")
                entry_revision = erow["revision"]
                if not title:
                    title = str(erow["title"])
                if "workspace" not in req.model_fields_set and erow["lean_workspace"]:
                    workspace = str(erow["lean_workspace"])
                if code is None:
                    if erow["lean_code"]:
                        code = str(erow["lean_code"])
                    elif erow["lean_file_id"] is not None:
                        frow2 = (
                            c.execute(
                                text(
                                    "SELECT content,revision FROM library_files "
                                    "WHERE id=:id AND scope_id=:s"
                                ),
                                {"id": erow["lean_file_id"], "s": self.scope},
                            )
                            .mappings()
                            .first()
                        )
                        if frow2 is not None:
                            file_revision = linked_revision = int(frow2["revision"])
                            code = bytes(frow2["content"]).decode("utf-8")

        if code is None or not code.strip():
            raise ValueError("lean.empty_code")

        result = run_lean_verification(
            code,
            workspace=workspace,
            toolchain=req.toolchain,
            timeout_seconds=req.timeout_seconds,
            check_axioms=req.check_axioms,
            sandbox=True,
        )

        run_id = uuid4()
        if req.save_record:
            with self.engine.begin() as c:
                # Never publish the status of a different draft or an obsolete revision.
                if req.kb_entry_id is not None:
                    matched = c.scalar(
                        text(
                            "SELECT e.id FROM kb_entries e WHERE e.scope_id=:s AND e.id=:eid "
                            "AND NOT e.deleted AND e.revision=:rev AND (e.lean_code=:src OR "
                            "(e.lean_code='' AND EXISTS (SELECT 1 FROM library_files f "
                            "WHERE f.scope_id=e.scope_id AND f.id=e.lean_file_id "
                            "AND f.revision=:linked))) FOR UPDATE"
                        ),
                        {
                            "s": self.scope, "eid": req.kb_entry_id, "rev": entry_revision,
                            "src": code, "linked": linked_revision,
                        },
                    )
                    if not matched:
                        req = req.model_copy(update={"kb_entry_id": None})
                self._persist_run(
                    c,
                    run_id=run_id,
                    req=req,
                    title=title or "Untitled.lean",
                    code=code,
                    file_revision=file_revision,
                    result=result,
                )
                if req.kb_entry_id is not None:
                    mapped = (
                        result["status"]
                        if result["status"] in {"verified", "sorry", "failed", "timeout"}
                        else "failed"
                    )
                    c.execute(
                        text(
                            "UPDATE kb_entries SET lean_status=:st,last_lean_run_id=:rid,"
                            "updated_at=now() WHERE id=:eid AND scope_id=:s"
                        ),
                        {"st": mapped, "rid": run_id, "eid": req.kb_entry_id, "s": self.scope},
                    )
                    c.execute(
                        text(
                            "INSERT INTO kb_audit(scope_id,actor_id,entity_id,action,detail) "
                            "VALUES (:s,:a,:e,'lean.verify',CAST(:d AS jsonb))"
                        ),
                        {
                            "s": self.scope,
                            "a": self.actor,
                            "e": req.kb_entry_id,
                            "d": json.dumps(
                                {
                                    "run_id": str(run_id),
                                    "status": result["status"],
                                    "has_sorry": result["has_sorry"],
                                    "has_custom_axioms": result["has_custom_axioms"],
                                    "toolchain": result["toolchain"],
                                    "duration_ms": result["duration_ms"],
                                }
                            ),
                        },
                    )

        return {
            "id": str(run_id) if req.save_record else None,
            "title": title or "Untitled.lean",
            "kb_entry_id": str(req.kb_entry_id) if req.kb_entry_id else None,
            "file_id": str(req.file_id) if req.file_id else None,
            "file_revision": file_revision,
            "saved": req.save_record,
            **result,
        }

    def _persist_run(
        self,
        c: Connection,
        *,
        run_id: UUID,
        req: LeanVerifyRequest,
        title: str,
        code: str,
        file_revision: int | None,
        result: dict[str, Any],
    ) -> None:
        c.execute(
            text(
                "INSERT INTO lean_verifications "
                "(id,scope_id,actor_id,client,kb_entry_id,file_id,file_revision,title,code,"
                "code_sha256,toolchain,workspace,status,exit_code,duration_ms,has_sorry,"
                "has_custom_axioms,diagnostics,axioms,theorem_names,stdout,stderr) "
                "VALUES (:id,:s,:a,:cl,:eid,:fid,:frev,:t,:code,:sha,:tc,:ws,:st,:ec,:ms,"
                ":hs,:hca,CAST(:diag AS jsonb),CAST(:ax AS jsonb),CAST(:th AS jsonb),:out,:err)"
            ),
            {
                "id": run_id,
                "s": self.scope,
                "a": self.actor,
                "cl": self.client,
                "eid": req.kb_entry_id,
                "fid": req.file_id,
                "frev": file_revision,
                "t": title[:250],
                "code": code,
                "sha": result["code_sha256"],
                "tc": result["toolchain"],
                "ws": result["workspace"],
                "st": result["status"],
                "ec": result["exit_code"],
                "ms": result["duration_ms"],
                "hs": result["has_sorry"],
                "hca": result["has_custom_axioms"],
                "diag": json.dumps(result["diagnostics"], ensure_ascii=False),
                "ax": json.dumps(result["axioms"], ensure_ascii=False),
                "th": json.dumps(result["theorem_names"], ensure_ascii=False),
                "out": result["stdout"],
                "err": result["stderr"],
            },
        )

    def list_runs(self, query: LeanRunsQuery) -> dict[str, Any]:
        with self.engine.connect() as c:
            DatabasePermissions(c).require(self.actor, self.scope, "read")
            conds = ["scope_id=:s"]
            params: dict[str, Any] = {
                "s": self.scope,
                "offset": query.offset,
                "limit": query.limit,
            }
            if query.kb_entry_id is not None:
                conds.append("kb_entry_id=:eid")
                params["eid"] = query.kb_entry_id
            if query.file_id is not None:
                conds.append("file_id=:fid")
                params["fid"] = query.file_id
            if query.status is not None:
                conds.append("status=:st")
                params["st"] = query.status
            where = " AND ".join(conds)
            total = int(
                c.scalar(text("SELECT count(*) FROM lean_verifications WHERE " + where), params)
                or 0
            )
            rows = (
                c.execute(
                    text(
                        "SELECT id,client,kb_entry_id,file_id,file_revision,title,code_sha256,"
                        "toolchain,workspace,status,exit_code,duration_ms,has_sorry,"
                        "has_custom_axioms,theorem_names,jsonb_array_length(diagnostics) AS "
                        "diagnostic_count,created_at "
                        "FROM lean_verifications WHERE "
                        + where
                        + " ORDER BY created_at DESC,id LIMIT :limit OFFSET :offset"
                    ),
                    params,
                )
                .mappings()
                .all()
            )
            return {
                "items": [dict(r) for r in rows],
                "total": total,
                "offset": query.offset,
                "limit": query.limit,
            }

    def detail(self, run_id: UUID) -> dict[str, Any]:
        with self.engine.connect() as c:
            DatabasePermissions(c).require(self.actor, self.scope, "read")
            row = (
                c.execute(
                    text("SELECT * FROM lean_verifications WHERE id=:id AND scope_id=:s"),
                    {"id": run_id, "s": self.scope},
                )
                .mappings()
                .first()
            )
            if row is None:
                raise ValueError("lean.run_not_found")
            item = dict(row)
            axioms_map: dict[str, list[str]] = item.get("axioms") or {}
            item["custom_axioms"] = sorted(
                {
                    ax
                    for ax_list in axioms_map.values()
                    for ax in ax_list
                    if ax not in STANDARD_AXIOMS and ax != "sorryAx"
                }
            )
            return item
