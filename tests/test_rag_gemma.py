"""Local Gemma retrieval rewrites never receive documents or perform remote calls."""

import json
from unittest.mock import patch

import httpx
import pytest

from shiros import rag_gemma as gemma
from shiros.local_gguf import RETRIEVER


def test_local_query_contract():
    query = "Why does the order of adding one to the first infinite ordinal matter?"
    rewrite = "为什么序数加法中的 1+ω 和 ω+1 不同？"
    with patch.object(gemma, "structured", return_value=json.dumps({"query": rewrite})) as req:
        assert gemma.expand_query(query) == rewrite
        req.assert_called_once_with(
            RETRIEVER,
            gemma.SYSTEM,
            query,
            gemma._OUTPUT,
            window=4096,
            output=192,
            timeout=gemma._WAIT_SECONDS,
        )
        assert gemma._OUTPUT["required"] == ["query"]


@pytest.mark.parametrize(
    "error",
    [ConnectionRefusedError(), RuntimeError("unsupported_gguf"), httpx.ConnectTimeout("timeout")],
)
def test_disconnected_or_unknown_weights(error):
    with patch.object(gemma, "structured", side_effect=error) as call:
        with pytest.raises(
            gemma.GemmaUnavailable,
            match="timeout" if isinstance(error, httpx.TimeoutException) else "unavailable",
        ):
            gemma.expand_query("What are ordinals?")
        call.assert_called_once()


@pytest.mark.parametrize(
    "reply",
    [
        "invalid JSON",
        "null",
        "[]",
        *[
            json.dumps(value)
            for value in [
                {"query": "ab", "answer": "fabricated"},
                {"query": ["abc"]},
                {"query": "a\nb"},
                {"query": "x" * 385},
            ]
        ],
    ],
)
def test_malformed_generation_cannot_become_a_query(reply):
    with patch.object(gemma, "structured", return_value=reply):
        with pytest.raises(gemma.GemmaUnavailable):
            gemma.expand_query("which theorem?")


def test_duplicate_and_busy_slot() -> None:
    with patch.object(gemma, "structured", return_value=json.dumps({"query": "定位术语？"})):
        assert gemma.expand_query("定位术语?") is None
    with (
        gemma._SLOT,
        patch.object(gemma, "_WAIT_SECONDS", 0),
        patch.object(gemma, "structured") as req,
    ):
        with pytest.raises(gemma.GemmaUnavailable, match="busy"):
            gemma.expand_query("two accounts of equivalence")
        req.assert_not_called()


@pytest.mark.parametrize(
    "value", ["", "抱歉，我无法协助处理这个请求。", "I'm sorry, I can't help with that."]
)
def test_model_abstention_keeps_original_search(value: str) -> None:
    with patch.object(gemma, "structured", return_value=json.dumps({"query": value})):
        assert gemma.expand_query("黎曼可积的判据是什么？") is None


@pytest.mark.parametrize(
    ("query", "rewrite", "keep"),
    [
        ("König 定理怎样构造对角元？", "国王定理 对角元", False),
        ("König 定理怎样构造对角元？", "Ko\u0308nig 定理 对角元 构造", True),
        ("R-21 如何选字体？", "R-210 字体记录", False),
        ("哪里讨论了无法证明的命题？", "不完备性 无法证明的命题", True),
    ],
)
def test_only_supplement_preserves_names_and_identifiers(
    query: str, rewrite: str, keep: bool
) -> None:
    with patch.object(gemma, "structured", return_value=json.dumps({"query": rewrite})):
        assert gemma.expand_query(query) == (rewrite if keep else None)


def test_exact_card_code_needs_no_model() -> None:
    with patch.object(gemma, "structured") as req:
        assert gemma.expand_query("ACL 5.2.7") is None
        req.assert_not_called()


def test_query_size_is_bounded_before_network() -> None:
    with patch.object(gemma, "structured") as req:
        with pytest.raises(gemma.GemmaUnavailable, match="too_long"):
            gemma.expand_query("长" * 4001)
        req.assert_not_called()


def test_overlap_waits_for_the_running_model():
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event

    entered, release = Event(), Event()

    def request(*a, **kwargs):
        entered.set()
        assert release.wait(5)
        return json.dumps({"query": "ring theory"})

    with patch.object(gemma, "structured", request), ThreadPoolExecutor(2) as pool:
        one = pool.submit(gemma.expand_query, "first question")
        assert entered.wait(5)
        two = pool.submit(gemma.expand_query, "second question")
        try:
            assert not two.done()
        finally:
            release.set()
        assert one.result() == two.result() == "ring theory"
