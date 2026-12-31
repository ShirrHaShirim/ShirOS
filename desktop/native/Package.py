"""Assemble the native install image from program sources and redistributable runtimes."""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import tomllib
from pathlib import Path

here = Path(__file__).resolve().parent
ignore = shutil.ignore_patterns("__pycache__", "*.pyc", ".pytest_cache", "*.pdb", "*.lib", "*.a")

def tree(source, destination, exclude=ignore):
    shutil.copytree(source, destination, dirs_exist_ok=True, ignore=exclude)

def prepare(project, payload):
    if payload.exists() and any(payload.iterdir()):
        raise ValueError("Runtime staging directory must be empty")
    python = project / ".venv/Scripts/python.exe"
    source = Path(subprocess.check_output([python, "-c", "import sys;print(sys.base_prefix)"], text=True).strip())
    runtime = payload / ".venv/Scripts"
    runtime.mkdir(parents=True)
    for file in [source / "python.exe", source / "LICENSE.txt", *source.glob("*.dll")]:
        shutil.copy2(file, runtime)
    tree(source / "DLLs", runtime / "DLLs")
    tree(source / "Lib", runtime / "Lib", shutil.ignore_patterns("__pycache__", "*.pyc", "site-packages", "test", "tests", "idlelib", "tkinter"))
    packages = runtime / "Lib/site-packages"
    with tempfile.TemporaryDirectory() as folder:
        requirements = Path(folder) / "requirements.txt"
        subprocess.run(["uv", "export", "--frozen", "--no-dev", "--no-emit-project", "--output-file", requirements], cwd=project, stdout=subprocess.DEVNULL, check=True)
        install = ["uv", "pip", "install", "--python", python, "--target", packages, "--link-mode", "copy", "--no-deps", "-r"]
        for req in [requirements, here / "requirements-native.txt"]:
            subprocess.run([*install, req], cwd=project, check=True)
    conda = project / ".local/postgres"
    pg = payload / ".local/postgres/Library"
    for folder in ["bin", "lib", "share"]:
        tree(conda / "Library" / folder, pg / folder)
    for dll in conda.glob("*.dll"):
        shutil.copy2(dll, pg / "bin")
    licenses = payload / "ThirdPartyLicenses"
    for manifest in (conda / "conda-meta").glob("*.json"):
        record = json.loads(manifest.read_text(encoding="utf-8"))
        extracted = record.get("link", {}).get("source")
        if extracted and (Path(extracted) / "info/licenses").is_dir():
            tree(Path(extracted) / "info/licenses", licenses / manifest.stem)
    if not licenses.exists():
        previous = project / "dist/desktop/ShirOS/ThirdPartyLicenses"
        tree(previous, licenses)
    refresh(project, payload)
    check_env = dict(os.environ, PYTHONPATH=str(payload / "src"), PYTHONNOUSERSITE="1", PYTHONDONTWRITEBYTECODE="1")
    subprocess.run([runtime / "python.exe", "-c", "import shiros.cli, shiros.apps.workbench, resvg_py, PIL, psycopg"], cwd=payload, env=check_env, check=True)

def stage_shircode(project, payload):
    """Package only the verified Windows kernel and its required notices."""
    subprocess.run(
        [sys.executable, project / "scripts/build_shircode.py", "--check"],
        cwd=project, check=True,
    )
    source = project / "engine/shircode"
    dest = payload / "engine/shircode"
    (dest / "dist").mkdir(parents=True, exist_ok=True)
    for item in ("LICENSE", "dist/ShirCode.exe", "dist/ShirCode.sha256",
                 "dist/THIRD_PARTY_NOTICES.txt"):
        shutil.copy2(source / item, dest / item)


def refresh(project, payload):
    (payload / "scripts").mkdir(parents=True, exist_ok=True)
    (payload / "desktop").mkdir(exist_ok=True)
    tree(project / "src/shiros", payload / "src/shiros")
    tree(project / "migrations", payload / "migrations")
    shutil.copy2(project / "alembic.ini", payload)
    version = tomllib.loads((project / "pyproject.toml").read_text(encoding="utf-8"))["project"]["version"]
    (payload / "pyproject.toml").write_text(f'[project]\nversion = "{version}"\n', encoding="utf-8")
    for name in ["shiros-icon.png", "shiros-icon.ico"]:
        shutil.copy2(project / "desktop" / name, payload / "desktop")
    shutil.copy2(project / "scripts/local_db.py", payload / "scripts")
    shutil.copy2(here / "PackageFirstRun.py", payload / "scripts/initialize_native.py")
    shutil.copy2(here / "PackageServer.py", payload / "scripts/serve_native.py")
    for folder in ["gpt-sync", "plugin-packages"]:
        tree(project / "desktop" / folder, payload / "desktop" / folder)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--project", type=Path, required=True)
    parser.add_argument("--payload", type=Path, required=True)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--binary", type=Path)
    parser.add_argument("--prepared", action="store_true")
    parser.add_argument("--iscc", type=Path)
    args = parser.parse_args()
    project, payload = args.project.resolve(), args.payload.resolve()
    if not args.prepared:
        prepare(project, payload)
    if not args.output:
        return
    if not (payload / ".venv/Scripts/python.exe").is_file() or not (payload / ".local/postgres/Library/bin/pg_ctl.exe").is_file():
        raise ValueError("Incomplete native backend")
    refresh(project, payload)
    stage_shircode(project, payload)
    for name in ["ShirOS.Native.exe", "ShirOS.Native.exe.config", "FileLibraryImage.py", "requirements-native.txt"]:
        shutil.copy2(args.binary / name, payload)
    for sensitive in [".env", ".local/browser-session", ".local/pgdata", ".local/native-initialized", "workspace.path"]:
        if (payload / sensitive).exists():
            raise ValueError("Payload contains runtime data: " + sensitive)
    # A previously tested or modified staging tree cannot become installer input.
    if {p.name for p in (payload / ".local").iterdir()} != {"postgres"}:
        raise ValueError("Unexpected runtime data in installer input")
    version = tomllib.loads((project / "pyproject.toml").read_text(encoding="utf-8"))["project"]["version"]
    if not re.fullmatch(r"[\d.]+", version):
        raise ValueError("Invalid package version")
    iscc = args.iscc or project / ".local/tools/inno/ISCC.exe"
    subprocess.run([iscc, "/Qp", f"/DVersion={version}", f"/DProject={project}",
                    f"/DWorkspaceHint={project}", f"/DOutput={args.output.resolve()}",
                    f"/DPayload={payload}", here / "Package.iss"], check=True)

if __name__ == "__main__":
    main()
