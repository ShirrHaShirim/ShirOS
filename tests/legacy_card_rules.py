"""Locate knowledge cards which directly define a term or assert the requested property."""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any

_ASSERTION = re.compile(
    r"^:::(definition|theorem|lemma|proposition|corollary|claim|axiom)\b[^\n]*\n"
    r"(.*?)^:::[ \t]*\r?$",
    re.MULTILINE | re.DOTALL | re.ASCII,
)
_ASSERTION_KINDS = {"theorem", "lemma", "proposition", "corollary", "claim", "axiom"}
_EUCLIDEAN = re.compile(r"欧(?:氏|几里得)(?:整)?环")
_POLYNOMIAL = re.compile(r"[A-Z]\[[xXyYzZtT]\]")
_RING_SYMBOL = re.compile(
    r"(?:在)?(?:系数)?环([A-Z])(?:上|中)[,:]?(?:记号|符号)?"
    r"(\1\[[xXyYzZtT]\])(?:表示什么|代表什么|是什么意思|是什么)$"
)
_CHAIN = re.compile(
    r"理想(?:的|满足)?(?:升链条件|升链终止条件|上升链条件|acc)|noether(?:ian)?(?:环)?|诺[瑟特]环",
    re.I,
)
_MODAL = r"(?:(?:总|都|必然|一定|必定|均|必|总归|究竟|到底))*"
_PREDICATE = r"(?:是|为|等于|整除|满足|具有|蕴含|推出|构成)"
_QUANTIFIER = r"(?:(?:所有的?|一切|每一?个|每种|任意(?:的|一个)?|任一|任何))?"
_PROPERTY_QUERY = re.compile(
    r"(.+?)(?:" + _MODAL + r"(?:是|为|属于)(?:什么|哪种(?:结构|类型)?|哪一类)"
    r"|有什么(?:性质|特征)|整除(?:谁的维数|什么)|表示什么)$"
)
_APPLICATION = re.compile(
    r"(.+?)(?:上)?(?:能干(?:嘛|什么)|能做什么|有(?:什么|哪些)(?:用|用途|应用)|可以做什么)$"
)
_MULTIPLICATION = re.compile(
    r"(.+?)[,，](?:其|它的|这种结构的)?乘法(?:一定|必然|是否|总是|是否一定)*(?:可)?交换(?:吗|么)?$"
)
_DEFINITION_PREFIX = re.compile(r"(?:什么是|何为|何谓|what\s+is\s+)(.+)$", re.I)
_DEFINITION_SUFFIX = re.compile(r"(.+?)(?:是什么意思|的定义是什么|的定义|指什么)$")
_DECLARATION = re.compile(r"(?:记作|记为|记成|记号为|写作|写为)")


def _clean(value: str) -> str:
    return re.sub(r"[\s$`]", "", unicodedata.normalize("NFKC", value)).replace("**", "")


def _canonical(value: str) -> str:
    value = re.sub(r"(?:所含)?元素(?:的)?(?:个数|数目|数量)(?:是|为)?有限的", "有限", _clean(value))
    return _EUCLIDEAN.sub("欧几里得整环", value)


def _has_polynomial_implication(value: str, *, question: bool) -> bool:
    # Require the Noetherian premise before the polynomial construction and its
    # persistence afterwards. Reverse implications and bare co-occurrence differ.
    place = re.search(_POLYNOMIAL.pattern + r"|多项式环", value)
    if not place:
        return False
    before, after = value[: place.start()], value[place.end() :]
    # Accept shorthand only in a ring-to-polynomial-ring question. Other
    # posets (e.g. principal ideals) can have ACC without being Noetherian.
    if question and "环" in before:
        if re.search(r"主理想|素理想|极大理想|子环|子模|子群|左理想|右理想|降链|dcc", value, re.I):
            return False
        shorthand = r"(?<![A-Za-z0-9])ACC(?![A-Za-z0-9])"
        if not _CHAIN.search(before):
            before = re.sub(shorthand, "理想ACC", before, flags=re.I)
        if not _CHAIN.search(after):
            after = re.sub(shorthand, "理想ACC", after, flags=re.I)
    if not _CHAIN.search(before) or re.search(
        r"不满足|不是|非诺[特瑟]|非noether|若非|反例", before, re.I
    ):
        return False
    if question:
        if re.search(
            r"系数|举例|反例|为什么不能|不满足|下降链|dcc|充要|唯一分解|主理想", after, re.I
        ):
            return False
        remainder = _CHAIN.sub("P", after).lstrip(",:")
        auxiliary = r"(?:则|它|也|亦|还|仍然|仍|可|是否|总|一定|必|均|为|是|满足|含幺)"
        return bool(
            re.fullmatch(
                auxiliary + r"*P(?:的?吗|么)?|" + auxiliary + r"+(?:如此|成立|吗|么)", remainder
            )
        )
    conclusion = re.split(r"[。；;\n]", after, maxsplit=1)[0]
    return bool(
        re.match(r"(?:也是|亦为|仍为|为|是|仍是|满足|也满足)(?:含幺)?", conclusion)
        and _CHAIN.search(conclusion)
    )


