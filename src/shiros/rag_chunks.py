"""Split the original source into addressable, overlapping passages for retrieval."""

import re
from array import array
from bisect import bisect_left, bisect_right
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Passage:
    ordinal: int
    start: int
    end: int
    section: str


# Approximate embedding length in quarter-token units. Leave room for the model's
# passage prefix, title, and heading. Chinese and mathematical symbols cost more
# per character than English prose. Excerpts always use raw Python string offsets.
_CAPACITY = 4 * 380
_OVERLAP = 4 * 52
_HEADING = re.compile(r"^ {0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$")
_FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})(.*)$")
_ENV = re.compile(r"^ {0,3}:::([a-zA-Z_-]+)(?:[ \t]+(.*))?$")
_MEMORY_HEADING = re.compile(r"^【([^】\n]{1,80})】[：:]?$")
_ENV_NAMES = {
    "axiom": "公理",
    "claim": "声张",
    "conjecture": "猜想",
    "convention": "约定",
    "corollary": "推论",
    "counterexample": "反例",
    "definition": "定义",
    "example": "例",
    "explanation": "说明",
    "lemma": "引理",
    "note": "注",
    "proof": "证明",
    "proposition": "命题",
    "remark": "注记",
    "theorem": "定理",
    "warning": "注意",
}
_BREAKS = (
    re.compile(r"\n(?:[ \t]*\r?\n)+"),
    re.compile(r"\n|[。！？；]|[.!?;](?=\s)"),
    re.compile(r"\s+"),
)


def _cost(char: str) -> int:
    if char.isascii():
        if char.isspace():
            return 1
        return 2 if char.isalpha() else 3
    return 4 if ord(char) <= 0xFFFF else 6


def _outline(text: str) -> tuple[list[tuple[int, str]], list[tuple[int, int]]]:
    """Locate heading paths and fenced regions. Headings inside literals are data."""
    sections = [(0, "")]
    literals: list[tuple[int, int]] = []
    headings: list[tuple[int, str]] = []
    offset = 0
    opening = 0
    closing = ""
    active_env = ""

    def add_section(position: int, suffix: str = "") -> None:
        path = " / ".join([name for _, name in headings] + ([suffix] if suffix else []))
        previous = sections[-1][0]
        intervening = text[previous:position].strip()
        if not intervening or _HEADING.fullmatch(intervening):
            sections[-1] = (previous, path)
        else:
            sections.append((position, path))

    for line in text.splitlines(keepends=True):
        end = offset + len(line)
        value = line.rstrip("\r\n")
        stripped = value.strip()
        fence = _FENCE.match(value)
        if closing:
            if (closing in {"$$", r"\]"} and stripped.endswith(closing)) or (
                fence and fence[1].startswith(closing) and not fence[2].strip()
            ):
                literals.append((opening, end))
                closing = ""
        elif fence:
            opening, closing = offset, fence[1]
        elif stripped.startswith(("$$", r"\[")):
            delimiter = "$$" if stripped.startswith("$$") else r"\]"
            if stripped[2:].rstrip().endswith(delimiter):
                literals.append((offset, end))
            else:
                opening, closing = offset, delimiter
        elif heading := _HEADING.match(value):
            level, label = len(heading[1]), heading[2].strip()[:120]
            while headings and headings[-1][0] >= level:
                headings.pop()
            headings.append((level, label))
            add_section(offset, active_env)
        elif env := _ENV.fullmatch(value):
            name = _ENV_NAMES.get(env[1].lower(), env[1])
            title = (env[2] or "").strip()[:120]
            active_env = f"{name} · {title}" if title else name
            add_section(offset, active_env)
        elif active_env and stripped == ":::":
            active_env = ""
            add_section(end)
        elif label_line := _MEMORY_HEADING.fullmatch(stripped):
            headings = [(1, label_line[1])]
            add_section(offset)
        offset = end
    if closing:
        literals.append((opening, len(text)))
    if len(sections) > 1 and not text[sections[-1][0] :].strip():
        sections.pop()
    # Keep Markdown tables contiguous when they fit in one embedding window.
    for table in re.finditer(r"(?m)^(?:[^\n]*\|[^\n]*(?:\n|$)){2,}", text):
        if re.search(r"(?m)^\s*\|?\s*:?-{3,}:?\s*\|", table[0]) and not any(
            lo < table.end() and table.start() < hi for lo, hi in literals
        ):
            literals.append(table.span())
    literals.sort()
    return sections, literals


def split_passages(text: str) -> list[Passage]:
    if not text:
        return []
    sections, literals = _outline(text)
    costs = array("Q", [0])
    for char in text:
        costs.append(costs[-1] + _cost(char))
    if costs[-1] <= _CAPACITY:
        label = sections[0][1]
        if len(sections) > 1:
            names = dict.fromkeys(path.split(" / ")[-1] for _, path in sections if path)
            label = "、".join(names)
        return [Passage(0, 0, len(text), label)]

    literal_starts = [start for start, _ in literals]
    literal_starts_set = set(literal_starts)

    def containing(cut: int) -> tuple[int, int] | None:
        index = bisect_left(literal_starts, cut) - 1
        return literals[index] if index >= 0 and cut < literals[index][1] else None

    passages: list[Passage] = []
    sections.append((len(text), ""))
    for (start, section), (stop, _) in zip(sections, sections[1:], strict=False):
        while start < stop:
            limit = bisect_right(costs, costs[start] + _CAPACITY, start + 1, stop + 1) - 1
            end = limit
            if end < stop:
                # Prefer natural breaks in the final 40% of the window.
                tail = bisect_left(costs, costs[start] + _CAPACITY * 3 // 5, start + 1, limit)
                for pattern in _BREAKS:
                    breaks = list(pattern.finditer(text, tail, limit))
                    if breaks:
                        end = breaks[-1].end()
                        break
                # Keep a complete Lean block or displayed formula together if it fits.
                literal = containing(end)
                if literal and costs[literal[1]] - costs[literal[0]] <= _CAPACITY:
                    left, right = literal
                    end = right if right <= limit else max(start + 1, left)
            passages.append(Passage(len(passages), start, end, section))
            if end == stop:
                break
            overlap = bisect_left(costs, costs[end] - _OVERLAP, start + 1, end)
            literal = containing(overlap)
            if literal and costs[literal[1]] - costs[literal[0]] <= _CAPACITY:
                overlap = min(end, literal[1])
            # Tiny prefixes before a fenced block must yield to the entire block.
            start = end if end in literal_starts_set else overlap
    return passages
