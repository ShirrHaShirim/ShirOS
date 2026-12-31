"""Built-in Academic Python computation runner with multi-environment switching,
automatic SymPy LaTeX capture, and Matplotlib figure capture."""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from contextlib import ExitStack
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Connection, Engine, text

from shiros.identity import DatabasePermissions, os_principal

ROOT = Path(__file__).resolve().parents[2]
LOCAL_PYTHON_ENVS = ROOT / ".local" / "python-envs"
LOCAL_PYTHON_RUNS = ROOT / ".local" / "python-runs"

MAX_CODE_BYTES = 256 * 1024
MAX_OUTPUT_CHARS = 64_000
MAX_TIMEOUT_SECONDS = 120
DEFAULT_TIMEOUT_SECONDS = 20
MAX_HISTORY_ITEMS = 40
MAX_IMAGES = 6

_RUN_SEMAPHORE = threading.Semaphore(2)
_ACTIVE_LOCK = threading.Lock()
_ACTIVE: dict[tuple[UUID, UUID, UUID], threading.Event] = {}
_DISCOVERY_LOCK = threading.Lock()
_HISTORY_LOCK = threading.Lock()
_DISCOVERY_CACHE: tuple[float, tuple[str, str], dict[str, Any]] | None = None
_DISCOVERY_TTL_SECONDS = 60.0
_ENV_NAME_RE = re.compile(r"^[a-zA-Z0-9._-]{1,64}$")

_SCIENTIFIC_PACKAGES = (
    "numpy",
    "scipy",
    "sympy",
    "mpmath",
    "matplotlib",
    "networkx",
    "pandas",
    "PIL",
)

