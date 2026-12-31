"""Tests for Knowledge Base, Chatbot incremental file editing, and built-in Lean 4 verification."""

from pathlib import Path
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from test_candidate_submission import actor
from test_review_workflow import setup

from shiros.apps.workbench import create_workbench
from shiros.client_connections import connections, set_client_capability
from shiros.file_writes import (
    FileEditOperation,
    apply_text_operations,
    file_versions,
)
from shiros.knowledge_base import (
    KBRequest,
    KnowledgeBaseService,
    promote_entry_to_memory,
    require_card_proof,
)
from shiros.lean_verifier import (
    LeanRunsQuery,
    LeanService,
    LeanVerifyRequest,
    check_lean_safety,
    discover_lean,
    extract_theorems,
    run_lean_verification,
    strip_lean_comments,
)
from shiros.memory_gateway import MemoryGateway

# --- Pure Unit Tests (no database required) ---


@pytest.mark.parametrize("kind", ["claim", "lemma", "theorem", "proposition", "corollary"])
def test_math_card_requires_a_statement_and_proof(kind: str) -> None:
    proof = ":::proof\nThe displayed identities follow by substituting the unit.\n:::"
    require_card_proof(kind, "Every left and right unit agree.\n\n" + proof)
    with pytest.raises(ValueError, match="kb.statement_required"):
        require_card_proof(kind, ":::theorem\n\n:::\n\n" + proof)
    for empty in ("", ":::proof\n\n:::", ":::proof\n待证明\n:::", f"```md\n{proof}\n```"):
        with pytest.raises(ValueError, match="kb.proof_required"):
            require_card_proof(kind, "Every left and right unit agree.\n" + empty)


def test_apply_text_operations_replace_lines_and_uniqueness() -> None:
    src = "alpha\nbeta\ngamma\nbeta\n"
    with pytest.raises(ValueError, match="match_not_unique"):
        apply_text_operations(
            src, [FileEditOperation(op="replace", old_text="beta", new_text="BETA")]
        )
    all_replaced = apply_text_operations(
        src,
        [
            FileEditOperation(op="replace", old_text="beta", new_text="BETA", replace_all=True),
            FileEditOperation(op="prepend", new_text="# Header\n"),
            FileEditOperation(op="append", new_text="# Footer\n"),
        ],
    )
    assert all_replaced == "# Header\nalpha\nBETA\ngamma\nBETA\n# Footer\n"

    line_patched = apply_text_operations(
        "line1\nline2\nline3\n",
        [FileEditOperation(op="replace_lines", start_line=2, end_line=2, new_text="LINE_TWO")],
    )
    assert line_patched == "line1\nLINE_TWO\nline3\n"

    with pytest.raises(ValueError, match="invalid_line_range"):
        apply_text_operations(
            "only_one\n",
            [FileEditOperation(op="replace_lines", start_line=1, end_line=5, new_text="x")],
        )


def test_lean_comment_stripping_safety_and_theorem_extraction() -> None:
    commented = """
    -- IO.Process should be ignored inside a comment
    /- nested /- unsafe extern -/ block comment -/
    namespace Algebra.Groups
    theorem id_unique (x : Nat) : x = x := rfl
    private theorem hidden_helper : True := True.intro
    lemma assoc_demo (a b c : Nat) : a + b + c = a + (b + c) := Nat.add_assoc a b c
    end Algebra.Groups
    """
    assert "IO.Process" not in strip_lean_comments(commented)
    assert check_lean_safety(commented) == []
    assert extract_theorems(commented) == [
        "Algebra.Groups.id_unique",
        "Algebra.Groups.assoc_demo",
    ]
    assert "io_process" in check_lean_safety("def bad := IO.Process.output")
    assert "extern" in check_lean_safety('@[extern "c_evil"] opaque evil : Unit')
    assert "unsafe_keyword" in check_lean_safety("unsafe def boom : Nat := 0")