@dataclass(frozen=True)
class _Intent:
    mode: str
    subject: str = ""
    titles: tuple[str, ...] = ()
    conclusion: str = ""


def _intent(query: str) -> _Intent | None:
    text = unicodedata.normalize("NFKC", query).strip().rstrip("?。! ").strip()
    text = re.sub(r"^(?:请问[ ,，]*)?(?:(?:在)?(?:抽象代数|环论)(?:里|中)[ ,，]*)?", "", text)
    compact = _clean(text)
    ring_symbol = _RING_SYMBOL.fullmatch(compact)
    if ring_symbol:
        return _Intent("polynomial", ring_symbol[2], ("多项式环",))
    if _has_polynomial_implication(compact, question=True):
        return _Intent("inheritance")
    app = _APPLICATION.fullmatch(compact)
    if app and _EUCLIDEAN.fullmatch(app[1]):
        return _Intent("applications", "欧几里得整环", ("欧几里得整环",))
    definition = _DEFINITION_PREFIX.fullmatch(text) or _DEFINITION_SUFFIX.fullmatch(compact)
    property_q = _PROPERTY_QUERY.fullmatch(compact)
    multiplication = _MULTIPLICATION.fullmatch(compact)
    if not (definition or property_q or multiplication):
        return None
    subject = _canonical((definition or property_q or multiplication)[1])
    subject = re.sub(r"^(?:任意一个|一切|每一个|任何一个|一个|任意|所有的?)", "", subject)
    if not 1 < len(subject) <= 40:
        return None
    if _POLYNOMIAL.fullmatch(subject):
        return _Intent("polynomial", subject, ("多项式环",))
    # Keep punctuation in symbol identity; R(x), R[[x]], and R[x] are distinct.
    if not re.fullmatch(r"[\w\u3400-\u9fff]+", subject):
        return None
    if definition:
        return _Intent("definition", subject, (subject,))
    if property_q and compact[property_q.end(1) :] in {"是什么", "表示什么"}:
        return _Intent("identity", subject, (subject,))
    return _Intent("property", subject, conclusion="交换" if multiplication else "")


def lookup_titles(query: str) -> tuple[str, ...]:
    """Return only exact candidate names; a fresh visible card must still support the answer."""
    intent = _intent(query)
    return intent.titles if intent else ()


def _score(row: Any, intent: _Intent, assertion: re.Pattern[str]) -> tuple[int, int]:
    title = _canonical(row.title)
    exact_title = title.split("(", 1)[0].casefold() == intent.subject.casefold()
    best = (0, 0)
    for section in _ASSERTION.finditer(row.body):
        kind, content = section.groups()
        offset = section.start(2)
        statement = _canonical(content)
        score = 0
        if intent.mode == "inheritance":
            if kind in _ASSERTION_KINDS and _has_polynomial_implication(statement, question=False):
                score = 4
        elif intent.mode == "polynomial":
            if kind == "definition" and ("多项式环" in title or "多项式环" in statement):
                symbols = [statement[m.end() :] for m in _DECLARATION.finditer(statement)]
                if any(s.startswith(intent.subject) for s in symbols):
                    score = 5
                elif (
                    title.split("(", 1)[0] in {"多项式环", "一元多项式环"}
                    and any(_POLYNOMIAL.match(s) for s in symbols)
                    and "不定元" in statement
                ):
                    score = 4
        elif kind == "definition" and exact_title and intent.mode != "property":
            score = 6 if intent.mode != "applications" else 3
        elif intent.mode in {"identity", "property", "applications"} and kind in _ASSERTION_KINDS:
            # Compare entire subjects, not titles of proper subobjects ("X 的中心").
            clauses = [title, *(_canonical(c) for c in re.split(r"[。；;\n]", content))]
            for clause in clauses:
                match = assertion.match(clause)
                if match and clause[match.end() :].startswith(intent.conclusion):
                    score = 5
                    break
            if not score and intent.mode == "applications" and intent.subject in title:
                score = 2
        if score > best[0]:
            best = (score, offset)
    if (
        best[0] == 0
        and intent.mode == "applications"
        and intent.subject in title
        and row.kind == "concept"
    ):
        return (1, 0)
    return best


def direct_answers(query: str, rows: Iterable[Any]) -> tuple[list[tuple[Any, int]], bool]:
    """Score validated, current knowledge rows. Ties retain the caller's order."""
    intent = _intent(query)
    if not intent:
        return [], False
    assertion = re.compile("^" + _QUANTIFIER + re.escape(intent.subject) + _MODAL + _PREDICATE)
    hits = []
    for row in rows:
        if row.source != "knowledge":
            continue
        strength, offset = _score(row, intent, assertion)
        if strength:
            hits.append((strength, row, offset))
    hits.sort(key=lambda hit: -hit[0])
    focus = (intent.mode == "polynomial" and bool(hits)) or (
        intent.mode == "applications" and {3, 5} <= {hit[0] for hit in hits}
    )
    return [(row, offset) for _, row, offset in hits], focus
