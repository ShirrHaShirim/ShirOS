"""Durable multi-value metadata, shared work collections and anchored notes."""

from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import Engine, text
from test_art_literature import change, create, person, service

from shiros.domains.art import ArtRequest, ArtService
from shiros.domains.art_agent import AgentRequest, ArtAgentService


@pytest.mark.integration
def test_multivalue_metadata_search_filters_people_and_legacy_save(
    db_engine: Engine, tmp_path: Path
):
    s = service(db_engine, tmp_path)
    first, second = person(s, "First writer"), person(s, "Second writer")
    w = s.run(
        "create",
        ArtRequest(
            title="Synthetic bilingual work",
            author_ids=[first["id"], second["id"], first["id"]],
            languages=["en", "zh", "en"],
            forms=["poetry", "essay"],
            work_information="Structure and publication history",
            background="Separate background",
        ),
    )["item"]
    assert [a["id"] for a in w["authors"]] == [first["id"], second["id"]]
    assert w["language"] == "en" and w["languages"] == ["en", "zh"]
    assert w["form"] == "poetry" and w["forms"] == ["poetry", "essay"]
    assert w["work_information"] != w["background"]
    assert s.run("list", ArtRequest(query="Second writer"))["total"] == 1
    assert (
        s.run("list", ArtRequest(forms=["essay"], languages=["zh"], author_ids=[second["id"]]))[
            "total"
        ]
        == 1
    )
    assert s.run("list", ArtRequest(forms=["novel"], languages=["zh"]))["total"] == 0
    assert s.run("list", ArtRequest(form="essay"))["total"] == 1
    assert (
        s.people("detail", ArtRequest(id=second["id"]))["item"]["contributions"][0]["id"] == w["id"]
    )
    # An older UI saving the same primary values cannot collapse the arrays.
    w = change(
        s, w, "metadata-save", title=w["title"], author_id=first["id"], language="en", form="poetry"
    )
    assert len(w["authors"]) == 2 and len(w["languages"]) == len(w["forms"]) == 2
    assert w["work_information"] == "Structure and publication history"
    agent = ArtAgentService(db_engine, s.actor, s.scope)
    w = agent.run(
        "update",
        AgentRequest(
            domain="literature",
            id=w["id"],
            revision=w["revision"],
            fields={"summary": "New summary"},
        ),
    )["item"]
    assert len(w["authors"]) == 2
    w = agent.run(
        "update",
        AgentRequest(
            domain="literature", id=w["id"], revision=w["revision"], fields={"language": "fr"}
        ),
    )["item"]
    assert w["languages"] == ["fr"]
    _, other = (None, service(db_engine, tmp_path / "other"))
    outsider = person(other)
    with pytest.raises(ValueError, match="person_not_found"):
        change(s, w, "metadata-save", title=w["title"], author_ids=[first["id"], outsider["id"]])
    with pytest.raises(ValueError, match="invalid_metadata"):
        change(s, w, "metadata-save", title=w["title"], languages=[])
    fresh = ArtService(db_engine, s.actor, s.scope).run("detail", ArtRequest(id=w["id"]))["item"]
    assert fresh == w


@pytest.mark.integration
def test_collections_are_ordered_many_to_many_and_delete_only_the_collection(
    db_engine: Engine, tmp_path: Path
):
    s, other = service(db_engine, tmp_path), service(db_engine, tmp_path / "other")
    one, two = create(s), create(s)
    collection = s.run(
        "create",
        ArtRequest(
            title="Synthetic collection",
            kind="collection",
            member_ids=[two["id"], one["id"], two["id"]],
        ),
    )["item"]
    another = s.run(
        "create", ArtRequest(title="Another collection", kind="collection", member_ids=[one["id"]])
    )["item"]
    assert collection["kind"] == "collection"
    assert [m["id"] for m in collection["members"]] == [two["id"], one["id"]]
    assert s.run("list", ArtRequest())["total"] == 2
    assert {w["id"] for w in s.run("list", ArtRequest())["items"]} == {
        collection["id"],
        another["id"],
    }
    assert s.run("list", ArtRequest(kind="collection"))["total"] == 2
    one = s.run("detail", ArtRequest(id=one["id"]))["item"]
    assert {w["id"] for w in one["work_sets"]} == {collection["id"], another["id"]}
    collection = change(
        s, collection, "metadata-save", title=collection["title"], member_ids=[one["id"], two["id"]]
    )
    assert collection["members"][0]["id"] == one["id"]
    stranger = create(other)
    for invalid in [stranger["id"], collection["id"], uuid4()]:
        with pytest.raises(ValueError, match="member_not_found"):
            change(s, collection, "metadata-save", title=collection["title"], member_ids=[invalid])
    with pytest.raises(ValueError, match="collection_has_no_text"):
        change(s, collection, "text-save", kind="original", language="en", body="Not a text")
    s.run("delete", ArtRequest(id=collection["id"], revision=collection["revision"]))
    assert s.run("list", ArtRequest())["total"] == 2
    assert {w["id"] for w in s.run("list", ArtRequest())["items"]} == {another["id"], two["id"]}
    assert len(s.run("detail", ArtRequest(id=one["id"]))["item"]["work_sets"]) == 1


