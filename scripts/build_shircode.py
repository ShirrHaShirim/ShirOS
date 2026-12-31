"""Build ShirCode for Windows x64 without installing a system Bun or OpenCode."""

import argparse
import base64
import hashlib
import io
import json
import platform
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
ENGINE = ROOT / "engine" / "shircode"
CACHE = ROOT / ".local" / "sc-toolchain"
BUN_VERSION = "1.3.11"
BUN_URL = f"https://registry.npmjs.org/@oven/bun-windows-x64/-/bun-windows-x64-{BUN_VERSION}.tgz"
BUN_SRI = "E51tyWDP1l0CbjZYhiUxhDGPaY8Hf5YBREx0PHBff1LM1/q3qsJ6ZvRUa8YbbOO0Ax9QP6GHjD9vf3n6bXZ7QA=="
BUN_EXE = "a8e83a6ff04ddc8e66b9262e6d49052cfae3a8a29276627c3d530af4af238c45"
NOTICE = "THIRD_PARTY_NOTICES.txt"
DIVIDER = "\n\n--- Bundled source licenses ---\n"


class BuildError(Exception):
    pass


def read(path: Path) -> dict[str, Any]:
    data = json.loads(path.read_bytes())
    if not isinstance(data, dict):
        raise BuildError(f"无效文件 {path.name}")
    return data


