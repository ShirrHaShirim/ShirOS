"""The batch pipeline must not confuse two works that differ only by ordinal."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import batch_pipeline as bp  # noqa: E402


def test_work_numbers_reads_the_genre_ordinal() -> None:
    assert bp.work_numbers("Symphony no. 4 in F minor, op. 36") == {"symphony": {"4"}}
    assert bp.work_numbers("Piano Sonata No. 2 in G minor, Op. 22") == {"sonata": {"2"}}
    assert bp.work_numbers("Goldberg Variations, BWV 988") == {}


def test_number_conflict_only_when_both_titles_name_the_genre() -> None:
    assert bp.number_conflict(
        "Symphony no. 4 in F minor, op. 36", "Symphony No. 5 in E minor, Op. 64"
    )
    assert not bp.number_conflict(
        "Symphony no. 4 in F minor, op. 36", 'Symphony No. 4 in F minor, Op. 36 "Pathétique"'
    )
    # No ordinal on one side: the fuzzy comparison decides.
    assert not bp.number_conflict("Symphony no. 4", "Symphony in F minor")


def test_match_work_prefers_the_same_ordinal() -> None:
    works = [
        {"id": "five", "title": "Symphony No. 5 in E minor, Op. 64", "aliases": []},
        {"id": "four", "title": 'Symphony No. 4 in F minor, Op. 36 "Pathétique"', "aliases": []},
    ]
    match = bp.match_work("Symphony no. 4 in F minor, op. 36: I. Andante sostenuto", works)
    assert match is not None
    assert match["id"] == "four"


def test_ordinal_alone_decides_when_it_is_unambiguous() -> None:
    works = [
        {"id": "six", "title": "Piano Sonata no. 6 in A major, op. 82", "aliases": []},
        {"id": "seven", "title": "Piano Sonata no. 7 in B-flat major, op. 83", "aliases": []},
    ]
    match = bp.match_work("Piano Sonata no. 7, op. 83: I. Allegro inquieto", works)
    assert match is not None
    assert match["id"] == "seven"


def test_ambiguous_ordinal_is_not_guessed() -> None:
    works = [
        {"id": "piano", "title": "Piano Sonata no. 4 in F-sharp major, op. 30", "aliases": []},
        {"id": "violin", "title": "Violin Sonata no. 4 in C minor, op. 45", "aliases": []},
    ]
    assert bp.match_work("Sonata no. 4: I. Andante", works) is None


def test_ordinal_does_not_cross_instruments() -> None:
    works = [
        {"id": "piano", "title": "Piano Sonata no. 2 in D minor, op. 14", "aliases": []},
        {"id": "violin", "title": "Sonata for Violin and Piano no. 1 in F minor, op. 80",
         "aliases": []},
    ]
    assert bp.match_work("Violin Sonata No. 2 in D Major, Op. 94bis: I. Moderato", works) is None


def test_german_work_titles_fold_to_the_local_english_form() -> None:
    works = [
        {"id": "one", "title": "Symphony No. 1 in C minor, Op. 68", "aliases": []},
        {"id": "two", "title": "Symphony No. 2 in D major, Op. 73", "aliases": []},
    ]
    match = bp.match_work("Sinfonie Nr. 1 c-Moll, op. 68: I. Un poco sostenuto", works)
    assert match is not None
    assert match["id"] == "one"
    assert bp.norm_title("Sinfonie Nr. 1 c-Moll") == "symphony 1 c minor"
    # A name that merely contains the letters must not be folded.
    assert bp.norm_title("Duruflé") == "durufle"

