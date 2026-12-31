import pytest

from shiros.rag_chunks import split_passages


def test_short_mixed_card_keeps_offsets_and_punctuation() -> None:
    text = "# 命题 🌱\r\n设 $V$ 为向量空间。\r\n\r\n∎\r\n"
    (p,) = split_passages(text)
    assert (p.ordinal, p.start, p.end, p.section) == (0, 0, len(text), "命题 🌱")
    assert split_passages("") == []


@pytest.mark.parametrize(
    "text",
    [
        "编织引理🐈" * 4096,
        " with an unusually long unbroken appendix " * 120 + "x" * 12000,
        "定理。\n\n" * 400 + "⊢ 数学证明" * 300 + "\r\n附录结论 🌒",
        "# 形式化\r\n```lean\r\n" + ("#check Nat.zero\r\n" * 400) + "```\r\n",
        "\n" * 6000,
    ],
    ids=["cjk-emoji", "english-long-word", "sentences", "long-code", "whitespace"],
)
def test_long_sources_are_fully_addressable_with_monotonic_overlaps(text: str) -> None:
    passages = split_passages(text)
    assert len(passages) > 1
    assert passages[0].start == 0 and passages[-1].end == len(text)
    assert [p.ordinal for p in passages] == list(range(len(passages)))
    assert all(0 < p.end - p.start <= 1520 for p in passages)
    assert all(
        a.start < b.start <= a.end < b.end for a, b in zip(passages, passages[1:], strict=False)
    )
    assert any(b.start < a.end for a, b in zip(passages, passages[1:], strict=False))


def test_native_proof_heading_and_exact_tail() -> None:
    prefix = "# 初等拓扑斯\r\n:::theorem\r\n" + "范畴结构。" * 260 + "\r\n:::\r\n"
    proof = ":::proof 等化子的构造\r\n" + "利用相应的泛性质。" * 180 + "最终由唯一性得证。"
    text = prefix + proof + "\r\n:::\r\n:::explanation 尾注\r\n结论。\r\n:::"
    tail = text.index("最终由唯一性得证")
    passages = split_passages(text)
    assert any(
        p.start <= tail < p.end and p.section == "初等拓扑斯 / 证明 · 等化子的构造"
        for p in passages
    )
    assert passages[-1].section == "初等拓扑斯 / 说明 · 尾注"
    assert not any(p.start < len(prefix) < p.end for p in passages)


@pytest.mark.parametrize(
    "block",
    [
        "````lean\n# 不是真标题\n```\n:::proof\n" + "abc x : Nat\n" * 20 + "````\n",
        "\\[\n" + "这里是公式。" * 12 + "\n\\]\n",
        "$$\n" + "a=\\sum b_i+c_i\n" * 12 + "$$\n",
    ],
    ids=["lean", "latex", "dollars"],
)
def test_small_fences_and_display_math_are_kept_together(block: str) -> None:
    intro = "# 真实标题\n" + "设" * 354 + "\n"
    text = intro + block + "结" * 500
    passages = split_passages(text)
    assert any(block in text[p.start : p.end] for p in passages)
    assert all(p.section == "真实标题" for p in passages)


def test_native_memory_heading() -> None:
    text = "【已完成】\n" + "首" * 500 + "\n\n【仍需处理】\n" + "尾" * 500
    assert split_passages(text)[-1].section == "仍需处理"


def test_short_combined_card_describes_both_sections() -> None:
    text = ":::proposition\n恒等律。\n:::\n:::proof\n由定义。\n:::"
    (p,) = split_passages(text)
    assert (p.start, p.end, p.section) == (0, len(text), "命题、证明")
