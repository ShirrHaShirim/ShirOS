"""Local synthetic UI proof; never loads Settings, .env or a production database."""

import json
import sys
import threading
import time
from pathlib import Path

import uvicorn

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tests"))
from test_review_workflow import setup  # noqa: E402

from shiros.adapters.database.connection import make_engine  # noqa: E402
from shiros.apps.workbench import create_workbench  # noqa: E402
from shiros.content_review import set_mode  # noqa: E402
from shiros.domains.music import MusicRequest, MusicService  # noqa: E402


def main():
    engine = make_engine("postgresql+psycopg://review_test@127.0.0.1:56447/content_review_v2_test")
    workflow, scope = setup(engine, ROOT / "ui-fixture-inbox")
    with engine.connect() as c:
        actor = workflow.identity.current(c)
    music = MusicService(engine, actor, scope)
    work = music.run(
        "save", MusicRequest(object={"kind": "work", "title": "Synthetic piano work"})
    )["item"]
    candidate = music.run(
        "save",
        MusicRequest(
            id=work["id"],
            revision=work["revision"],
            object={
                "kind": "work",
                "title": "Synthetic piano work",
                "description": "My family circumstances changed. Synthetic review fixture.",
            },
        ),
    )
    workflow.stage(
        scope,
        workflow.preview_text(
            scope, "Synthetic memory.txt", "My home address is Synthetic Street. This is test data."
        ).id,
    )
    with engine.begin() as c:
        set_mode(c, actor, scope, "art", "off", 0)
        set_mode(c, actor, scope, "memory", "local_ai", 0)
    (ROOT / "ui-fixture.json").write_text(
        json.dumps(
            {
                "scope": str(scope),
                "candidate": candidate,
                "url": "http://127.0.0.1:58046/#token=synthetic-review-ui",
            }
        ),
        encoding="utf-8",
    )
    app = create_workbench(
        engine, workflow.identity, scope, port=58046, token="synthetic-review-ui"
    )

    @app.middleware("http")
    async def observe(request, call_next):
        if request.url.path == "/":
            print(
                "synthetic request boundary",
                {
                    "client": request.client.host,
                    "host": request.headers.get("host"),
                    "origin": request.headers.get("origin"),
                    "site": request.headers.get("sec-fetch-site"),
                },
                flush=True,
            )
        return await call_next(request)

    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=58046, log_level="warning"))

    def stop():
        while not (ROOT / "ui-stop").exists():
            time.sleep(0.5)
        server.should_exit = True

    threading.Thread(target=stop, daemon=True).start()
    print("Synthetic review UI: http://127.0.0.1:58046/#token=synthetic-review-ui", flush=True)
    server.run()


if __name__ == "__main__":
    main()