def test_real_lean4_verification_verified_sorry_failed_and_axioms() -> None:
    info = discover_lean()
    if not info["available"]:
        pytest.skip("Lean 4 toolchain not installed in this environment")

    ok = run_lean_verification(
        "theorem add_comm_test (a b : Nat) : a + b = b + a := Nat.add_comm a b\n"
    )
    assert ok["status"] == "verified"
    assert not ok["has_sorry"]
    assert not ok["has_custom_axioms"]
    assert "add_comm_test" in ok["axioms"]
    assert ok["axioms"]["add_comm_test"] == []

    sorry_res = run_lean_verification(
        "theorem unfinished (n : Nat) : n = n + 1 := by sorry\n"
    )
    assert sorry_res["status"] == "sorry"
    assert sorry_res["has_sorry"]

    bad_res = run_lean_verification(
        "theorem wrong_proof : (1 : Nat) = 2 := rfl\n"
    )
    assert bad_res["status"] == "failed"
    assert any(d["severity"] == "error" and d["line"] == 1 for d in bad_res["diagnostics"])

    custom_ax = run_lean_verification(
        "axiom my_magic : 1 = 2\ntheorem uses_magic : 1 = 2 := my_magic\n"
    )
    assert custom_ax["status"] == "verified"
    assert custom_ax["has_custom_axioms"]
    assert custom_ax["custom_axioms"] == ["my_magic"]

    blocked = run_lean_verification("def hack := IO.FS.readFile")
    assert blocked["status"] == "rejected"


# --- Integration Tests (dedicated PostgreSQL _test database) ---


@pytest.mark.integration
async def test_chatbot_file_edit_manage_and_owner_permission_toggle(
    db_engine: Engine, tmp_path: Path
) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    with db_engine.begin() as c:
        owner = workflow.identity.current(c)
        gemini_id = uuid4()
        c.execute(
            text("INSERT INTO local_identities(id,principal) VALUES (:id,:p)"),
            {"id": gemini_id, "p": f"mcp:gemini-desktop:{gemini_id}"},
        )
        c.execute(
            text("INSERT INTO local_grants VALUES (:a,:s,'editor')"),
            {"a": gemini_id, "s": scope},
        )

    # Toggle capabilities via owner API helper
    res = set_client_capability(db_engine, owner, scope, "gemini-desktop", "file_write", True)
    assert res["client"] is not None
    assert res["client"]["file_write"] is True  # type: ignore[index]
    set_client_capability(db_engine, owner, scope, "gemini-desktop", "kb_write", True)
    set_client_capability(db_engine, owner, scope, "gemini-desktop", "lean_verify", True)

    listed = connections(db_engine, owner, scope)["items"]
    gem = next(item for item in listed if item["client"] == "gemini-desktop")
    assert gem["file_write"] and gem["kb_write"] and gem["lean_verify"]

    gw = MemoryGateway(db_engine, gemini_id, scope, "gemini-desktop")
    status = gw.status()
    assert (
        status["file_write"]
        and status["file_edit"]
        and status["kb_write"]
        and status["lean_verify"]
    )

    # Create folder and file via Gemini MCP gateway
    folder = await gw.manage_files(
        {"action": "folder-create", "name": "Math Notes", "request_id": str(uuid4())}
    )
    folder_id = UUID(folder["folder"]["id"])

    created = await gw.write_file(
        {
            "filename": "yoneda.md",
            "content": "# Yoneda Lemma\n\nStatement: Nat(Hom(A,-), F) ≅ F(A).\n",
            "request_id": str(uuid4()),
            "folder_id": str(folder_id),
            "summary": "Initial draft by Gemini",
        }
    )
    file_id = UUID(created["id"])
    assert created["revision"] == 1

    # Incremental patch edit by Gemini
    edit_req_id = str(uuid4())
    edited = await gw.edit_file(
        {
            "file_id": str(file_id),
            "request_id": edit_req_id,
            "expected_revision": 1,
            "operations": [
                {
                    "op": "append",
                    "new_text": "\n## Proof Sketch\nDefine Phi(alpha) = alpha_A(id_A).\n",
                }
            ],
            "summary": "Added proof sketch",
        }
    )
    assert edited["revision"] == 2
    assert await gw.edit_file(
        {
            "file_id": str(file_id),
            "request_id": edit_req_id,
            "expected_revision": 1,
            "operations": [
                {
                    "op": "append",
                    "new_text": "\n## Proof Sketch\nDefine Phi(alpha) = alpha_A(id_A).\n",
                }
            ],
            "summary": "Added proof sketch",
        }
    ) == edited

    # Rename file and restore version 1 as version 4
    renamed = await gw.manage_files(
        {
            "action": "file-rename",
            "file_id": str(file_id),
            "filename": "yoneda-lemma.md",
            "expected_revision": 2,
            "request_id": str(uuid4()),
        }
    )
    assert renamed["revision"] == 3 and renamed["filename"] == "yoneda-lemma.md"

    restored = await gw.manage_files(
        {
            "action": "restore-version",
            "file_id": str(file_id),
            "target_revision": 1,
            "expected_revision": 3,
            "request_id": str(uuid4()),
        }
    )
    assert restored["revision"] == 4
    read_back = await gw.read_file(file_id)
    assert "Proof Sketch" not in read_back["text"]

    versions = file_versions(db_engine, owner, scope, file_id)
    assert versions["total"] == 4
    assert all(v["actor_label"] == "gemini-desktop" for v in versions["items"])
    assert any(v["edit_summary"] == "Added proof sketch" for v in versions["items"])


