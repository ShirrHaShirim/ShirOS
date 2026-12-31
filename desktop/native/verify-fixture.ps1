[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$AssemblyPath,
    [Parameter(Mandatory)][string]$Root,
    [string]$ReportPath
)
$ErrorActionPreference = 'Stop'
$python = Join-Path $Root '.venv\Scripts\python.exe'
if (!(Test-Path -LiteralPath $python)) { throw 'The project Python environment is required.' }
# Python owns the cluster, child process and disposal so interruptions cannot leave WPF pointed at real data.
$driver = @'
import json
import os
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from urllib.request import build_opener, ProxyHandler

repo, binary, verifier = map(lambda x: Path(x).resolve(), sys.argv[1:4])
report = Path(sys.argv[4]).resolve() if len(sys.argv)>4 and sys.argv[4] else None
sys.path[:0] = [str(repo / "src"), str(repo / "tests")]
import uvicorn
from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.engine import URL
from shiros.adapters.database.connection import make_engine
from shiros.apps.workbench import create_workbench
from test_review_workflow import setup

def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1",0))
        return sock.getsockname()[1]

def test():
    pg_bin = repo / ".local/postgres/Library/bin"
    powershell = shutil.which("powershell.exe")
    with tempfile.TemporaryDirectory(prefix="shiros-native-fixture-") as ephemeral:
        root = Path(ephemeral)
        data = root / "pgdata"
        password = secrets.token_hex(24)
        passfile = root / "pg.pass"
        passfile.write_text(password,encoding="ascii")
        pgport = free_port()
        env = {**os.environ,"PGPASSWORD":password,"PGPORT":str(pgport),"PGHOST":"127.0.0.1","PGUSER":"native_fixture","PATH":str(pg_bin)+os.pathsep+os.environ["PATH"]}
        def pg(program, *parameters):
            subprocess.run([str(pg_bin / (program+".exe")), *map(str,parameters)],env=env,cwd=root,stdout=subprocess.DEVNULL,check=True,timeout=120)
        pg("initdb","-D",data,"-U","native_fixture","-A","scram-sha-256","--pwfile",passfile,"--encoding=UTF8","--locale=C")
        passfile.unlink()
        pg("pg_ctl","-D",data,"-l",root / "postgres.log","-o",f"-h 127.0.0.1 -p {pgport}","-w","start")
        engine = None
        server = None
        worker = None
        original_directory = Path.cwd()
        try:
            database = "shiros_wpf_test"
            pg("createdb",database)
            engine = make_engine(URL.create("postgresql+psycopg",username="native_fixture",password=password,host="127.0.0.1",port=pgport,database=database))
            with engine.connect() as conn:
                config = Config(str(repo / "alembic.ini"))
                config.attributes["connection"] = conn
                command.upgrade(config,"head")
            os.chdir(root)
            workflow, scope = setup(engine, root/"inbox")
            from shiros.domains.art import ArtRequest, ArtService
            from shiros.domains.art_objects import ArtObjectService, ObjectRequest
            from shiros.domains.music import MusicRequest, MusicService
            with engine.connect() as conn:
                actor = workflow.identity.current(conn)
            p = workflow.preview_text(scope, "Native fixture.txt", "Synthetic archive entry from the desktop verification.")
            workflow.approve(scope, workflow.stage(scope, p.id).id)
            from shiros.content_review import set_mode
            with engine.begin() as conn:
                set_mode(conn, actor, scope, "art", "off", 0)
            art = ArtService(engine, actor, scope)
            art.people("save", ArtRequest(title="Native fixture author"))
            art.run("create", ArtRequest(title="Native fixture book", forms=["essay"], languages=["en"]))
            MusicService(engine, actor, scope).run("save", MusicRequest(object={"kind":"recording","title":"Native fixture recording"}))
            catalog = ArtObjectService(engine, actor, scope)
            configs = json.loads((repo/"src/shiros/apps/web/art-object-schema.json").read_text(encoding="utf-8"))["configs"]
            for domain in ("film","painting","photography","architecture","sculpture","stage"):
                form = "feature" if domain=="film" else next(iter(configs[domain]["forms"]))
                catalog.run_object("film" if domain=="film" else "visual","create",ObjectRequest(domain=domain,form=form,title="Native fixture "+domain))

            port = free_port()
            token = secrets.token_urlsafe(32)
            session = root/".local/browser-session"
            session.mkdir(parents=True)
            (session/"session.json").write_text(json.dumps({"token":token,"port":port}),encoding="utf-8")
            (root/"synthetic-native-fixture").touch()
            (root/"desktop").mkdir()
            for icon in ("shiros-icon.ico","shiros-icon.png"):
                shutil.copy(repo/"desktop"/icon,root/"desktop"/icon)
            shutil.copytree(repo/"src/shiros/apps/web",root/"src/shiros/apps/web")
            app = create_workbench(engine,workflow.identity,scope,port=port,token=token,warm=False)
            if sys.platform=="win32":
                import asyncio
                asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
            server = uvicorn.Server(uvicorn.Config(app,host="127.0.0.1",port=port,log_level="error"))
            worker = threading.Thread(target=server.run,daemon=True)
            worker.start()
            health = f"http://127.0.0.1:{port}/workbench-health"
            http = build_opener(ProxyHandler({}))
            for _ in range(100):
                try:
                    with http.open(health,timeout=0.5) as response:
                        if json.load(response)["service"] == "ShirOS Workbench": break
                except OSError:
                    time.sleep(0.08)
            else:
                raise RuntimeError("The synthetic workbench did not start.")
            args = [powershell,"-NoProfile","-ExecutionPolicy","Bypass","-STA","-File",str(verifier),"-Root",str(root),"-AssemblyPath",str(binary),"-FixtureAccounts"]
            if report: args.extend(["-ReportPath",str(report)])
            completed = subprocess.run(args,cwd=root,timeout=500)
            with engine.connect() as connection:
                rows = connection.execute(text("SELECT name, currency, opening_balance FROM finance_accounts WHERE scope_id=:scope"),{"scope":scope}).all()
            sql_ok = len(rows)==1 and rows[0][0]=="Native verification account" and rows[0][1]=="CNY" and rows[0][2]==0
            print(("pass" if sql_ok else "fail")+" fixture/account/independent-sql",flush=True)
            with engine.connect() as connection:
                works = list(connection.execute(text("SELECT domain,title FROM art_works WHERE scope_id=:s AND title LIKE :pattern"),{"s":scope,"pattern":"WPF verification %"}))
            expected = {(kind,"WPF verification "+kind) for kind in ("painting","photography","architecture","sculpture","stage","film","literature")}
            works_ok = len(works)==len(expected) and set(works)==expected
            print(("pass" if works_ok else "fail")+" fixture/created-art/independent-sql",flush=True)
            if report and report.exists():
                result = json.loads(report.read_text(encoding="utf-8"))
                result["checks"].append({"check":"fixture/account/independent-sql","status":"pass" if sql_ok else "fail"})
                result["checks"].append({"check":"fixture/created-art/independent-sql","status":"pass" if works_ok else "fail"})
                report.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding="utf-8")
            if completed.returncode or not sql_ok or not works_ok:
                raise RuntimeError("Synthetic native acceptance failed.")
        finally:
            if server: server.should_exit=True
            if worker: worker.join(10)
            if engine: engine.dispose()
            os.chdir(original_directory)
            pg("pg_ctl","-D",data,"-m","fast","-w","stop")

test()
'@
$source = Join-Path ([IO.Path]::GetTempPath()) ('shiros-verify-'+[Guid]::NewGuid().ToString('N')+'.py')
try {
    [IO.File]::WriteAllText($source,$driver,[Text.UTF8Encoding]::new($false))
    & $python $source $Root $AssemblyPath (Join-Path $PSScriptRoot 'verify-native.ps1') $ReportPath
    if ($LASTEXITCODE) { throw "Fixture verification exited with $LASTEXITCODE." }
} finally { Remove-Item -LiteralPath $source -ErrorAction SilentlyContinue }
