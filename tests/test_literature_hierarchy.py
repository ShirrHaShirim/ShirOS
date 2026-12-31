"""The library projects collections and loose works, never duplicate member cards."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from test_art_literature import change, create, person, service
from test_review_workflow import setup

from shiros.apps.workbench import create_workbench
from shiros.domains.art import ArtRequest


def group(s, title, members):
    return s.run(
        "create", ArtRequest(title=title, kind="collection", member_ids=[m["id"] for m in members])
    )["item"]


def ids(result):
    return {item["id"] for item in result["items"]}


@pytest.mark.integration
def test_mixed_root_hides_members_before_count_and_pagination(db_engine: Engine, tmp_path: Path):
    s = service(db_engine, tmp_path)
    first, second, loose = create(s), create(s), create(s)
    collection = group(s, "A collection", [first, second])
    result = s.run("list", ArtRequest(sort="title_asc"))
    assert ids(result) == {collection["id"], loose["id"]} and result["total"] == 2
    assert result["capabilities"]["literature_hierarchy"]
    assert {item["kind"] for item in result["items"]} == {"work", "collection"}
    assert all("texts" not in item for item in result["items"])
    pages = [s.run("list", ArtRequest(sort="title_asc", limit=1, offset=n)) for n in range(2)]
    assert all(page["total"] == 2 for page in pages)
    assert ids(pages[0]) | ids(pages[1]) == ids(result)
    assert not ids(pages[0]) & ids(pages[1])
    assert ids(s.run("list", ArtRequest(kind="work"))) == {loose["id"]}
    assert ids(s.run("list", ArtRequest(kind="collection"))) == {collection["id"]}
    assert ids(s.run("list", ArtRequest(kind="work", include_members=True))) == {
        first["id"],
        second["id"],
        loose["id"],
    }
    assert [
        m["id"] for m in s.run("detail", ArtRequest(id=collection["id"]))["item"]["members"]
    ] == [first["id"], second["id"]]


@pytest.mark.integration
def test_member_matches_surface_all_parents_without_duplicate_cards(
    db_engine: Engine, tmp_path: Path
):
    s = service(db_engine, tmp_path)
    author = person(s, "Unique secondary writer")
    child = s.run(
        "create",
        ArtRequest(
            title="Unique member title",
            languages=["zh"],
            forms=["poetry"],
            author_ids=[author["id"]],
            tags=["unique-member-tag"],
        ),
    )["item"]
    first, second = group(s, "First anthology", [child]), group(s, "Second anthology", [child])
    expected = {first["id"], second["id"]}
    for request in (
        ArtRequest(query="Unique member"),
        ArtRequest(query="Unique secondary"),
        ArtRequest(query="unique-member-tag"),
        ArtRequest(languages=["zh"], forms=["poetry"]),
        ArtRequest(author_ids=[author["id"]]),
    ):
        result = s.run("list", request)
        assert ids(result) == expected and result["total"] == 2
    assert ids(s.run("list", ArtRequest(query="First anthology"))) == {first["id"]}
    assert s.run("list", ArtRequest(languages=["fr"]))["total"] == 0
    child = change(s, child, "status", status="wishlist")
    assert ids(s.run("list", ArtRequest(status="wishlist"))) == expected
    child = change(s, child, "collection", collection="featured", active=True)
    assert ids(s.run("list", ArtRequest(collection="featured"))) == expected
    assert ids(
        s.run("list", ArtRequest(query="Unique member", kind="work", include_members=True))
    ) == {child["id"]}


@pytest.mark.integration
def test_members_reappear_only_after_last_active_membership_is_removed(
    db_engine: Engine, tmp_path: Path
):
    s = service(db_engine, tmp_path)
    child = create(s)
    first, second = group(s, "First set", [child]), group(s, "Second set", [child])
    first = change(s, first, "metadata-save", title=first["title"], member_ids=[])
    assert child["id"] not in ids(s.run("list", ArtRequest()))
    s.run("delete", ArtRequest(id=second["id"], revision=second["revision"]))
    assert ids(s.run("list", ArtRequest())) == {first["id"], child["id"]}
    assert s.run("detail", ArtRequest(id=child["id"]))["item"]["work_sets"] == []


@pytest.mark.integration
def test_membership_is_scope_bounded_and_legacy_metadata_still_lists(
    db_engine: Engine, tmp_path: Path
):
    s, other = service(db_engine, tmp_path), service(db_engine, tmp_path / "other")
    child = create(s)
    foreign = group(other, "Foreign empty set", [])
    with db_engine.begin() as c:
        # Malformed foreign references cannot suppress or leak another scope's work.
        c.execute(
            text(
                "UPDATE art_works SET data=jsonb_set(data,'{member_ids}',CAST(:ids AS jsonb)) "
                "WHERE scope_id=:s AND id=:id"
            ),
            {"s": other.scope, "id": foreign["id"], "ids": '["' + str(child["id"]) + '"]'},
        )
        c.execute(
            text(
                "UPDATE art_works SET data=data-'forms'-'languages'-'author_ids' "
                "WHERE scope_id=:s AND id=:id"
            ),
            {"s": s.scope, "id": child["id"]},
        )
    result = s.run("list", ArtRequest())
    assert ids(result) == {child["id"]}
    assert result["items"][0]["languages"] == ["zh"]
    assert result["items"][0]["forms"] == ["essay"]
    assert s.run("list", ArtRequest(languages=["zh"], forms=["essay"]))["total"] == 1


@pytest.mark.integration
def test_http_library_request_supports_multiselect_and_mixed_hierarchy(
    db_engine: Engine, tmp_path: Path
):
    workflow, scope = setup(db_engine, tmp_path)
    with db_engine.connect() as c:
        actor = workflow.identity.current(c)
    from shiros.domains.art import ArtService

    s = ArtService(db_engine, actor, scope)
    child, loose = create(s), create(s)
    collection = group(s, "HTTP collection", [child])
    app = create_workbench(db_engine, workflow.identity, scope, token="synthetic-hierarchy")
    with TestClient(
        app, base_url="http://127.0.0.1:8001", headers={"X-Shiros-Token": "synthetic-hierarchy"}
    ) as client:
        response = client.post(
            "/ui-api/art/literature/list",
            json={
                "forms": [],
                "languages": [],
                "author_ids": [],
                "collection": None,
                "status": None,
                "sort": "newest",
                "limit": 24,
                "offset": 0,
            },
        )
        assert response.status_code == 200
        assert set(str(x) for x in ids(response.json())) == {
            str(collection["id"]),
            str(loose["id"]),
        }
        assert response.json()["capabilities"]["literature_hierarchy"]
