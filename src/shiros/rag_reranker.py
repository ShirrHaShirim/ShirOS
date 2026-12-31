"""Optional local cross-encoder for scoring multilingual question/passage pairs."""

from __future__ import annotations

import os
from functools import cache
from pathlib import Path
from threading import Lock
from typing import TYPE_CHECKING

from shiros.rag_model import RagModelUnavailable, matches_digest

if TYPE_CHECKING:
    import onnxruntime as ort  # type: ignore[import-untyped]
    from tokenizers import Tokenizer

REPOSITORY = "cross-encoder/mmarco-mMiniLMv2-L12-H384-v1"
REVISION = "1427fd652930e4ba29e8149678df786c240d8825"
WEIGHTS = "onnx/model_quint8_avx2.onnx"
ASSETS = {
    WEIGHTS: "6c2513767fb63d008a4377bef7a7a3555433d9436342bb53e35a3a72ffc52d4b",
    "tokenizer.json": "62c24cdc13d4c9952d63718d6c9fa4c287974249e16b7ade6d5a85e7bbb75626",
}
_INIT_LOCK = Lock()


def model_dir() -> Path:
    if override := os.environ.get("SHIROS_RAG_RERANKER_DIR"):
        return Path(override).expanduser().resolve()
    root = Path(__file__).resolve().parents[2]
    if not (root / "pyproject.toml").exists():
        root = Path.cwd()
    return root / ".local" / "models" / f"mmarco-minilm-{REVISION[:8]}"


@cache
def _load(path: Path) -> tuple[Tokenizer, ort.InferenceSession]:
    for filename, digest in ASSETS.items():
        if not matches_digest(path / Path(filename).name, digest):
            raise RagModelUnavailable("rag.reranker_unavailable: run setup_rag_model.py --reranker")
    import onnxruntime as ort
    from tokenizers import Tokenizer

    tokenizer = Tokenizer.from_file(str(path / "tokenizer.json"))
    tokenizer.no_padding()
    tokenizer.enable_truncation(max_length=384)
    options = ort.SessionOptions()
    options.intra_op_num_threads = min(4, os.cpu_count() or 1)
    options.inter_op_num_threads = 1
    options.add_session_config_entry("session.intra_op.allow_spinning", "0")
    ort.disable_telemetry_events()
    options.enable_cpu_mem_arena=False
    session = ort.InferenceSession(
        str(path / Path(WEIGHTS).name), options, providers=["CPUExecutionProvider"]
    )
    return tokenizer, session


def score_pairs(query: str, texts: list[str]) -> list[float]:
    """Return one raw relevance logit per passage, keeping the caller's order."""
    if not texts:
        return []
    try:
        with _INIT_LOCK:
            tokenizer, session = _load(model_dir())
    except RagModelUnavailable:
        raise
    except Exception as exc:
        raise RagModelUnavailable("rag.reranker_unavailable") from exc

    import numpy as np

    pairs = tokenizer.encode_batch([(query, passage) for passage in texts])
    order = sorted(range(len(pairs)), key=lambda idx: len(pairs[idx].ids))
    scores = np.empty(len(texts), dtype=np.float32)
    # This checkpoint uses the XLM-R padding token at index 1. Sort by length
    # to avoid padding a batch of short definitions to the length of a proof.
    for offset in range(0, len(order), 8):
        batch = order[offset : offset + 8]
        width = len(pairs[batch[-1]].ids)
        ids = np.full((len(batch), width), 1, dtype=np.int64)
        mask = np.zeros_like(ids)
        for row, idx in enumerate(batch):
            tokens = pairs[idx].ids
            ids[row, : len(tokens)] = tokens
            mask[row, : len(tokens)] = 1
        try:
            (logits,) = session.run(["logits"], {"input_ids": ids, "attention_mask": mask})
        except Exception as exc:
            raise RagModelUnavailable("rag.reranker_failed") from exc
        scores[batch] = logits.reshape(-1)
    if not np.isfinite(scores).all():
        raise RagModelUnavailable("rag.invalid_reranker_scores")
    return [float(value) for value in scores]

