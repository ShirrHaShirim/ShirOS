from dataclasses import dataclass

import pytest

from legacy_card_rules import direct_answers, lookup_titles


@dataclass
class Card:
    title: str
    body: str
    kind: str
    source: str = "knowledge"


def card(title, statement, kind):
    return Card(title, f":::{kind}\n{statement}\n:::\n", kind)


def titles(query, rows):
    answers, focused = direct_answers(query, rows)
    return [row.title for row, offset in answers], focused


POLYNOMIAL = card("多项式环", "令 x 为不定元，这种多项式环记作 $R[x]$。", "definition")
INHERITANCE = card(
    "多项式扩张中的链条件", "若 R 为含幺 Noether 环，则 R[x] 为含幺 Noether 环。", "theorem"
)
EUCLIDEAN = card("欧几里得整环", "带欧几里得函数的整环。", "definition")
EUCLIDEAN_RESULT = card("欧几里得整环是主理想整环", "每个欧氏整环均为 PID。", "proposition")


@pytest.mark.parametrize(
    "query", ["什么是R[x]？", "什么是 R [ t ]？", "在环 A 上，符号 A[t] 表示什么？"]
)
def test_polynomial_definition(query):
    assert lookup_titles(query) == ("多项式环",)
    assert titles(query, [INHERITANCE, POLYNOMIAL]) == (["多项式环"], True)
    assert titles(query, [INHERITANCE]) == ([], False)


@pytest.mark.parametrize(
    "query",
    [
        "什么是 R(x)？",
        "什么是 R[[x]]？",
        "什么是 A[i]？",
        "什么是 a[x]？",
        "Python 里的数组 R[x] 是什么？",
        "在环 A 上，符号 B[t] 表示什么？",
        "R[x] 的所有极大理想是什么？",
        "什么时候能在含幺交换环上做首一多项式的带余除法？",
    ],
)
def test_not_a_polynomial_definition(query):
    assert titles(query, [POLYNOMIAL, INHERITANCE])[0] == []


def test_uses_asserted_subject_and_returns_statement_position():
    theorem = card("结构定理", "一切有限除环必为交换环，从而必为有限域。", "theorem")
    theorem.body = "引言\n\n" + theorem.body
    ancillary = card("有限除环的中心是有限域", "设 R 为有限除环。", "lemma")
    ancillary.body += ":::proof\n每个有限除环必为域。\n:::"
    center = card("有限除环的中心化子维数整除除环维数", "设 R 为有限除环。", "lemma")
    rows = [ancillary, center, theorem]
    found, focused = direct_answers("有限除环总是什么？", rows)
    assert found == [(theorem, theorem.body.index("一切"))]
    assert not focused
    assert titles("任意一个有限除环一定是什么？", rows)[0] == [theorem.title]
    assert titles("一个元素个数有限的除环，其乘法一定交换吗？", rows)[0] == [theorem.title]
    assert titles("有限除环的中心总是什么？", rows)[0] == [ancillary.title]
    assert titles("有限除环的中心化子维数整除谁的维数？", rows)[0] == [center.title]
    assert titles("有限环总是什么？", rows)[0] == []


def test_focus_only_when_domain_application_is_supported():
    space = card("欧氏空间", "欧氏空间的几何。", "definition")
    rows = [EUCLIDEAN, space, EUCLIDEAN_RESULT]
    assert lookup_titles("欧氏环上能干嘛？") == (EUCLIDEAN.title,)
    assert titles("欧氏环上能干嘛？", rows) == ([EUCLIDEAN_RESULT.title, EUCLIDEAN.title], True)
    assert titles("欧几里得整环有哪些用途？", [EUCLIDEAN]) == ([EUCLIDEAN.title], False)
    assert titles("什么是欧氏空间？", rows) == ([space.title], False)


def test_transfer_requires_forward_premise_and_conclusion():
    rows = [POLYNOMIAL, INHERITANCE]
    assert titles("满足ACC的环R的R[x]是否是ACC", rows)[0] == [INHERITANCE.title]
    assert titles("环 R 满足 acc，R[x] 是否仍满足 ACC？", rows)[0] == [INHERITANCE.title]
    assert titles("满足主理想ACC的环R的R[x]是否是ACC", rows)[0] == []
    assert titles("满足ACC的环R的R[x]是否是DCC", rows)[0] == []
    assert titles("满足ACC的环R[x]能推出R满足ACC吗", rows)[0] == []
    assert titles("满足理想ACC的环R的R[x]总是理想ACC的吗？", rows)[0] == [INHERITANCE.title]
    assert titles("Noether 环的多项式环是否仍满足理想升链条件？", rows)[0] == [INHERITANCE.title]
    assert titles("R[x] 是 Noether 环能推出 R 是 Noether 环吗？", rows)[0] == []
    assert titles("R 不是 Noether 环，R[x] 仍是 Noether 环吗？", rows)[0] == []
    assert titles("Noether 环的多项式环一定是主理想环吗？", rows)[0] == []


def test_ties_keep_existing_order_and_memory_is_excluded():
    a = card("结论乙", "所有这种多边形均为正方形。", "corollary")
    b = card("结论甲", "这种多边形是正方形。", "lemma")
    memory = Card(a.title, a.body, a.kind, "memory")
    assert titles("这种多边形一定是什么？", [a, memory, b])[0] == [a.title, b.title]


def test_classification_request_does_not_boost_generic_definition():
    term = card("有限除环", "一个有限的除环。", "definition")
    consequence = card("结构断言", "一切有限除环必为交换环。", "theorem")
    assert titles("有限除环总是什么？", [term, consequence])[0] == [consequence.title]
    assert lookup_titles("有限除环总是什么？") == ()
    assert titles("有限除环是什么？", [consequence, term])[0][0] == term.title
    assert lookup_titles("什么是 R[x]*？") == ()