PYTHON_TEMPLATES: list[dict[str, str]] = [
    {
        "key": "riemann_zeta",
        "title": "黎曼 ζ 函数与 Hardy Z(t) 零点验算 (mpmath + matplotlib)",
        "category": "number_theory",
        "code": (
            "import mpmath as mp\n"
            "import numpy as np\n"
            "import matplotlib.pyplot as plt\n\n"
            "mp.mp.dps = 25\n"
            "zeros = [mp.zetazero(k) for k in range(1, 6)]\n"
            "display_table(\n"
            "    ['序号 k', '虚部 γ_k', '|ζ(1/2 + iγ_k)|'],\n"
            "    [\n"
            "        [str(k + 1), mp.nstr(z.imag, 14), mp.nstr(abs(mp.zeta(z)), 4)]\n"
            "        for k, z in enumerate(zeros)\n"
            "    ],\n"
            "    title='前 5 个非平凡零点（临界线 Re(s) = 1/2）',\n"
            ")\n\n"
            "ts = np.linspace(0.5, 36.0, 420)\n"
            "zs = [float(mp.siegelz(t)) for t in ts]\n"
            "fig, ax = plt.subplots(figsize=(7.2, 3.6))\n"
            "ax.axhline(0, color='#888', lw=0.9, ls='--')\n"
            "ax.plot(ts, zs, color='#315a99', lw=1.8, label='Hardy Z(t)')\n"
            "for z in zeros:\n"
            "    ax.scatter([float(z.imag)], [0.0], color='#b44148', s=32, zorder=4)\n"
            "ax.set_title('Hardy Z(t) on the Critical Line')\n"
            "ax.set_xlabel('t')\n"
            "ax.set_ylabel('Z(t)')\n"
            "ax.grid(alpha=0.25)\n"
            "ax.legend()\n"
            "plt.tight_layout()\n"
        ),
    },
    {
        "key": "sympy_calculus",
        "title": "符号推导、级数展开与 LaTeX 输出 (SymPy)",
        "category": "symbolic",
        "code": (
            "import sympy as sp\n\n"
            "x = sp.Symbol('x', real=True)\n"
            "expr = sp.exp(-x**2) * sp.cos(2 * x)\n"
            "integral = sp.integrate(expr, (x, -sp.oo, sp.oo))\n"
            "series = sp.series(sp.log(1 + sp.sin(x)), x, 0, 6)\n\n"
            "eq_int = sp.Eq(sp.Integral(expr, (x, -sp.oo, sp.oo)), integral)\n"
            "display_latex(eq_int, title='高斯傅里叶积分')\n"
            "display_latex(series, title='Taylor 展开')\n\n"
            "A = sp.Matrix([[2, 1, 0], [1, 2, 1], [0, 1, 2]])\n"
            "eq_poly = sp.Eq(sp.Symbol('P_A(lambda)'), A.charpoly().as_expr())\n"
            "display_latex(eq_poly, title='特征多项式')\n"
            "print('Eigenvalues:', A.eigenvals())\n"
        ),
    },
    {
        "key": "spectral_semicircle",
        "title": "随机对称矩阵特征谱与 Wigner 半圆律 (NumPy + Matplotlib)",
        "category": "physics",
        "code": (
            "import numpy as np\n"
            "import matplotlib.pyplot as plt\n\n"
            "rng = np.random.default_rng(42)\n"
            "n = 400\n"
            "M = rng.standard_normal((n, n))\n"
            "H = (M + M.T) / np.sqrt(2 * n)\n"
            "eigs = np.linalg.eigvalsh(H)\n\n"
            "xs = np.linspace(-2.0, 2.0, 300)\n"
            "rho = np.sqrt(np.maximum(0.0, 4.0 - xs**2)) / (2.0 * np.pi)\n\n"
            "fig, ax = plt.subplots(figsize=(7.0, 3.8))\n"
            "ax.hist(\n"
            "    eigs, bins=36, density=True, alpha=0.65,\n"
            "    color='#315a99', edgecolor='white', label='Empirical GOE',\n"
            ")\n"
            "ax.plot(xs, rho, color='#963d4e', lw=2.2, label='Wigner semicircle')\n"
            "ax.set_title(f'GOE Eigenvalue Distribution (N = {n})')\n"
            "ax.set_xlabel(r'$\\lambda$')\n"
            "ax.set_ylabel('Density')\n"
            "ax.grid(alpha=0.22)\n"
            "ax.legend()\n"
            "plt.tight_layout()\n"
            "print(f'Spectral radius = {np.max(np.abs(eigs)):.4f} (theoretical limit 2.0000)')\n"
        ),
    },
    {
        "key": "group_s3",
        "title": "对称群 S₃ 凯莱表与正规子群检验 (纯 Python)",
        "category": "algebra",
        "code": (
            "from itertools import permutations\n\n"
            "elems = list(permutations((0, 1, 2)))\n"
            "names = {\n"
            "    (0,1,2): 'e', (1,0,2): '(12)', (0,2,1): '(23)',\n"
            "    (2,1,0): '(13)', (1,2,0): '(123)', (2,0,1): '(132)',\n"
            "}\n"
            "def mul(p, q): return tuple(p[q[i]] for i in range(3))\n"
            "def inv(p): return tuple(p.index(i) for i in range(3))\n\n"
            "headers = ['∘'] + [names[g] for g in elems]\n"
            "rows = [[names[a]] + [names[mul(a, b)] for b in elems] for a in elems]\n"
            "display_table(headers, rows, title='对称群 S₃ 乘法表（Cayley Table）')\n\n"
            "A3 = {(0,1,2), (1,2,0), (2,0,1)}\n"
            "is_normal = all(mul(mul(g, h), inv(g)) in A3 for g in elems for h in A3)\n"
            "print('Order |S3| =', len(elems), '| A3 normal in S3:', is_normal)\n"
        ),
    },
    {
        "key": "continued_fractions",
        "title": "连分数展开与最佳有理逼近 (纯 Python)",
        "category": "number_theory",
        "code": (
            "import math\n"
            "from fractions import Fraction\n\n"
            "def convergents(x, steps=9):\n"
            "    a, rem = [], x\n"
            "    for _ in range(steps):\n"
            "        n = math.floor(rem)\n"
            "        a.append(n)\n"
            "        frac = rem - n\n"
            "        if frac < 1e-12: break\n"
            "        rem = 1.0 / frac\n"
            "    out = []\n"
            "    for k in range(1, len(a) + 1):\n"
            "        val = Fraction(a[k - 1])\n"
            "        for c in reversed(a[:k - 1]):\n"
            "            val = c + Fraction(1, val)\n"
            "        out.append((k, a[k - 1], val, abs(float(val) - x)))\n"
            "    return out\n\n"
            "rows = [[str(k), str(ak), f'{f.numerator}/{f.denominator}', f'{err:.3e}']\n"
            "        for k, ak, f, err in convergents(math.pi, 8)]\n"
            "headers = ['阶 k', '部分商 a_k', '渐近分数 p_k/q_k', '|p_k/q_k - π|']\n"
            "display_table(headers, rows, title='圆周率 π 的连分数渐近分数')\n"
            "display_latex(r'\\pi = [3;\\, 7, 15, 1, 292, 1, 1, 1, \\dots]')\n"
        ),
    },
]