def note(s, w, **extra):
    return change(
        s,
        w,
        "annotation-save",
        text_id=w["texts"][0]["id"],
        section_id="section-1",
        text_offset=2,
        end_offset=4,
        quote="甲乙",
        content="Synthetic explanation",
        **extra,
    )


@pytest.mark.integration
def test_annotations_utf16_ai_provenance_edit_delete_and_metadata_preservation(
    db_engine: Engine, tmp_path: Path
):
    s = service(db_engine, tmp_path)
    w = change(
        s,
        create(s),
        "text-save",
        kind="original",
        language="zh",
        body="# 一\n\n😀甲乙\n\n末段\n\n# 二\n\n后章",
    )
    w = note(s, w)
    original = w["annotations"][0]
    assert original["quote"] == "甲乙" and original["source"] == "human" and not original["stale"]
    w = change(s, w, "metadata-save", title=w["title"], work_information="Optional information")
    assert w["annotations"] == [original]
    agent = ArtAgentService(db_engine, s.actor, s.scope)
    w = agent.run(
        "annotation-save",
        AgentRequest(
            domain="literature",
            id=w["id"],
            revision=w["revision"],
            fields={
                "text_id": w["texts"][0]["id"],
                "section_id": "section-1",
                "paragraph_index": 0,
                "text_offset": 2,
                "end_paragraph_index": 1,
                "end_offset": 2,
                "quote": "甲乙\n\n末段",
                "content": "AI supplied explanation",
                "model": "Synthetic model",
                "annotation_source": "human",
            },
        ),
    )["item"]
    ai = w["annotations"][1]
    assert ai["source"] == "ai" and ai["original_source"] == "ai"
    w = change(
        s, w, "annotation-save", annotation_id=ai["id"], content="Human corrected explanation"
    )
    assert w["annotations"][1]["source"] == "human"
    assert w["annotations"][1]["original_source"] == "ai"
    assert w["annotations"][1]["quote"] == ai["quote"]
    with pytest.raises(ValueError, match="revision_conflict"):
        change(s, {**w, "revision": w["revision"] - 1}, "annotation-delete", annotation_id=ai["id"])
    w = change(s, w, "annotation-delete", annotation_id=original["id"])
    assert [a["id"] for a in w["annotations"]] == [ai["id"]]
    with db_engine.connect() as c:
        assert (
            c.scalar(
                text("SELECT data->'annotations'->0->>'deleted' FROM art_works WHERE id=:id"),
                {"id": w["id"]},
            )
            == "true"
        )
    assert (
        ArtService(db_engine, s.actor, s.scope).run("detail", ArtRequest(id=w["id"]))["item"] == w
    )


@pytest.mark.integration
def test_annotations_reject_wrong_quote_surrogate_scope_and_credentials(
    db_engine: Engine, tmp_path: Path
):
    s, other = service(db_engine, tmp_path), service(db_engine, tmp_path / "other")
    w = change(s, create(s), "text-save", kind="original", language="zh", body="😀甲乙")
    for start, end, quote in [(1, 2, "😀"), (0, 999, "😀甲乙"), (2, 3, "乙"), (3, 2, "")]:
        with pytest.raises(ValueError):
            change(
                s,
                w,
                "annotation-save",
                text_id=w["texts"][0]["id"],
                section_id="section-1",
                text_offset=start,
                end_offset=end,
                quote=quote,
                content="Invalid location",
            )
    with pytest.raises(PermissionError):
        note(s, w, model="password=synthetic-credential")
    with pytest.raises(ValueError, match="work_not_found"):
        note(other, w)
    stranger = change(
        other, create(other), "text-save", kind="original", language="en", body="Text"
    )
    with pytest.raises(ValueError, match="text_not_found"):
        change(s, w, "annotation-save", text_id=stranger["texts"][0]["id"], content="Invalid text")
    assert s.run("detail", ArtRequest(id=w["id"]))["item"]["annotations"] == []


