"""Serve actual literature UI and API with synthetic data in a dedicated test DB."""

import os
import re
from pathlib import Path

import uvicorn
from fastapi.responses import HTMLResponse
from sqlalchemy import make_url

from shiros.adapters.database.connection import make_engine
from shiros.apps.workbench import create_workbench
from shiros.domains.art import ArtRequest, ArtService
from shiros.domains.art_agent import AgentRequest, ArtAgentService
from shiros.identity import LocalIdentity


def main():
    from uuid import uuid4

    from sqlalchemy import text

    url = make_url(os.environ["SHIROS_TEST_DATABASE_URL"])
    assert url.database and url.database.endswith("_test")
    engine = make_engine(url)
    actor, scope = uuid4(), uuid4()
    principal = "synthetic-literature-ui:" + str(actor)
    with engine.begin() as c:
        c.execute(
            text("INSERT INTO local_identities(id,principal) VALUES (:id,:p)"),
            {"id": actor, "p": principal},
        )
        c.execute(text("INSERT INTO local_grants VALUES (:a,:s,'owner')"), {"a": actor, "s": scope})
    service = ArtService(engine, actor, scope)
    people = [
        service.people("save", ArtRequest(title=f"Synthetic writer {n:02}"))["item"]
        for n in range(35)
    ]
    works = [
        service.run(
            "create",
            ArtRequest(
                title=f"合成文学作品 {n:02}",
                forms=["essay", "poetry"],
                languages=["zh", "en"],
                author_ids=[people[0]["id"], people[34]["id"]],
                work_information="这是独立的作品信息：结构、版本与出版资料。",
                background="这是独立的创作背景。",
            ),
        )["item"]
        for n in range(35)
    ]
    work = works[0]
    body = (
        "# 合成第一章\n\n😀这是被人工注释的文字，也可以加入 AI 注释。\n\n"
        "第二段是跨段注释的末尾。\n\n"
    )
    body += "\n\n".join(
        f"第 {n} 段。这是虚构的阅读验收正文，滚动后仍应准确定位注释。" * 4 for n in range(70)
    )
    body += "\n\n# 第二章\n\n另一章的正文。"
    work = service.run(
        "text-save",
        ArtRequest(
            id=work["id"], revision=work["revision"], kind="original", language="zh", body=body
        ),
    )["item"]
    fields = {
        "text_id": work["texts"][0]["id"],
        "section_id": "section-1",
        "text_offset": 2,
        "end_offset": 12,
        "quote": "这是被人工注释的文字",
        "content": "人工注释的内容。<script>只能显示为文字</script>",
    }
    work = service.run(
        "annotation-save", ArtRequest(id=work["id"], revision=work["revision"], **fields)
    )["item"]
    fields.update(
        text_offset=17,
        end_offset=22,
        quote=" AI 注释",
        content="AI 插入的注释：保留来源与模型名称。",
        model="Synthetic AI",
    )
    # Compute this test anchor from the same canonical text, not hand-counted prose.
    paragraph = work["texts"][0]["sections"][0]["paragraphs"][0]
    raw = paragraph.encode("utf-16-le")
    fields["quote"] = raw[fields["text_offset"] * 2 : fields["end_offset"] * 2].decode("utf-16-le")
    work = ArtAgentService(engine, actor, scope).run(
        "annotation-save",
        AgentRequest(domain="literature", id=work["id"], revision=work["revision"], fields=fields),
    )["item"]
    collection = service.run(
        "create",
        ArtRequest(title="合成作品集", kind="collection", member_ids=[w["id"] for w in works[:2]]),
    )["item"]
    root = Path(__file__).resolve().parents[1] / "src/shiros/apps/web"
    html = (root / "index.html").read_text(encoding="utf-8")
    keep = {
        "i18n.js",
        "i18n-en.js",
        "i18n-static.js",
        "art-home.js",
        "art-people.js",
        "art-images.js",
        "art-object-schema.js",
        "literature-import.js",
        "literature-reader.js",
        "literature-editor.js",
        "literature-features.js",
        "literature.js",
    }
    html = re.sub(
        r'<script\b[^>]*src="/assets/([^"/]+)"[^>]*></script>',
        lambda match: match[0] if match[1] in keep else "",
        html,
    )
    html = html.replace(
        "</head>",
        """<script>
      sessionStorage.setItem('shiros-token','synthetic-literature-ui');
      document.addEventListener('DOMContentLoaded',()=>{
        for(const view of document.querySelectorAll('.view'))view.classList.add('hidden');
        document.getElementById('art-view').classList.remove('hidden');
        document.getElementById('view-title').textContent='文学 · 合成验收';
        window.ShirosLiterature.open();
      });
      document.addEventListener('shiros-navigate',event=>{
        if(event.detail.target?.panel==='literature')window.ShirosLiterature.open(event.detail.target);
      });
    </script></head>""",
    )
    app = create_workbench(
        engine,
        LocalIdentity(engine, lambda: principal),
        scope,
        port=58047,
        token="synthetic-literature-ui",
    )

    @app.middleware("http")
    async def fixture_page(request, call_next):
        if request.url.path == "/":
            return HTMLResponse(html)
        return await call_next(request)

    @app.get("/fixture/info")
    def info():
        return {"work_id": str(work["id"]), "collection_id": str(collection["id"])}

    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=58047, log_level="warning"))

    @app.post("/fixture/stop")
    def stop():
        server.should_exit = True
        return {"stopped": True}

    print("Synthetic literature UI: http://127.0.0.1:58047/", flush=True)
    server.run()


if __name__ == "__main__":
    main()