@pytest.mark.integration
def test_knowledge_base_relations_links_lean_and_workbench_routes(
    db_engine: Engine, tmp_path: Path
) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    with db_engine.connect() as c:
        owner = workflow.identity.current(c)

    kb = KnowledgeBaseService(db_engine, owner, scope)
    proj = kb.run(
        "project-save",
        KBRequest(
            request_id=uuid4(),
            name="抽象代数与范畴论",
            english_name="Abstract Algebra & Category Theory",
            category="academic",
            description="Systematic notes following Bourbaki/EGA rigor.",
        ),
    )["project"]
    proj_id = UUID(proj["id"])

    # LaTeX math with dollar signs must NOT be blocked/mangled; real secrets MUST be blocked
    with pytest.raises(PermissionError, match="credential_content_denied"):
        kb.run(
            "entry-save",
            KBRequest(
                request_id=uuid4(),
                title="Bad Secret",
                body="api_key = sk-supersecretvalue12345",
            ),
        )

    defn = kb.run(
        "entry-save",
        KBRequest(
            request_id=uuid4(),
            project_id=proj_id,
            kind="definition",
            code="Def 1.1",
            title="原群 (Magma)",
            english_name="Magma",
            summary="A set equipped with a binary operation.",
            body="Let $M$ be a set with $\\mu : M \\times M \\to M$. For $x,y \\in M$, write $xy$.",
            status="verified",
            epistemic_level="E5",
            tags=["代数", "结构"],
        ),
    )["entry"]

    thm_lean = (
        "structure Magma where\n"
        "  carrier : Type\n"
        "  mul : carrier → carrier → carrier\n\n"
        "theorem magma_id_unique (M : Magma) (e₁ e₂ : M.carrier)\n"
        "    (h₁ : ∀ x, M.mul e₁ x = x) (h₂ : ∀ x, M.mul x e₂ = x) : e₁ = e₂ := by\n"
        "  calc\n"
        "    e₁ = M.mul e₁ e₂ := (h₂ e₁).symm\n"
        "    _  = e₂          := h₁ e₂\n"
    )
    thm = kb.run(
        "entry-save",
        KBRequest(
            request_id=uuid4(),
            project_id=proj_id,
            kind="theorem",
            code="Thm 1.2",
            title="单位元唯一性",
            english_name="Uniqueness of Identity",
            summary="If a magma has a left identity and a right identity, they coincide.",
            body="Proof by $e_1 = e_1 e_2 = e_2$, using [[Def 1.1]].",
            lean_code=thm_lean,
            tags=["代数"],
        ),
    )["entry"]
    assert thm["lean_status"] == "pending"

    metadata = kb.run("catalog-metadata", KBRequest(id=UUID(thm["id"])))
    assert metadata["total_entries"] == 2 and metadata["projects"][0]["subtree_entry_count"] == 2
    assert metadata["shortcuts"][0]["id"] == thm["id"]
    assert "lean" not in metadata and "entries" not in metadata
    first = kb.run("catalog-page", KBRequest(project_id=proj_id, sort="code", limit=1))
    second = kb.run("catalog-page", KBRequest(project_id=proj_id, sort="code", offset=1, limit=1))
    assert first["total"] == second["total"] == 2
    assert [first["items"][0]["id"], second["items"][0]["id"]] == [defn["id"], thm["id"]]
    assert "summary" not in first["items"][0]
    ranked = kb.run(
        "catalog-page", KBRequest(query="Magma", rank_matches=True, sort="code", limit=1)
    )
    assert ranked["total"] == 2 and ranked["items"][0]["id"] == defn["id"]
    scoped = kb.run("catalog-page", KBRequest(catalog_group="kind:theorem", project_id=proj_id))
    assert scoped["total"] == 1 and scoped["items"][0]["id"] == thm["id"]
    index = kb.run("entry-index", KBRequest(project_id=proj_id, sort="code", limit=1))
    assert [item["id"] for item in index["items"]] == [defn["id"], thm["id"]]
    assert index["items"][1]["has_lean_code"]

    # Directed relation & graph
    kb.run(
        "relation-add",
        KBRequest(
            request_id=uuid4(),
            source_entry_id=UUID(thm["id"]),
            target_entry_id=UUID(defn["id"]),
            relation_type="depends_on",
            note="Requires definition of binary operation",
        ),
    )
    graph = kb.run("graph", KBRequest(project_id=proj_id))
    assert len(graph["nodes"]) == 2 and len(graph["edges"]) == 1

    # Sync Lean code to File Library and export entry to Markdown file
    synced = kb.run(
        "sync-lean-file",
        KBRequest(request_id=uuid4(), id=UUID(thm["id"]), direction="push"),
    )
    assert synced["filename"].endswith(".lean") and synced["file_revision"] == 1

    exported = kb.run(
        "export-to-file", KBRequest(request_id=uuid4(), id=UUID(thm["id"]))
    )
    assert exported["filename"].endswith(".md")

    # Promote to Memory (cross-module KB -> Memory link)
    promoted = promote_entry_to_memory(db_engine, owner, scope, UUID(thm["id"]), uuid4())
    assert promoted["kb_locator"].startswith("shiros://kb/")

    # Run real Lean 4 verification bound to KB entry
    lean_svc = LeanService(db_engine, owner, scope)
    if discover_lean()["available"]:
        run = lean_svc.verify(LeanVerifyRequest(kb_entry_id=UUID(thm["id"])))
        assert run["status"] == "verified"
        assert run["axioms"]["magma_id_unique"] == []
        detail = kb.run("entry-detail", KBRequest(id=UUID(thm["id"])))
        assert detail["entry"]["lean_status"] == "verified"
        assert len(detail["lean_runs"]) == 1
        assert len(detail["links"]) >= 2

        # Editing lean_code must invalidate verified status back to pending
        edited = kb.run(
            "entry-save",
            KBRequest(
                request_id=uuid4(),
                id=UUID(thm["id"]),
                revision=detail["entry"]["revision"],
                lean_code=thm_lean + "\n-- edited\n",
                change_note="Touched lean source",
            ),
        )["entry"]
        assert edited["lean_status"] == "pending"
        revs = kb.run("entry-revisions", KBRequest(id=UUID(thm["id"])))
        assert revs["total"] == 2

        rev1 = kb.run(
            "entry-revision-detail",
            KBRequest(id=UUID(thm["id"]), target_revision=1),
        )["revision"]
        assert rev1["revision"] == 1 and "edited" not in rev1["lean_code"]

        reverted = kb.run(
            "entry-revert",
            KBRequest(
                request_id=uuid4(),
                id=UUID(thm["id"]),
                revision=edited["revision"],
                target_revision=1,
            ),
        )["entry"]
        assert reverted["revision"] == 3 and "edited" not in reverted["lean_code"]

    # Backlinks, transitive closure & project monograph
    defn_detail = kb.run("entry-detail", KBRequest(id=UUID(defn["id"])))
    assert any(b["id"] == thm["id"] for b in defn_detail["backlinks"])
    closure = kb.run("entry-closure", KBRequest(id=UUID(thm["id"])))
    assert closure["readiness"]["total_upstream"] == 1
    assert any(d["id"] == thm["id"] for d in defn_detail["closure"]["downstream"])
    monograph = kb.run("project-monograph", KBRequest(id=proj_id))
    assert monograph["project"]["id"] == str(proj_id)
    assert [e["code"] for e in monograph["sections"][0]["entries"]] == ["Def 1.1", "Thm 1.2"]

    # Workbench HTTP endpoint roundtrip
    token = "test-session-token"
    app = create_workbench(db_engine, workflow.identity, scope, port=8001, token=token)
    headers = {"Host": "127.0.0.1:8001", "X-Shiros-Token": token}
    with TestClient(app, base_url="http://127.0.0.1:8001") as tc:
        r_ov = tc.post("/ui-api/kb/overview", headers=headers, json={})
        assert r_ov.status_code == 200
        assert r_ov.json()["total_entries"] == 2

        r_ls = tc.post("/ui-api/lean/status", headers=headers, json={})
        assert r_ls.status_code == 200
        assert r_ls.json()["can_verify"] is True

        r_doc = tc.post(
            "/ui-api/files/create-text",
            headers=headers,
            json={"filename": "workbench-note.md", "content": "# Hello\n"},
        )
        assert r_doc.status_code == 200
        doc_id = r_doc.json()["id"]

        r_save = tc.post(
            "/ui-api/files/save-text",
            headers=headers,
            json={
                "id": doc_id,
                "filename": "workbench-note.md",
                "content": "# Hello Updated\n",
                "expected_revision": 1,
                "summary": "Edited in UI test",
            },
        )
        assert r_save.status_code == 200 and r_save.json()["revision"] == 2

        r_vers = tc.post("/ui-api/files/versions", headers=headers, json={"id": doc_id})
        assert r_vers.status_code == 200 and r_vers.json()["total"] == 2

        for asset in (
            "/",
            "/assets/kb.js",
            "/assets/kb-render.js",
            "/assets/kb-lean.js",
            "/assets/kb.css",
            "/assets/vendor/katex/katex.min.js",
            "/assets/vendor/katex/katex.min.css",
            "/assets/files.js",
            "/assets/file-preview.js",
            "/assets/desktop-settings.js",
        ):
            r_asset = tc.get(asset, headers={"Host": "127.0.0.1:8001"})
            assert r_asset.status_code == 200, asset

        r_prom = tc.post(
            "/ui-api/kb/promote-to-memory",
            headers=headers,
            json={"id": defn["id"], "request_id": str(uuid4())},
        )
        assert r_prom.status_code == 200 and r_prom.json()["status"] in {"approved", "pending"}

    # Permission isolation: reader without kb_write / lean_verify cannot mutate or verify
    reader = actor(db_engine, scope, "reader")
    with pytest.raises(PermissionError):
        KnowledgeBaseService(db_engine, reader, scope).run(
            "project-save", KBRequest(request_id=uuid4(), name="Nope")
        )
    with pytest.raises(PermissionError):
        LeanService(db_engine, reader, scope).verify(
            LeanVerifyRequest(code="theorem t : True := True.intro")
        )
    # Scope isolation
    assert LeanService(db_engine, owner, scope).list_runs(LeanRunsQuery())["total"] >= 0
    with pytest.raises(PermissionError):
        KnowledgeBaseService(db_engine, owner, uuid4()).run("overview", KBRequest())