def digest(path: Path) -> str:
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def command(*args: str | Path, timeout: int = 30) -> bytes:
    proc = subprocess.run(
        args,
        cwd=ENGINE,
        timeout=timeout,
        capture_output=True,
        check=False,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    if proc.returncode:
        details = proc.stderr.decode("utf-8", errors="replace").strip().splitlines()
        # Avoid printing registry URLs or npm configuration to the console.
        if Path(args[0]).stem.lower() == "npm":
            raise BuildError("npm ci 失败，请检查网络、Node.js 版本和 package-lock.json。")
        reason = next(
            (line for line in details if "error:" in line.lower()),
            details[0] if details else f"退出码 {proc.returncode}",
        )[:300]
        raise BuildError(f"{Path(args[0]).name} 执行失败，{reason}")
    return proc.stdout


def sources(upstream: Path | None = None) -> dict[str, Any]:
    spec = read(ENGINE / "UPSTREAM.json")
    if upstream:
        sha = command("git", "-C", upstream, "rev-parse", spec["tag"] + "^{commit}")
        if sha.decode().strip() != spec["commit"]:
            raise BuildError("上游标签与锁定提交不符。")
    for rel, data in spec["files"].items():
        if upstream:
            original = command("git", "-C", upstream, "show", spec["commit"] + ":" + data["path"])
            if hashlib.sha256(original).hexdigest() != data["sha256"]:
                raise BuildError(f"上游文件不匹配 {rel}")
        local = (ENGINE / rel).read_bytes().replace(b"\r\n", b"\n")
        if not data.get("adaptation") and hashlib.sha256(local).hexdigest() != data["sha256"]:
            raise BuildError(f"上游原文件已改变 {rel}，请先核对来源。")
    package = read(ENGINE / "package.json")
    lock = read(ENGINE / "package-lock.json")
    if (
        package["dependencies"] != lock["packages"][""]["dependencies"]
        or package["version"] != lock["version"]
        or package["name"] != lock["name"]
    ):
        raise BuildError("依赖与锁文件不一致。")
    return {
        "name": "ShirCode",
        "version": package["version"],
        "protocol": spec["protocol"],
        "upstream": spec["commit"],
    }


def install_bun(target: Path) -> None:
    with urllib.request.urlopen(BUN_URL, timeout=120) as response:
        data = response.read(80_000_000)
    if hashlib.sha512(data).digest() != base64.b64decode(BUN_SRI):
        raise BuildError("Bun 包 SHA-512 校验失败。")
    target.parent.mkdir(parents=True, exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as archive:
        info = archive.getmember("package/bin/bun.exe")
        exe = archive.extractfile(info)
        if not info.isfile() or exe is None:
            raise BuildError("Bun 包缺少 bun.exe。")
        with tempfile.TemporaryDirectory(dir=target.parent) as tmp:
            local = Path(tmp) / "bun.exe"
            with local.open("wb") as handle:
                shutil.copyfileobj(exe, handle)
            if digest(local) != BUN_EXE:
                raise BuildError("Bun 编译器校验失败。")
            local.replace(target)


def notices(meta: Path) -> str:
    # Only runtime imports in the compiled graph need notices. This also checks
    # the graph for new third-party imports whenever the entry point changes.
    packages: set[str] = set()
    spec = read(ENGINE / "UPSTREAM.json")
    inputs = {item.replace("\\", "/") for item in read(meta)["inputs"]}
    for source in spec["files"]:
        if source.endswith(".ts") and source not in inputs:
            raise BuildError(f"编译未包含指定的上游模块 {source}。")
    for filename in inputs:
        parts = filename.replace("\\", "/").split("/")
        if "node_modules" in parts:
            i = len(parts) - parts[::-1].index("node_modules")
            packages.add("/".join(parts[: i + (2 if parts[i].startswith("@") else 1)]))
    prefix, sep, _ = (ENGINE / NOTICE).read_text(encoding="utf-8").partition(DIVIDER)
    if not sep or hashlib.sha256(prefix.encode()).hexdigest() != spec["notice_sha256"]:
        raise BuildError("请核对 Bun 和 remeda 的许可正文。")
    result = [
        f"OpenCode {spec['tag']} · {spec['repository']}\n"
        f"{spec['commit']}\n\n{(ENGINE / 'LICENSE').read_text(encoding='utf-8').strip()}"
    ]
    lock = read(ENGINE / "package-lock.json")["packages"]
    for key in sorted(packages):
        if key not in lock:
            raise BuildError(f"发现未锁定的构建依赖 {key}")
        folder = ENGINE / key
        dep = read(folder / "package.json")
        name, version = dep["name"], dep["version"]
        if version != lock[key]["version"] or not key.endswith("/" + name):
            raise BuildError(f"本地依赖与锁版本不符 {name}，请重新执行 npm ci。")
        if name == "remeda" and version == "2.26.0":
            continue
        license_path = next(
            (
                folder / file
                for file in ("LICENSE", "LICENSE.md", "LICENSE.txt")
                if (folder / file).is_file()
            ),
            None,
        )
        if license_path is None:
            raise BuildError(f"需要补充 {name} 的第三方许可证。")
        text = license_path.read_text(encoding="utf-8").strip()
        result.append(f"{name} {version} · {dep['license']}\n\n{text}")
    return prefix + DIVIDER + "\n" + "\n\n".join(result) + "\n"


def verify(exe: Path, expected: dict[str, Any]) -> None:
    actual = json.loads(command(exe, "--version", timeout=15))
    if actual != expected:
        raise BuildError("ShirCode 身份、协议、版本或源码提交不一致。")


def build(args: argparse.Namespace) -> None:
    expected = sources(args.upstream)
    dist = ENGINE / "dist"
    if args.check:
        exe = dist / "ShirCode.exe"
        if digest(exe) != (dist / "ShirCode.sha256").read_text(encoding="ascii").strip():
            raise BuildError("ShirCode.exe SHA-256 校验失败。")
        verify(exe, expected)
        print(json.dumps(expected))
        return
    if sys.platform != "win32" or platform.machine().lower() not in {"amd64", "x86_64"}:
        raise BuildError("当前构建目标为 Windows x64。")
    bun = args.bun or CACHE / "bun.exe"
    if not bun.is_file() and args.fetch_bun:
        install_bun(bun)
    if not bun.is_file():
        raise BuildError("缺少编译器，指定 --bun 路径或使用 --fetch-bun。")
    if not args.bun and digest(bun) != BUN_EXE:
        raise BuildError("本地缓存的 Bun 与固定版本不符。")
    if command(bun, "--version").decode().strip() != BUN_VERSION:
        raise BuildError(f"请使用 Bun {BUN_VERSION}。")
    if not args.skip_install:
        npm = shutil.which("npm.cmd")
        if npm is None:
            raise BuildError("未检测到 npm，请先安装带有 npm 的 Node.js。")
        command(
            npm,
            "ci",
            "--ignore-scripts",
            "--no-audit",
            "--no-fund",
            "--cache",
            CACHE / "npm-cache",
            timeout=480,
        )
    for package in read(ENGINE / "package.json")["dependencies"]:
        if not (ENGINE / "node_modules" / package / "package.json").is_file():
            raise BuildError(f"本地依赖缺失 {package}，请去掉 --skip-install。")
    dist.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dist) as tmp:
        binary = Path(tmp) / "ShirCode.exe"
        meta = Path(tmp) / "graph.json"
        command(
            bun,
            "build",
            "src/shircode.ts",
            "--compile",
            "--minify",
            "--outfile",
            binary,
            f"--metafile={meta}",
            timeout=180,
        )
        verify(binary, expected)
        text = notices(meta)
        checksum = digest(binary)
        sidecar = Path(tmp) / "ShirCode.sha256"
        sidecar.write_bytes((checksum + "\n").encode("ascii"))
        license_file = Path(tmp) / NOTICE
        license_file.write_text(text, encoding="utf-8", newline="\n")
        binary.replace(dist / binary.name)
        sidecar.replace(dist / sidecar.name)
        license_file.replace(dist / NOTICE)
        if (ENGINE / NOTICE).read_text(encoding="utf-8") != text:
            (ENGINE / NOTICE).write_text(text, encoding="utf-8", newline="\n")
    print(f"ShirCode {expected['version']}  {dist / 'ShirCode.exe'}\nSHA-256  {checksum}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bun", type=Path, help="Use a local Bun 1.3.11 executable.")
    parser.add_argument("--fetch-bun", action="store_true", help="Fetch pinned Bun into .local.")
    parser.add_argument("--skip-install", action="store_true", help="Reuse installed dependencies.")
    parser.add_argument(
        "--upstream", type=Path, help="Verify sources against an upstream checkout."
    )
    parser.add_argument("--check", action="store_true", help="Check executable without rebuilding.")
    args = parser.parse_args()
    if args.bun:
        args.bun = args.bun.resolve()
        if args.fetch_bun:
            parser.error("请在 --bun 与 --fetch-bun 中选用一个。")
    if args.upstream:
        args.upstream = args.upstream.resolve()
    try:
        build(args)
    except (
        BuildError,
        OSError,
        ValueError,
        KeyError,
        tarfile.TarError,
        subprocess.TimeoutExpired,
    ) as error:
        print(f"构建未通过，{error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