@pytest.mark.integration
def test_changed_chapters_mark_only_affected_notes_stale_and_allow_reanchoring(
    db_engine: Engine, tmp_path: Path
):
    s = service(db_engine, tmp_path)
    w = change(
        s,
        create(s),
        "text-save",
        kind="original",
        language="zh",
        body="# 一\n\n😀甲乙\n\n# 二\n\n另章",
    )
    w = note(s, w)
    w = change(
        s,
        w,
        "annotation-save",
        text_id=w["texts"][0]["id"],
        section_id="section-2",
        end_offset=2,
        quote="另章",
        content="Unchanged chapter",
    )
    result = s.run(
        "text-chapters-save",
        ArtRequest(
            id=w["id"],
            revision=w["revision"],
            text_id=w["texts"][0]["id"],
            chapters=[{"section_id": "section-1", "edits": [{"start": 2, "end": 3, "body": "新"}]}],
        ),
    )
    assert [n["stale"] for n in result["annotations"]] == [True, False]
    w = s.run("detail", ArtRequest(id=w["id"]))["item"]
    first = w["annotations"][0]
    assert first["quote"] == "甲乙"
    w = change(
        s,
        w,
        "annotation-save",
        annotation_id=first["id"],
        text_id=w["texts"][0]["id"],
        section_id="section-1",
        text_offset=2,
        end_offset=4,
        quote="新乙",
        content=first["content"],
    )
    assert not w["annotations"][0]["stale"]
    w = change(s, w, "text-save", text_id=w["texts"][0]["id"], language="zh", body="Replacement")
    assert all(n["stale"] for n in w["annotations"])


@pytest.mark.integration
def test_annotation_authority_and_pending_review_do_not_apply_changes(
    db_engine: Engine, tmp_path: Path
):
    s, other = service(db_engine, tmp_path), service(db_engine, tmp_path / "reader")
    w = change(s, create(s), "text-save", kind="original", language="zh", body="😀甲乙")
    with db_engine.begin() as c:
        c.execute(
            text("INSERT INTO local_grants VALUES (:a,:s,'reader')"),
            {"a": other.actor, "s": s.scope},
        )
    reader = ArtService(db_engine, other.actor, s.scope)
    assert not reader.run("detail", ArtRequest(id=w["id"]))["capabilities"]["editing"]
    with pytest.raises(PermissionError):
        note(reader, w)
    pending = s.run(
        "annotation-save",
        ArtRequest(
            id=w["id"],
            revision=w["revision"],
            text_id=w["texts"][0]["id"],
            section_id="section-1",
            text_offset=2,
            end_offset=4,
            quote="甲乙",
            content="My family circumstances changed",
        ),
    )
    assert pending["review_required"] and not pending["edited"]
    fresh = s.run("detail", ArtRequest(id=w["id"]))["item"]
    assert fresh["annotations"] == [] and fresh["revision"] == w["revision"]


@pytest.mark.integration
def test_person_merge_and_work_merge_rewrite_multivalue_and_collection_references(
    db_engine: Engine, tmp_path: Path
):
    s = service(db_engine, tmp_path)
    a, b, replacement = person(s), person(s), person(s)
    w = create(s, author_ids=[a["id"], b["id"]])
    agent = ArtAgentService(db_engine, s.actor, s.scope)
    with pytest.raises(ValueError, match="person_in_use"):
        agent.run(
            "people-delete",
            AgentRequest(
                domain="literature",
                id=b["id"],
                revision=b["revision"],
            ),
        )
    request = AgentRequest(
        domain="literature",
        id=b["id"],
        revision=b["revision"],
        target_id=replacement["id"],
        target_revision=replacement["revision"],
    )
    plan = agent.run("people-merge-preview", request)
    agent.run("people-merge", request.model_copy(update={"preview_token": plan["preview_token"]}))
    fresh = s.run("detail", ArtRequest(id=w["id"]))["item"]
    assert [p["id"] for p in fresh["authors"]] == [a["id"], replacement["id"]]
    other = create(s)
    collection = s.run(
        "create",
        ArtRequest(
            title="Merge reference fixture",
            kind="collection",
            member_ids=[w["id"], other["id"]],
        ),
    )["item"]
    request = AgentRequest(
        domain="literature",
        id=fresh["id"],
        revision=fresh["revision"],
        target_id=other["id"],
        target_revision=other["revision"],
    )
    plan = agent.run("merge-preview", request)
    agent.run("merge", request.model_copy(update={"preview_token": plan["preview_token"]}))
    fresh_collection = s.run("detail", ArtRequest(id=collection["id"]))["item"]
    assert fresh_collection["member_ids"] == [str(other["id"])]