_RUNNER_HARNESS = r'''
import ast
import base64
import json
import os
import sys
import traceback
from pathlib import Path

_OUT_META = Path(os.environ["SHIROS_PY_META"])
_IMG_DIR = Path(os.environ["SHIROS_PY_IMGDIR"])
_SRC_PATH = Path(os.environ["SHIROS_PY_SRC"])
_RICH = []
_IMAGES = []
_CAPTURED = set()
_MAX_IMAGES = 6


def _to_latex(obj):
    if isinstance(obj, str):
        return obj
    try:
        sympy = sys.modules.get("sympy")
        if sympy and (isinstance(obj, (sympy.Basic, sympy.MatrixBase)) or hasattr(obj, "_latex")):
            return sympy.latex(obj)
    except Exception:
        pass
    if hasattr(obj, "_repr_latex_"):
        raw = obj._repr_latex_()
        if isinstance(raw, str):
            return raw.strip().strip("$")
    return str(obj)


def display_latex(expr, title=""):
    _RICH.append({"kind": "latex", "title": str(title or ""), "latex": _to_latex(expr)})


def show_latex(expr, title=""):
    display_latex(expr, title=title)


def display_table(headers, rows, title=""):
    safe_headers = [str(h) for h in list(headers)[:24]]
    safe_rows = [[str(c) for c in list(r)[:24]] for r in list(rows)[:200]]
    _RICH.append({
        "kind": "table",
        "title": str(title or ""),
        "headers": safe_headers,
        "rows": safe_rows,
    })


def _capture_figure(fig, title=""):
    if len(_IMAGES) >= _MAX_IMAGES:
        return
    idx = len(_IMAGES) + 1
    out_file = _IMG_DIR / f"fig_{idx}.png"
    fig.savefig(out_file, format="png", dpi=150, bbox_inches="tight")
    raw = out_file.read_bytes()
    if len(raw) <= 2 * 1024 * 1024:
        _IMAGES.append({
            "filename": f"figure_{idx}.png",
            "title": str(title or f"Figure {idx}"),
            "mime": "image/png",
            "data_b64": base64.b64encode(raw).decode("ascii"),
        })
        _CAPTURED.add(fig)


def save_figure(fig=None, title=""):
    import matplotlib.pyplot as plt
    target = fig if fig is not None else plt.gcf()
    _capture_figure(target, title=title)


def _flush_matplotlib():
    plt = sys.modules.get("matplotlib.pyplot")
    if plt is None:
        return
    try:
        for num in list(plt.get_fignums()):
            if len(_IMAGES) >= _MAX_IMAGES:
                break
            fig = plt.figure(num)
            if fig not in _CAPTURED:
                _capture_figure(fig)
        plt.close("all")
    except Exception:
        pass


source = _SRC_PATH.read_text(encoding="utf-8")
sys.argv = ["script.py"]
user_globals = {
    "__name__": "__main__",
    "__file__": "script.py",
    "display_latex": display_latex,
    "show_latex": show_latex,
    "display_table": display_table,
    "save_figure": save_figure,
}

error_info = None
try:
    tree = ast.parse(source, filename="script.py", mode="exec")
    last_expr = None
    if tree.body and isinstance(tree.body[-1], ast.Expr):
        last_expr = ast.Expression(body=tree.body.pop().value)
        ast.fix_missing_locations(last_expr)
    exec(compile(tree, "script.py", "exec"), user_globals)
    if last_expr is not None:
        val = eval(compile(last_expr, "script.py", "eval"), user_globals)
        if val is not None:
            is_sympy = False
            try:
                sympy = sys.modules.get("sympy")
                is_sympy = sympy is not None and isinstance(val, (sympy.Basic, sympy.MatrixBase))
            except Exception:
                pass
            if is_sympy:
                display_latex(val)
            else:
                print(repr(val))
except SyntaxError as exc:
    error_info = {
        "type": type(exc).__name__,
        "message": str(exc.msg or exc),
        "line": int(exc.lineno or 1),
        "column": int(exc.offset or 0),
    }
    traceback.print_exc()
except SystemExit as exc:
    if exc.code not in (None, 0):
        raise
except BaseException as exc:
    tb = traceback.extract_tb(exc.__traceback__)
    user_line = user_column = 0
    for frame in reversed(tb):
        if frame.filename == "script.py":
            user_line = int(frame.lineno or 1)
            # PEP 657 offsets are UTF-8 bytes, unlike SyntaxError offsets.
            if getattr(frame, "colno", None) is not None:
                line = source.split("\n")[user_line-1]
                user_column = len(line.encode("utf-8")[:frame.colno].decode("utf-8", "ignore")) + 1
            break
    error_info = {
        "type": type(exc).__name__,
        "message": str(exc),
        "line": user_line,
        "column": user_column,
    }
    traceback.print_exc()
finally:
    _flush_matplotlib()
    payload = {"rich_outputs": _RICH, "images": _IMAGES, "error": error_info}
    _OUT_META.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
if error_info is not None:
    sys.exit(1)
'''


class PythonStatusRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    refresh: bool = False


class PythonRunRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    code: str = Field(min_length=1, max_length=MAX_CODE_BYTES)
    env: str = Field(default="", max_length=64)
    title: str = Field(default="", max_length=250)
    timeout_seconds: int = Field(default=DEFAULT_TIMEOUT_SECONDS, ge=1, le=MAX_TIMEOUT_SECONDS)
    save_record: bool = True
    run_id: UUID | None = None
    stdin: str = Field(default="", max_length=64_000)


class PythonStopRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    run_id: UUID


class PythonRunsQuery(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    id: str | None = Field(default=None, max_length=64)
    limit: int = Field(default=25, ge=1, le=50)


def _python_env(exe: Path, extra: dict[str, str] | None = None) -> dict[str, str]:
    env: dict[str, str] = {}
    for key in ("SYSTEMROOT", "WINDIR", "COMSPEC", "TEMP", "TMP", "HOME", "USERPROFILE", "PATHEXT"):
        val = os.environ.get(key)
        if val:
            env[key] = val
    path_parts = [str(exe.parent)]
    if os.name == "nt":
        sysroot = os.environ.get("SYSTEMROOT", r"C:\Windows")
        path_parts.append(str(Path(sysroot) / "System32"))
    else:
        path_parts.append("/usr/bin:/bin")
    env["PATH"] = os.pathsep.join(dict.fromkeys(path_parts))
    env["PYTHONIOENCODING"] = "utf-8"
    env["PYTHONUTF8"] = "1"
    env["MPLBACKEND"] = "Agg"
    if extra:
        env.update(extra)
    return env


def _probe_python(exe: Path) -> dict[str, Any]:
    probe_code = (
        "import importlib.util, json, sys\n"
        f"pkgs = [p for p in {_SCIENTIFIC_PACKAGES!r} if importlib.util.find_spec(p) is not None]\n"
        "ver = '.'.join(map(str, sys.version_info[:3]))\n"
        "print(json.dumps({'version': ver, 'packages': pkgs}))\n"
    )
    try:
        completed = subprocess.run(
            [str(exe), "-c", probe_code],
            env=_python_env(exe),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=6,
            creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
        )
        if completed.returncode == 0 and completed.stdout.strip():
            data = json.loads(completed.stdout.strip().splitlines()[-1])
            return {
                "available": True,
                "version": str(data.get("version") or ""),
                "packages": [str(p) for p in data.get("packages") or []],
                "message": "",
            }
        return {
            "available": False,
            "version": "",
            "packages": [],
            "message": (completed.stderr or completed.stdout).strip()[:400],
        }
    except (OSError, subprocess.SubprocessError, ValueError, json.JSONDecodeError) as exc:
        return {"available": False, "version": "", "packages": [], "message": str(exc)[:400]}


def _venv_python(venv_dir: Path) -> Path:
    return venv_dir / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def discover_python(*, refresh: bool = False) -> dict[str, Any]:
    """Locate available local Academic / ShirOS / system Python environments."""
    global _DISCOVERY_CACHE
    cache_key = (str(LOCAL_PYTHON_ENVS), sys.executable)
    now = time.monotonic()
    if not refresh:
        with _DISCOVERY_LOCK:
            if (
                _DISCOVERY_CACHE is not None
                and _DISCOVERY_CACHE[1] == cache_key
                and (now - _DISCOVERY_CACHE[0]) < _DISCOVERY_TTL_SECONDS
            ):
                return json.loads(json.dumps(_DISCOVERY_CACHE[2]))

    candidates: list[tuple[str, str, str, Path]] = []
    seen_resolved: set[str] = set()
    seen_ids: set[str] = set()

    def add_candidate(env_id: str, label: str, description: str, exe: Path) -> None:
        if env_id in seen_ids or not exe.is_file():
            return
        try:
            key = str(exe.resolve()).lower()
        except OSError:
            key = str(exe).lower()
        if key in seen_resolved:
            return
        seen_ids.add(env_id)
        seen_resolved.add(key)
        candidates.append((env_id, label, description, exe))

    if LOCAL_PYTHON_ENVS.is_dir():
        for entry in sorted(LOCAL_PYTHON_ENVS.iterdir()):
            if entry.is_dir() and _ENV_NAME_RE.fullmatch(entry.name):
                exe = _venv_python(entry)
                lbl = "学术科学计算环境" if entry.name == "academic" else entry.name
                desc = (
                    "内置独立科研虚拟环境（NumPy / SymPy / mpmath / SciPy / Matplotlib / NetworkX）"
                    if entry.name == "academic"
                    else f"本地自定义 Python 环境 (.local/python-envs/{entry.name})"
                )
                add_candidate(entry.name, lbl, desc, exe)

    add_candidate(
        "shiros-venv",
        "ShirOS 工作区环境",
        "ShirOS 本地运行虚拟环境 (.venv)",
        _venv_python(ROOT / ".venv"),
    )

    add_candidate(
        "runtime",
        "当前 Python 解释器",
        "当前服务运行解释器",
        Path(sys.executable),
    )

    for cmd in ("python", "python3"):
        found = shutil.which(cmd)
        if found:
            add_candidate("system", "系统 Python", "系统 PATH 中的 Python 解释器", Path(found))

    environments: list[dict[str, Any]] = []
    exe_map: dict[str, str] = {}
    for env_id, label, description, exe in candidates:
        probe = _probe_python(exe)
        item = {
            "id": env_id,
            "label": label,
            "description": description,
            "available": probe["available"],
            "version": probe["version"],
            "packages": probe["packages"],
            "message": probe["message"],
        }
        environments.append(item)
        if probe["available"]:
            exe_map[env_id] = str(exe)

    default_env = next(
        (e["id"] for e in environments if e["available"] and e["id"] == "academic"),
        next((e["id"] for e in environments if e["available"]), ""),
    )

    result = {
        "available": bool(default_env),
        "default_env": default_env,
        "environments": environments,
        "_executables": exe_map,
    }
    with _DISCOVERY_LOCK:
        _DISCOVERY_CACHE = (time.monotonic(), cache_key, result)
    return json.loads(json.dumps(result))


def _execute_script(
    exe: Path,
    harness: Path,
    work: Path,
    env: dict[str, str],
    stdin: str,
    timeout: int,
    cancelled: threading.Event,
) -> dict[str, Any]:
    """Drain both pipes even after the display budget is exhausted."""
    result: dict[str, Any] = {"stdout": "", "stderr": "", "truncated": []}

    def drain(pipe, name: str) -> None:
        remaining = MAX_OUTPUT_CHARS
        with pipe:
            while chunk := pipe.read(8192):
                if len(chunk) > remaining and name not in result["truncated"]:
                    result["truncated"].append(name)
                if remaining:
                    result[name] += chunk[:remaining]
                    remaining = max(0, remaining - len(chunk))

    # Feeding from a file avoids blocking on a full stdin pipe for a script
    # that never reads it. The input is discarded with the temporary job.
    input_path = harness.parent / "stdin.txt"
    input_path.write_bytes(stdin.encode("utf-8"))
    with input_path.open("rb") as source:
        if cancelled.is_set():
            return {**result, "status": "stopped", "exit_code": None}
        proc = subprocess.Popen(
            [str(exe), "-u", str(harness)],
            cwd=work,
            env=env,
            stdin=source,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
        )
        readers = [
            threading.Thread(target=drain, args=(getattr(proc, key), key), daemon=True)
            for key in ("stdout", "stderr")
        ]
        for reader in readers:
            reader.start()
        deadline = time.monotonic() + timeout
        try:
            while proc.poll() is None:
                left = deadline - time.monotonic()
                if left <= 0 or cancelled.is_set():
                    result["status"] = "stopped" if cancelled.is_set() else "timeout"
                    proc.kill()
                    break
                try:
                    proc.wait(timeout=min(0.1, left))
                except subprocess.TimeoutExpired:
                    continue
        finally:
            if proc.poll() is None:
                proc.kill()
            proc.wait()
            for reader in readers:
                reader.join(timeout=1)

    if "status" not in result:
        result["status"] = "ok" if proc.returncode == 0 else "error"
    result["exit_code"] = proc.returncode if result["status"] in ("error", "ok") else None
    return result


def run_python_code(
    code: str,
    *,
    env_name: str = "",
    timeout_seconds: int = DEFAULT_TIMEOUT_SECONDS,
    stdin: str = "",
    cancelled: threading.Event | None = None,
) -> dict[str, Any]:
    """Execute Python code in an isolated scratch directory with rich output capture."""
    if not code or not code.strip():
        raise ValueError("python.empty_code")
    if len(code.encode("utf-8", errors="replace")) > MAX_CODE_BYTES:
        raise ValueError("python.code_too_large")
    if "\x00" in code:
        raise ValueError("python.invalid_code")

    timeout_seconds = max(1, min(timeout_seconds, MAX_TIMEOUT_SECONDS))
    code_sha = hashlib.sha256(code.encode("utf-8", errors="replace")).hexdigest()
    discovered = discover_python()
    chosen_env = env_name.strip() or discovered["default_env"]
    if chosen_env and not _ENV_NAME_RE.fullmatch(chosen_env):
        raise ValueError("python.invalid_env")
    exe_str = discovered["_executables"].get(chosen_env)
    env_meta = next((e for e in discovered["environments"] if e["id"] == chosen_env), None)

    if not exe_str or env_meta is None:
        return {
            "status": "unavailable",
            "env": chosen_env or "none",
            "python_version": "",
            "code_sha256": code_sha,
            "exit_code": None,
            "duration_ms": 0,
            "stdout": "",
            "stderr": f"Python environment is not available: {chosen_env or 'default'}",
            "rich_outputs": [],
            "images": [],
            "error": {
                "type": "EnvironmentError",
                "message": "Python environment unavailable",
                "line": 1,
                "column": 0,
            },
        }

    exe = Path(exe_str)
    LOCAL_PYTHON_RUNS.mkdir(parents=True, exist_ok=True)
    started = time.perf_counter()
    cancelled = cancelled or threading.Event()
    while not _RUN_SEMAPHORE.acquire(timeout=0.1):
        if cancelled.is_set():
            return {
                "status": "stopped",
                "env": chosen_env,
                "python_version": env_meta["version"],
                "code_sha256": code_sha,
                "exit_code": None,
                "duration_ms": int((time.perf_counter() - started) * 1000),
                "stdout": "", "stderr": "", "rich_outputs": [], "images": [], "error": None,
            }
    with ExitStack() as cleanup:
        cleanup.callback(_RUN_SEMAPHORE.release)
        tmp = cleanup.enter_context(
            tempfile.TemporaryDirectory(dir=LOCAL_PYTHON_RUNS, prefix="run-")
        )
        tmp_path = Path(tmp)
        work_dir = tmp_path / "work"
        img_dir = tmp_path / "imgs"
        mpl_dir = tmp_path / "mpl"
        work_dir.mkdir()
        img_dir.mkdir()
        mpl_dir.mkdir()

        # Configure plotting without importing a scientific stack on every run.
        (mpl_dir / "matplotlibrc").write_text(
            "axes.unicode_minus: False\n"
            "font.sans-serif: Microsoft YaHei, SimHei, Noto Sans CJK SC, DejaVu Sans\n",
            encoding="utf-8",
        )
        src_file = work_dir / "script.py"
        harness_file = tmp_path / "_harness.py"
        meta_file = tmp_path / "meta.json"
        src_file.write_text(code.replace("\r\n", "\n"), encoding="utf-8")
        harness_file.write_text(_RUNNER_HARNESS, encoding="utf-8")

        proc_env = _python_env(
            exe,
            {
                "SHIROS_PY_META": str(meta_file),
                "SHIROS_PY_IMGDIR": str(img_dir),
                "SHIROS_PY_SRC": str(src_file),
                "MPLCONFIGDIR": str(mpl_dir),
            },
        )
        completed = _execute_script(
            exe, harness_file, work_dir, proc_env, stdin, timeout_seconds, cancelled
        )

        elapsed = int((time.perf_counter() - started) * 1000)
        rich_outputs: list[dict[str, Any]] = []
        images: list[dict[str, Any]] = []
        error_info: dict[str, Any] | None = None
        if completed["status"] == "timeout":
            error_info = {
                "type": "TimeoutError",
                "message": f"Execution timed out after {timeout_seconds}s.",
                "line": 0,
                "column": 0,
            }
        elif meta_file.is_file():
            try:
                parsed = json.loads(meta_file.read_text(encoding="utf-8"))
                rich_outputs = list(parsed.get("rich_outputs") or [])
                images = list(parsed.get("images") or [])[:MAX_IMAGES]
                error_info = parsed.get("error")
            except (OSError, ValueError, json.JSONDecodeError):
                pass

    if completed["status"] == "ok" and error_info:
        completed["status"] = "error"
    return {
        **completed,
        "env": chosen_env,
        "python_version": env_meta["version"],
        "code_sha256": code_sha,
        "duration_ms": elapsed,
        "rich_outputs": rich_outputs,
        "images": images,
        "error": error_info,
    }


class PythonLabService:
    def __init__(self, engine: Engine, actor: UUID, scope: UUID) -> None:
        self.engine = engine
        self.actor = actor
        self.scope = scope

    def _history_path(self) -> Path:
        return LOCAL_PYTHON_RUNS / f"history-{self.scope}-{self.actor}.json"

    @staticmethod
    def _read_history(path: Path) -> list[dict[str, Any]]:
        if path.is_symlink() or not path.is_file():
            return []
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            if not isinstance(data, list):
                return []
            return [item for item in data if isinstance(item, dict)]
        except (OSError, ValueError):
            return []

    def _can_read_legacy(self, c: Connection) -> bool:
        """The old file has only eight scope digits and no author metadata."""
        try:
            principal = os_principal()
        except (OSError, subprocess.SubprocessError):
            return False
        # Require the authenticated bootstrap owner, not a delegated owner.
        # Check immutable audit records as well as grants: removing a grant
        # must not make two legacy scopes appear unambiguous.
        return bool(
            c.scalar(
                text("""
                    SELECT 1 FROM local_identities i
                    JOIN local_grants g ON g.actor_id=i.id
                    WHERE i.id=:actor AND i.principal=:principal
                      AND g.scope_id=:scope AND g.role='owner'
                      AND EXISTS (
                          SELECT 1 FROM review_audit
                          WHERE scope_id=:scope AND actor_id=:actor
                            AND subject_id=:actor AND action='bootstrap'
                      )
                      AND NOT EXISTS (
                          SELECT 1 FROM local_grants
                          WHERE scope_id<>:scope AND CAST(scope_id AS text) LIKE :prefix
                      )
                      AND NOT EXISTS (
                          SELECT 1 FROM review_audit
                          WHERE CAST(scope_id AS text) LIKE :prefix
                            AND (scope_id<>:scope OR (action='bootstrap' AND actor_id<>:actor))
                      )
                      AND NOT EXISTS (
                          SELECT 1 FROM local_grants other
                          JOIN local_identities account ON account.id=other.actor_id
                          WHERE other.scope_id=:scope AND other.actor_id<>:actor
                            AND (account.principal LIKE 'windows:%'
                                 OR account.principal LIKE 'unix:%')
                            AND (other.role='owner' OR EXISTS (
                                SELECT 1 FROM client_capability_grants
                                WHERE scope_id=:scope AND actor_id=other.actor_id
                                  AND capability='lean_verify'
                            ))
                      )
                """),
                {
                    "actor": self.actor,
                    "scope": self.scope,
                    "principal": principal,
                    "prefix": str(self.scope)[:8] + "%",
                },
            )
        )

    def _load_history(self, c: Connection) -> list[dict[str, Any]]:
        items = self._read_history(self._history_path())
        legacy = LOCAL_PYTHON_RUNS / f"history-{str(self.scope)[:8]}.json"
        if len(items) < MAX_HISTORY_ITEMS and legacy.is_file() and self._can_read_legacy(c):
            # Read-only overlay. Never persist untagged rows into private
            # history, even when saving a new result for the bootstrap owner.
            items.extend(self._read_history(legacy)[: MAX_HISTORY_ITEMS - len(items)])
        return items

    def _save_history_entry(self, entry: dict[str, Any]) -> None:
        with _HISTORY_LOCK:
            LOCAL_PYTHON_RUNS.mkdir(parents=True, exist_ok=True)
            items = self._read_history(self._history_path())
            items.insert(0, entry)
            trimmed = items[:MAX_HISTORY_ITEMS]
            for idx, item in enumerate(trimmed):
                if idx >= 8 and item.get("images"):
                    item["images"] = []
            destination = self._history_path()
            temporary = destination.with_suffix(f".{uuid4()}.tmp")
            try:
                temporary.write_text(json.dumps(trimmed, ensure_ascii=False), encoding="utf-8")
                temporary.replace(destination)
            finally:
                temporary.unlink(missing_ok=True)

    def status(self, *, refresh: bool = False) -> dict[str, Any]:
        with self.engine.connect() as c:
            perms = DatabasePermissions(c)
            perms.require(self.actor, self.scope, "read")
            can_run = perms.has(self.actor, self.scope, "lean_verify")
            history = self._load_history(c)
        info = discover_python(refresh=refresh)
        return {
            "available": info["available"],
            "default_env": info["default_env"],
            "environments": info["environments"],
            "can_run": can_run,
            "stats": {
                "total": len(history),
                "ok": sum(1 for item in history if item.get("status") == "ok"),
                "error": sum(1 for item in history if item.get("status") == "error"),
            },
            "templates": PYTHON_TEMPLATES,
        }

    def _require_run(self) -> None:
        with self.engine.connect() as c:
            perms = DatabasePermissions(c)
            perms.require(self.actor, self.scope, "read")
            perms.require(self.actor, self.scope, "lean_verify")

    def stop(self, req: PythonStopRequest) -> dict[str, bool]:
        self._require_run()
        with _ACTIVE_LOCK:
            cancelled = _ACTIVE.get((self.actor, self.scope, req.run_id))
            if cancelled is not None:
                cancelled.set()
        return {"stopped": cancelled is not None}

    def run(self, req: PythonRunRequest) -> dict[str, Any]:
        self._require_run()
        key = self.actor, self.scope, req.run_id or uuid4()
        cancelled = threading.Event()
        with _ACTIVE_LOCK:
            if key in _ACTIVE:
                raise ValueError("python.already_running")
            _ACTIVE[key] = cancelled
        try:
            result = run_python_code(
                req.code,
                env_name=req.env,
                timeout_seconds=req.timeout_seconds,
                stdin=req.stdin,
                cancelled=cancelled,
            )
        finally:
            with _ACTIVE_LOCK:
                _ACTIVE.pop(key, None)
        run_id = str(uuid4())
        created_at = datetime.now(UTC).isoformat()
        record = {
            "id": run_id,
            "title": req.title.strip() or "experiment.py",
            "code": req.code,
            "created_at": created_at,
            "saved": req.save_record,
            "used_stdin": bool(req.stdin),
            **result,
        }
        if req.save_record:
            self._save_history_entry(record)
        return record

    def list_runs(self, query: PythonRunsQuery) -> dict[str, Any]:
        with self.engine.connect() as c:
            DatabasePermissions(c).require(self.actor, self.scope, "read")
            items = self._load_history(c)
        if query.id:
            found = next((item for item in items if item.get("id") == query.id), None)
            if found is None:
                raise ValueError("python.run_not_found")
            return found
        summary = [
            {
                "id": item.get("id"),
                "title": item.get("title"),
                "env": item.get("env"),
                "python_version": item.get("python_version"),
                "status": item.get("status"),
                "duration_ms": item.get("duration_ms"),
                "image_count": len(item.get("images") or []),
                "rich_count": len(item.get("rich_outputs") or []),
                "created_at": item.get("created_at"),
            }
            for item in items[: query.limit]
        ]
        return {"items": summary, "total": len(items)}
