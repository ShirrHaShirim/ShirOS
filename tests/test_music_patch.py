"""Save is a patch: omitted fields survive, an explicit empty value clears a field.

The point of these tests is that a partial edit can never silently erase the rest of a
record, and that an explicit empty value is still honest about what it clears.
"""

from pathlib import Path
from typing import Any

import pytest
from pydantic import ValidationError
from sqlalchemy import Engine, text
from test_music import run, service


def recording(s: Any, title: str = "PATCH audio") -> dict[str, Any]:
    return run(s, "save", object={"kind": "recording", "title": title})["item"]


def tag(s: Any, name: str) -> dict[str, Any]:
    return run(s, "taxonomy-save", namespace="tag", name=name)["node"]


@pytest.mark.integration
def test_save_patch_preserves_every_omitted_field(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    audio = recording(s)
    label = tag(s, "PATCH tag")
    release = run(
        s,
        "save",
        object={
            "kind": "release",
            "title": "PATCH release",
            "description": "Synthetic original description",
            "aliases": ["Synthetic original alias"],
            "source_notes": "Synthetic original source",
            "personal_notes": "Synthetic original note",
            "release_year": 1974,
            "relations": [{"object_id": audio["id"], "role": "recording"}],
            "tag_ids": [label["id"]],
            "tracks": [
                {
                    "title": "PATCH track",
                    "position": 1,
                    "relations": [{"object_id": audio["id"], "role": "recording"}],
                }
            ],
        },
    )["item"]
    patched = run(
        s,
        "save",
        id=release["id"],
        revision=release["revision"],
        object={"status": "listened"},
    )["item"]
    assert patched["revision"] == release["revision"] + 1
    assert patched["status"] == "listened"
    assert patched["kind"] == "release"
    assert patched["description"] == "Synthetic original description"
    assert patched["aliases"] == ["Synthetic original alias"]
    assert patched["source_notes"] == "Synthetic original source"
    assert patched["personal_notes"] == "Synthetic original note"
    assert patched["release_year"] == 1974
    assert [(row["object_id"], row["role"]) for row in patched["relations"]] == [
        (audio["id"], "recording")
    ]
    assert [row["title"] for row in patched["tracks"]] == ["PATCH track"]
    assert [row["name"] for row in patched["tags"]] == ["PATCH tag"]
    # The release keeps a recording relation, so the domain invariant still holds.
    assert patched["recording_ids"] == [audio["id"]]


@pytest.mark.integration
def test_save_patch_clearing_relations_still_protects_a_release(
    db_engine: Engine, tmp_path: Path
) -> None:
    """Omitting relations keeps them; only an explicit empty list can remove a credit.

    This is the deliberate contract change from replace-on-write to patch: a caller that
    simply edits a status no longer has to echo the whole relation list back, while a
    caller that really does clear the recordings is still stopped from orphaning a
    Release.
    """
    s = service(db_engine, tmp_path)
    audio = recording(s)
    release = run(
        s,
        "save",
        object={
            "kind": "release",
            "title": "PATCH guarded release",
            "relations": [{"object_id": audio["id"], "role": "recording"}],
        },
    )["item"]
    kept = run(
        s,
        "save",
        id=release["id"],
        revision=release["revision"],
        object={"status": "listening", "title": release["title"]},
    )["item"]
    assert kept["status"] == "listening"
    assert kept["recording_ids"] == [audio["id"]]
    with pytest.raises(ValueError, match="music.release_recording_required"):
        run(
            s,
            "save",
            id=kept["id"],
            revision=kept["revision"],
            object={"relations": []},
        )
    unchanged = run(s, "detail", id=release["id"])["item"]
    assert unchanged["recording_ids"] == [audio["id"]]
    assert unchanged["status"] == "listening"


@pytest.mark.integration
def test_save_patch_applies_explicit_empty_values(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    person = run(s, "save", object={"kind": "person", "title": "PATCH composer"})["item"]
    label = tag(s, "PATCH cleared tag")
    work = run(
        s,
        "save",
        object={
            "kind": "work",
            "title": "PATCH work",
            "description": "Synthetic programme note",
            "relations": [{"object_id": person["id"], "role": "composer"}],
            "tag_ids": [label["id"]],
        },
    )["item"]
    kept = run(
        s,
        "save",
        id=work["id"],
        revision=work["revision"],
        object={"description": "Reviewed programme note"},
    )["item"]
    assert kept["description"] == "Reviewed programme note"
    assert [(row["object_id"], row["role"]) for row in kept["relations"]] == [
        (person["id"], "composer")
    ]
    assert [row["name"] for row in kept["tags"]] == ["PATCH cleared tag"]
    emptied = run(
        s,
        "save",
        id=kept["id"],
        revision=kept["revision"],
        object={"description": "", "relations": [], "tag_ids": []},
    )["item"]
    assert emptied["description"] == ""
    assert emptied["relations"] == []
    assert emptied["tags"] == []


@pytest.mark.integration
def test_save_patch_infers_stored_kind_and_refuses_a_kind_change(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    work = run(s, "save", object={"kind": "work", "title": "PATCH kind work"})["item"]
    # No kind is sent, so the work-only field must be read against the stored kind.
    classified = run(
        s,
        "save",
        id=work["id"],
        revision=work["revision"],
        object={"music_class": "classical"},
    )["item"]
    assert classified["kind"] == "work"
    assert classified["music_class"] == "classical"
    with pytest.raises(ValueError, match="music.kind_immutable"):
        run(
            s,
            "save",
            id=classified["id"],
            revision=classified["revision"],
            object={"kind": "release", "title": "PATCH kind work"},
        )
    unchanged = run(s, "detail", id=work["id"])["item"]
    assert unchanged["revision"] == classified["revision"]
    assert unchanged["kind"] == "work"


@pytest.mark.integration
def test_save_patch_validates_the_merged_record_and_writes_nothing(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    audio = recording(s)
    release = run(
        s,
        "save",
        object={
            "kind": "release",
            "title": "PATCH validated release",
            "relations": [{"object_id": audio["id"], "role": "recording"}],
        },
    )["item"]
    # A musical class belongs to a Work; the merged Release must be rejected as a whole.
    with pytest.raises(ValidationError, match="music.work_fields"):
        run(
            s,
            "save",
            id=release["id"],
            revision=release["revision"],
            object={"music_class": "classical"},
        )
    unchanged = run(s, "detail", id=release["id"])["item"]
    assert unchanged["revision"] == release["revision"]
    assert unchanged["music_class"] == ""


@pytest.mark.integration
def test_save_requires_a_real_title_when_creating(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    for value in ({}, {"title": ""}, {"title": "   "}, {"kind": "work"}):
        with pytest.raises(ValueError, match="music.invalid_object"):
            run(s, "save", object=value)
    assert run(s, "list", kind="release")["total"] == 0
    assert run(s, "list", kind="work")["total"] == 0


@pytest.mark.integration
def test_save_patch_clears_optional_release_fields_only_when_explicit(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    audio = recording(s)
    release = run(
        s,
        "save",
        object={
            "kind": "release",
            "title": "PATCH optional release",
            "release_year": 1974,
            "barcode": "4011790409825",
            "catalogue": "Synthetic 1",
            "medium": "Audio CD",
            "relations": [{"object_id": audio["id"], "role": "recording"}],
        },
    )["item"]
    kept = run(
        s, "save", id=release["id"], revision=release["revision"], object={"medium": "Vinyl"}
    )["item"]
    assert kept["medium"] == "Vinyl"
    assert kept["barcode"] == "4011790409825"
    assert kept["release_year"] == 1974
    assert kept["catalogue"] == "Synthetic 1"
    cleared = run(
        s,
        "save",
        id=kept["id"],
        revision=kept["revision"],
        object={"barcode": None, "release_year": None, "catalogue": None},
    )["item"]
    assert cleared["barcode"] is None
    assert cleared["release_year"] is None
    assert cleared["catalogue"] is None
    assert cleared["medium"] == "Vinyl"


@pytest.mark.integration
def test_save_patch_preserves_work_classification_and_catalogue_assignments(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    genre = run(
        s,
        "taxonomy-save",
        namespace="genre",
        name="古典",
        music_class="classical",
    )["node"]
    work = run(
        s,
        "save",
        object={
            "kind": "work",
            "title": "PATCH classical work",
            "music_class": "classical",
            "genre_ids": [genre["id"]],
            "catalog_primary": "solo.piano",
        },
    )["item"]
    assert work["music_class"] == "classical"
    assert [row["id"] for row in work["tags"]] == []

    def assignments() -> int:
        with db_engine.connect() as c:
            return int(
                c.scalar(
                    text(
                        "SELECT count(*) FROM music_catalog_assignments "
                        "WHERE scope_id=:s AND work_id=:id"
                    ),
                    {"s": work["scope_id"], "id": work["id"]},
                )
                or 0
            )

    def history() -> int:
        with db_engine.connect() as c:
            return int(
                c.scalar(
                    text(
                        "SELECT count(*) FROM music_catalog_history "
                        "WHERE scope_id=:s AND work_id=:id"
                    ),
                    {"s": work["scope_id"], "id": work["id"]},
                )
                or 0
            )

    assignments_before, history_before = assignments(), history()
    assert assignments_before == 1 and history_before == 1
    patched = run(
        s,
        "save",
        id=work["id"],
        revision=work["revision"],
        object={"description": "Synthetic analysed note"},
    )["item"]
    # An omitted catalogue field must not re-derive or re-audit the assignment.
    assert assignments() == assignments_before
    assert history() == history_before
    assert patched["music_class"] == "classical"
    assert patched["description"] == "Synthetic analysed note"
    detail = run(s, "detail", id=work["id"])["item"]
    assert detail["music_classes"] == ["classical"]
    assert [row["id"] for row in detail["genres"]] == [genre["id"]]
    with db_engine.connect() as c:
        links = c.execute(
            text(
                "SELECT node_id FROM music_taxonomy_links WHERE scope_id=:s "
                "AND object_id=:id AND namespace='genre'"
            ),
            {"s": work["scope_id"], "id": work["id"]},
        ).all()
    assert [row[0] for row in links] == [genre["id"]]
    # An explicit catalogue edit is still authoritative.
    moved = run(
        s,
        "save",
        id=detail["id"],
        revision=detail["revision"],
        object={"catalog_primary": "chamber.string-quartets"},
    )["item"]
    assert moved["catalog_assignments"][0]["category_code"] == "chamber.string-quartets"
    assert history() == history_before + 1


@pytest.mark.integration
def test_profile_patch_preserves_exact_legacy_values_and_absence(
    db_engine: Engine, tmp_path: Path
) -> None:
    import json

    s = service(db_engine, tmp_path)
    work = run(s, "save", object={"kind": "work", "title": "Profile patch work"})["item"]
    original = {
        "description": "old",
        "aliases": [],
        "born_on": None,
        "country": None,
        "unknown_legacy": None,
        "personal_notes": "keep",
    }
    with db_engine.begin() as c:
        c.execute(
            text("UPDATE music_profiles SET data=CAST(:data AS jsonb) WHERE id=:id"),
            {"data": json.dumps(original), "id": work["id"]},
        )
    edited = run(
        s,
        "save",
        id=work["id"],
        revision=work["revision"],
        object={"description": "new", "aliases": ["new alias"]},
    )["item"]
    with db_engine.connect() as c:
        saved = c.scalar(text("SELECT data FROM music_profiles WHERE id=:id"), {"id": work["id"]})
    assert saved == {**original, "description": "new", "aliases": ["new alias"]}
    assert "medium" not in saved
    cleared = run(
        s,
        "save",
        id=work["id"],
        revision=edited["revision"],
        object={"aliases": [], "description": ""},
    )["item"]
    with db_engine.connect() as c:
        saved = c.scalar(text("SELECT data FROM music_profiles WHERE id=:id"), {"id": work["id"]})
    assert saved == {**original, "description": "", "aliases": []}
    assert cleared["personal_notes"] == "keep"


@pytest.mark.integration
def test_track_save_preserves_raw_profile_and_review(db_engine: Engine, tmp_path: Path) -> None:
    import json

    s = service(db_engine, tmp_path)
    audio = recording(s)
    release = run(
        s,
        "save",
        object={
            "kind": "release",
            "title": "Profile patch release",
            "relations": [{"object_id": audio["id"], "role": "recording"}],
            "tracks": [{"title": "Profile patch track", "position": 1}],
        },
    )["item"]
    track = run(s, "detail", id=release["tracks"][0]["id"])["item"]
    release = run(
        s,
        "review-history-add",
        id=release["id"],
        revision=release["revision"],
        rating=5,
        comment="keep review",
        historical_date="2026-01-01",
    )["item"]
    original = {
        "description": "old",
        "personal_notes": "keep",
        "roles": [],
        "medium": "",
        "aliases": [],
        "born_on": None,
        "country": "",
        "died_on": None,
        "edition": "",
        "work_form": "",
        "founded_on": "",
        "composed_on": "",
        "music_class": "",
        "released_on": None,
        "dissolved_on": "",
        "official_url": "",
        "recording_history": "",
        "unknown_legacy": None,
    }
    with db_engine.begin() as c:
        c.execute(
            text("UPDATE music_profiles SET data=CAST(:data AS jsonb) WHERE id=:id"),
            {"data": json.dumps(original), "id": track["id"]},
        )
    run(
        s,
        "track-save",
        id=track["id"],
        revision=track["revision"],
        track={"title": track["title"], "position": 1, "description": ""},
    )["item"]
    with db_engine.connect() as c:
        saved = c.scalar(text("SELECT data FROM music_profiles WHERE id=:id"), {"id": track["id"]})
    assert saved == {**original, "description": ""}
    assert "lyrics" not in saved
    after_release = run(s, "detail", id=release["id"])["item"]
    assert after_release["rating"] == release["rating"]
    assert after_release["reviews"] == release["reviews"]


@pytest.mark.integration
@pytest.mark.parametrize(
    "dates",
    [
        {"born_on": "", "died_on": "", "released_on": ""},
        {"born_on": None, "released_on": ""},
    ],
)
def test_patch_preserves_legacy_empty_date_representations(
    db_engine: Engine, tmp_path: Path, dates: dict[str, Any]
) -> None:
    import json

    s = service(db_engine, tmp_path)
    person = run(s, "save", object={"kind": "person", "title": "Synthetic composer"})["item"]
    work = run(
        s,
        "save",
        object={
            "kind": "work",
            "title": "Legacy date work",
            "relations": [{"object_id": person["id"], "role": "composer"}],
        },
    )["item"]
    original = {
        "description": "before",
        **dates,
        "personal_notes": "preserved",
        "custom": [],
    }
    with db_engine.begin() as c:
        c.execute(
            text("UPDATE music_profiles SET data=CAST(:data AS jsonb) WHERE id=:id"),
            {"id": work["id"], "data": json.dumps(original)},
        )
    updated = run(
        s, "save", id=work["id"], revision=work["revision"], object={"description": "after"}
    )["item"]
    with db_engine.connect() as c:
        profile = c.scalar(text("SELECT data FROM music_profiles WHERE id=:id"), {"id": work["id"]})
    assert profile == {**original, "description": "after"}
    assert "aliases" not in profile
    assert [(r["object_id"], r["role"]) for r in updated["relations"]] == [
        (person["id"], "composer")
    ]
    assert updated["reviews"] == work["reviews"] and updated["rating"] == work["rating"]
    with pytest.raises(ValidationError):
        run(s, "save", id=work["id"], revision=updated["revision"], object={"born_on": ""})
    with db_engine.begin() as c:
        c.execute(
            text(
                "UPDATE music_profiles SET data=jsonb_set(data, '{born_on}', '\"bad\"') "
                "WHERE id=:id"
            ),
            {"id": work["id"]},
        )
    with pytest.raises(ValidationError):
        run(s, "save", id=work["id"], revision=updated["revision"], object={"description": "again"})


@pytest.mark.integration
def test_recording_patch_preserves_legacy_work_class_fields(
    db_engine: Engine, tmp_path: Path
) -> None:
    import json

    s = service(db_engine, tmp_path)
    work = run(s, "save", object={"kind": "work", "title": "Legacy class work"})["item"]
    rec = run(
        s,
        "save",
        object={
            "kind": "recording",
            "title": "Wrong title",
            "relations": [
                {"object_id": work["id"], "role": "work", "source_text": "keep evidence"}
            ],
        },
    )["item"]
    rec = run(
        s,
        "review-history-add",
        id=rec["id"],
        revision=rec["revision"],
        rating=5,
        comment="keep review",
        historical_date="2026-01-01",
    )["item"]
    with db_engine.begin() as c:
        c.execute(
            text("UPDATE music_profiles SET data=data || CAST(:extra AS jsonb) WHERE id=:id"),
            {
                "id": rec["id"],
                "extra": json.dumps(
                    {
                        "music_class": "classical",
                        "music_classes": ["classical"],
                        "legacy_marker": None,
                    }
                ),
            },
        )
    with db_engine.connect() as c:
        before = c.scalar(text("SELECT data FROM music_profiles WHERE id=:id"), {"id": rec["id"]})
    updated = run(
        s, "save", id=rec["id"], revision=rec["revision"], object={"title": "Correct title"}
    )["item"]
    with db_engine.connect() as c:
        after = c.scalar(text("SELECT data FROM music_profiles WHERE id=:id"), {"id": rec["id"]})
    assert after == before
    assert updated["relations"] == rec["relations"]
    assert updated["rating"] == rec["rating"] and updated["reviews"] == rec["reviews"]
    assert updated["image_id"] == rec["image_id"]
    for change in ({"music_class": "jazz"}, {"music_classes": ["rock"]}):
        with pytest.raises(ValidationError, match="music.work_fields"):
            run(s, "save", id=rec["id"], revision=updated["revision"], object=change)
    with db_engine.begin() as c:
        c.execute(
            text(
                "UPDATE music_profiles SET data=jsonb_set(data, '{music_classes}', '[\"bad\"]') "
                "WHERE id=:id"
            ),
            {"id": rec["id"]},
        )
    with pytest.raises(ValidationError):
        run(
            s, "save", id=rec["id"], revision=updated["revision"], object={"title": "Another title"}
        )
