"""Local-only specialist rewrites, using the trained and pinned GGUF directly."""

import json
import re
import threading
import unicodedata

import httpx

from shiros.local_gguf import RETRIEVER as LOCAL_MODEL
from shiros.local_gguf import structured

SYSTEM = """你是 ShirOS 的资料检索助手。把问题补写成一条独立、简明的中文检索式。
保留原有假设、对象、关系、比较方向和排除条件。可以补充可靠的术语。
原样保留专名的拼写、重音、编号、版本、数量和公式。只输出包含 query 字符串的 JSON 对象。
不要回答或证明问题，无法可靠补充时 query 留空。"""

_SLOT = threading.BoundedSemaphore(1)
_QUEUE = threading.BoundedSemaphore(3)
_WAIT_SECONDS = 35.0
_CARD_CODE = re.compile(r"[A-Za-z][A-Za-z0-9_-]{0,15}[ \t]+\d+(?:\.\d+)+")
_HAN = re.compile(r"[\u3400-\u9fff]")
_LATIN_TOKEN = re.compile(r"[A-Za-zÀ-ÖØ-öø-ɏ0-9]+(?:[._-][A-Za-zÀ-ÖØ-öø-ɏ0-9]+)*")
# Apply to generated prose only. The caller always searches the original input.
_DECLINE = re.compile(
    r"^(?:(?:很?抱歉|对不起|不好意思)[\s，,。！!]*"
    r")?(?:我(?:暂时)?(?:无法|不能|没法|不便)(?:为[您你])?"
    r"(?:提供|帮[助你您]|回答|协助|处理|执行|搜索|检索)|我拒绝(?:回答|协助|处理))"
    r"|^(?:(?:i(?:['’]m| am) )?sorry[\s,.!]*|unfortunately[, ]+)?"
    r"(?:i (?:cannot|can['’]t|am unable to)|i['’]m unable to) "
    r"(?:help|assist|answer|comply|provide|process|fulfill?|search)\b",
    re.IGNORECASE,
)
_OUTPUT = {
    "type": "object",
    "properties": {"query": {"type": "string", "minLength": 0, "maxLength": 384}},
    "required": ["query"],
    "additionalProperties": False,
}


class GemmaUnavailable(RuntimeError):
    """The local model could not supply a usable retrieval query."""


def _useful_supplement(query: str, value: str) -> bool:
    if not value or value.casefold().rstrip("?？") == query.casefold().rstrip("?？"):
        return False
    if _DECLINE.match(value):
        return False
    if _HAN.search(query):
        # A Latin name in Chinese prose (e.g. König) or an ID should survive a rewrite.
        original_terms = _LATIN_TOKEN.findall(unicodedata.normalize("NFC", query))
        required = {
            term
            for term in original_terms
            if len(term) > 1
            and (
                term[0].isupper()
                or (any(c.isalpha() for c in term) and any(c.isdigit() for c in term))
            )
        }
        supplied = set(_LATIN_TOKEN.findall(unicodedata.normalize("NFC", value)))
        if not required.issubset(supplied):
            return False
    return True


def expand_query(query: str) -> str | None:
    """Return a supplemental search query. The original question remains authoritative."""
    query = query.strip()
    if len(query) > 4000:
        raise GemmaUnavailable("rag.gemma_query_too_long")
    if not query or _CARD_CODE.fullmatch(query):
        return None
    # A cancelled browser fetch can still be finishing inference. Allow two
    # pending searches to wait through a cold start without unbounded queuing.
    if not _QUEUE.acquire(blocking=False):
        raise GemmaUnavailable("rag.gemma_busy")
    try:
        return _expand_serial(query)
    finally:
        _QUEUE.release()


def _expand_serial(query: str) -> str | None:
    if not _SLOT.acquire(timeout=_WAIT_SECONDS):
        raise GemmaUnavailable("rag.gemma_busy")
    try:
        content = structured(
            LOCAL_MODEL, SYSTEM, query, _OUTPUT, window=4096, output=192, timeout=_WAIT_SECONDS
        )
        parsed = json.loads(content)
    except (TimeoutError, httpx.TimeoutException) as exc:
        raise GemmaUnavailable("rag.gemma_timeout") from exc
    except (httpx.HTTPError, RuntimeError, OSError, ValueError, RecursionError, TypeError) as exc:
        raise GemmaUnavailable("rag.gemma_unavailable") from exc
    finally:
        _SLOT.release()
    if not isinstance(parsed, dict) or set(parsed) != {"query"}:
        raise GemmaUnavailable("rag.gemma_invalid_response")
    value = parsed["query"]
    if not isinstance(value, str):
        raise GemmaUnavailable("rag.gemma_invalid_response")
    value = value.strip()
    if (
        len(value) == 1
        or len(value) > 384
        or any(unicodedata.category(char) in {"Cc", "Cf", "Cs", "Zl", "Zp"} for char in value)
    ):
        raise GemmaUnavailable("rag.gemma_invalid_response")
    return value if _useful_supplement(query, value) else None
