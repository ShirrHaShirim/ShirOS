"""Literature metadata, work collections and text-anchored annotations.

Structured extensions live in the existing versioned art record. Text DOM offsets
are UTF-16, matching bookmarks and chapter edits. No source text is rewritten.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any
from uuid import UUID, uuid4

from sqlalchemy import Connection, text

from shiros.domains.art import _json, _rows

if TYPE_CHECKING:
    from shiros.domains.art import ArtRequest


def author_ids(work: dict[str, Any]) -> list[str]:
    values = work["data"].get("author_ids", [work["author_id"]] if work.get("author_id") else [])
    return [str(value) for value in values]


def metadata(
    c: Connection, scope: UUID, r: ArtRequest, work: dict[str, Any] | None
) -> dict[str, Any]:
    old = dict(work["data"]) if work else {}
    if not work and r.kind not in {None, "work", "collection"}:
        raise ValueError("literature.invalid_kind")
    collection = old.get("entity_type") == "collection" if work else r.kind == "collection"
    if work and "kind" in r.model_fields_set and r.kind != old.get("entity_type", "work"):
        raise ValueError("literature.invalid_kind")

    def many(plural: str, singular: str, previous: Any) -> list[str]:
        # Old clients saving an unchanged primary value must not erase co-values.
        if plural in r.model_fields_set:
            values = getattr(r, plural)
        elif singular in r.model_fields_set and str(getattr(r, singular) or "") != str(
            previous or ""
        ):
            values = [getattr(r, singular)] if getattr(r, singular) else []
        else:
            values = old.get(plural, [previous] if previous else [])
        return list(dict.fromkeys(str(x).strip() for x in values if str(x).strip()))

    authors = many("author_ids", "author_id", work.get("author_id") if work else r.author_id)
    forms = many("forms", "form", old.get("form", r.form))
    languages = many("languages", "language", old.get("language", r.language))
    if not r.title.strip() or (not collection and (not forms or not languages)):
        raise ValueError("literature.invalid_metadata")
    if any(len(x) > 100 for x in languages) or any(
        not x.strip() or len(x) > 100 for x in r.tags + r.themes
    ):
        raise ValueError("literature.invalid_metadata")
    data = {**old, "author_ids": authors, "forms": forms, "languages": languages}
    data.update(form=forms[0] if forms else "other", language=languages[0] if languages else "")
    for key in (
        "original_title",
        "year",
        "summary",
        "background",
        "work_information",
        "personal_notes",
    ):
        if not work or key in r.model_fields_set:
            data[key] = getattr(r, key).strip()
    for key in ("tags", "themes"):
        if not work or key in r.model_fields_set:
            data[key] = list(dict.fromkeys(x.strip() for x in getattr(r, key)))
    if not work or "sources" in r.model_fields_set:
        data["sources"] = [x.model_dump() for x in r.sources]
    if collection:
        data["entity_type"] = "collection"
        members = (
            [str(x) for x in dict.fromkeys(r.member_ids)]
            if "member_ids" in r.model_fields_set or not work
            else old.get("member_ids", [])
        )
        for identifier in members:
            found = c.scalar(
                text(
                    "SELECT 1 FROM art_works WHERE scope_id=:s AND id=:id "
                    "AND domain='literature' AND COALESCE(data->>'entity_type','work')='work'"
                ),
                {"s": scope, "id": UUID(identifier)},
            )
            # Archived members may be retained by an unrelated metadata edit.
            if not found and identifier not in old.get("member_ids", []):
                raise ValueError("literature.member_not_found")
        data["member_ids"] = members
    elif r.member_ids:
        raise ValueError("literature.invalid_members")
    return data


def collection_details(c: Connection, scope: UUID, item: dict[str, Any]) -> None:
    if item["kind"] == "collection":
        records = _rows(
            c,
            "SELECT id,title,archived,data->>'form' AS form FROM art_work_records "
            "WHERE scope_id=:s "
            "AND domain='literature' AND id=ANY(CAST(:ids AS uuid[]))",
            s=scope,
            ids=item.get("member_ids", []),
        )
        by_id = {str(row["id"]): row for row in records}
        item["members"] = [by_id[x] for x in item.get("member_ids", []) if x in by_id]
    else:
        item["work_sets"] = _rows(
            c,
            "SELECT id,title FROM art_works WHERE scope_id=:s AND domain='literature' "
            "AND data->>'entity_type'='collection' AND data->'member_ids' ? :id ORDER BY title,id",
            s=scope,
            id=str(item["id"]),
        )


def save_data(c: Connection, scope: UUID, work: dict[str, Any], data: dict[str, Any]) -> None:
    c.execute(
        text("UPDATE art_works SET data=CAST(:d AS jsonb) WHERE scope_id=:s AND id=:id"),
        {"s": scope, "id": work["id"], "d": _json(data)},
    )
    work["data"] = data


def annotation_quote(sections: list[dict[str, Any]], r: ArtRequest) -> str:
    section = next((s for s in sections if s["id"] == r.section_id), None)
    end = r.end_paragraph_index if r.end_paragraph_index is not None else r.paragraph_index
    if not section or not 0 <= r.paragraph_index <= end < len(section["paragraphs"]):
        raise ValueError("literature.invalid_location")
    paragraphs: list[str] = section["paragraphs"][r.paragraph_index : end + 1]
    first, last = paragraphs[0].encode("utf-16-le"), paragraphs[-1].encode("utf-16-le")
    if r.text_offset * 2 >= len(first) or r.end_offset * 2 > len(last):
        raise ValueError("literature.invalid_location")
    if len(paragraphs) == 1 and r.end_offset <= r.text_offset:
        raise ValueError("literature.invalid_location")
    try:
        if len(paragraphs) == 1:
            quote = first[r.text_offset * 2 : r.end_offset * 2].decode("utf-16-le")
        else:
            quote = "\n\n".join(
                [
                    first[r.text_offset * 2 :].decode("utf-16-le"),
                    *paragraphs[1:-1],
                    last[: r.end_offset * 2].decode("utf-16-le"),
                ]
            )
    except UnicodeDecodeError as error:
        raise ValueError("literature.invalid_location") from error
    if not quote.strip() or len(quote) > 20000 or quote != r.quote:
        raise ValueError("literature.annotation_quote_mismatch")
    return quote


def mutate_annotation(
    c: Connection, scope: UUID, actor: UUID, action: str, r: ArtRequest, work: dict[str, Any]
) -> dict[str, Any]:
    data = dict(work["data"])
    notes = [dict(n) for n in data.get("annotations", [])]
    before = next(
        (n for n in notes if n["id"] == str(r.annotation_id) and not n.get("deleted")), None
    )
    if r.annotation_id and not before:
        raise ValueError("literature.annotation_not_found")
    if action == "annotation-delete":
        if not before:
            raise ValueError("literature.annotation_not_found")
        after = {**before, "deleted": True}
    else:
        if not r.content.strip():
            raise ValueError("literature.invalid_annotation")
        if before and r.text_id is None:
            after = dict(before)
        else:
            sections = c.scalar(
                text("SELECT sections FROM art_texts WHERE scope_id=:s AND work_id=:w AND id=:t"),
                {"s": scope, "w": work["id"], "t": r.text_id},
            )
            if sections is None:
                raise ValueError("literature.text_not_found")
            after = {
                **(before or {}),
                "id": str(r.annotation_id or uuid4()),
                "text_id": str(r.text_id),
                "section_id": r.section_id,
                "paragraph_index": r.paragraph_index,
                "text_offset": r.text_offset,
                "end_paragraph_index": (
                    r.end_paragraph_index
                    if r.end_paragraph_index is not None
                    else r.paragraph_index
                ),
                "end_offset": r.end_offset,
                "quote": annotation_quote(sections, r),
                "stale": False,
            }
        after.update(content=r.content.strip(), source=r.annotation_source, model=r.model.strip())
        if not before:
            after.update(
                created_at=datetime.now(UTC).isoformat(),
                created_by=str(actor),
                original_source=r.annotation_source,
            )
    after.update(updated_at=datetime.now(UTC).isoformat(), updated_by=str(actor))
    data["annotations"] = [after if n["id"] == after["id"] else n for n in notes]
    if not before:
        data["annotations"].append(after)
    save_data(c, scope, work, data)
    return {"before": before, "after": after}


def invalidate_annotations(
    c: Connection,
    scope: UUID,
    work: dict[str, Any],
    text_id: UUID,
    sections: list[str] | None = None,
) -> list[dict[str, Any]]:
    data = dict(work["data"])
    notes = data.get("annotations", [])
    updated = [
        {**n, "stale": True}
        if n["text_id"] == str(text_id) and (sections is None or n["section_id"] in sections)
        else n
        for n in notes
    ]
    if updated != notes:
        data["annotations"] = updated
        save_data(c, scope, work, data)
    return [n for n in updated if not n.get("deleted")]
