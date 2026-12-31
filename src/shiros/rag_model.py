"""Local CPU encoder for the pinned multilingual E5 checkpoint used by passage retrieval."""

from __future__ import annotations

import hashlib
import os
from collections.abc import Sequence
from functools import cache
from pathlib import Path
from threading import Lock
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    import onnxruntime as ort  # type: ignore[import-untyped]
    from tokenizers import Tokenizer

REPOSITORY = "Xenova/multilingual-e5-small"
REVISION = "761b726dd34fb83930e26aab4e9ac3899aa1fa78"
MODEL_ID = f"{REPOSITORY}@{REVISION}/q8-mean-v1"
DIMENSIONS = 384
# SHA-256 digests from the pinned repository's Git LFS pointers.
ASSETS = {
    "onnx/model_quantized.onnx": "f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193",
    "tokenizer.json": "0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39",
}
_INIT_LOCK = Lock()


class RagModelUnavailable(RuntimeError):
    """The local encoder could not be loaded."""


def model_dir() -> Path:
    if override := os.environ.get("SHIROS_RAG_MODEL_DIR"):
        return Path(override).expanduser().resolve()
    root = Path(__file__).resolve().parents[2]
    if not (root / "pyproject.toml").exists():
        root = Path.cwd()
    return root / ".local" / "models" / f"multilingual-e5-small-{REVISION[:8]}"


def matches_digest(path: Path, expected: str) -> bool:
    if not path.is_file():
        return False
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest() == expected


@cache
def _load(path: Path) -> tuple[Tokenizer, ort.InferenceSession]:
    try:
        import onnxruntime as ort
        from tokenizers import Tokenizer
    except (ImportError, OSError) as error:
        raise RagModelUnavailable(
            "rag.runtime_unavailable: install project dependencies"
        ) from error
    for filename, digest in ASSETS.items():
        if not matches_digest(path / Path(filename).name, digest):
            raise RagModelUnavailable(
                "rag.model_unavailable: run python scripts/setup_rag_model.py"
            )
    tokenizer = Tokenizer.from_file(str(path / "tokenizer.json"))
    tokenizer.no_padding()
    tokenizer.no_truncation()
    options = ort.SessionOptions()
    options.intra_op_num_threads = min(4, os.cpu_count() or 1)
    options.inter_op_num_threads = 1
    options.add_session_config_entry("session.intra_op.allow_spinning", "0")
    ort.disable_telemetry_events()
    options.enable_cpu_mem_arena=False
    session = ort.InferenceSession(
        str(path / "model_quantized.onnx"), options, providers=["CPUExecutionProvider"]
    )
    return tokenizer, session


def _encode(texts: Sequence[str], prefix: str) -> list[list[float]]:
    if not texts:
        return []
    try:
        with _INIT_LOCK:
            tokenizer, session = _load(model_dir())
    except RagModelUnavailable:
        raise
    except Exception as error:
        raise RagModelUnavailable(
            "rag.runtime_unavailable: local encoder failed to load"
        ) from error
    import numpy as np
    from onnxruntime.capi.onnxruntime_pybind11_state import (  # type: ignore[import-untyped]
        EngineError,
        EPFail,
        Fail,
        RuntimeException,
    )

    # XLM-R wraps a single sequence in <s> and </s>. Repeat the E5 retrieval
    # prefix on overflow windows so all tokens contribute to the final vector.
    bos, eos = tokenizer.token_to_id("<s>"), tokenizer.token_to_id("</s>")
    pad = tokenizer.token_to_id("<pad>")
    if bos is None or eos is None or pad is None:
        raise RagModelUnavailable("rag.invalid_tokenizer")
    prefix_ids = tokenizer.encode(prefix, add_special_tokens=False).ids
    capacity = 512 - len(prefix_ids) - 2
    windows: list[tuple[int, list[int], int]] = []
    for idx, encoded in enumerate(tokenizer.encode_batch(list(texts), add_special_tokens=False)):
        tokens = encoded.ids
        for start in range(0, max(1, len(tokens)), capacity):
            chunk = tokens[start : start + capacity]
            windows.append((idx, [bos, *prefix_ids, *chunk, eos], max(1, len(chunk))))
    windows.sort(key=lambda window: len(window[1]))
    pooled = np.zeros((len(texts), DIMENSIONS), dtype=np.float32)
    for start in range(0, len(windows), 12):
        batch = windows[start : start + 12]
        width = len(batch[-1][1])
        ids = np.full((len(batch), width), pad, dtype=np.int64)
        mask = np.zeros_like(ids)
        for row, (_, seq, _) in enumerate(batch):
            ids[row, : len(seq)] = seq
            mask[row, : len(seq)] = 1
        try:
            (hidden,) = session.run(
                ["last_hidden_state"],
                {"input_ids": ids, "attention_mask": mask, "token_type_ids": np.zeros_like(ids)},
            )
        except (EPFail, EngineError, Fail, RuntimeException) as error:
            raise RagModelUnavailable("rag.encoder_failed") from error
        for row, (idx, seq, weight) in enumerate(batch):
            vector = hidden[row, : len(seq)].mean(axis=0)
            pooled[idx] += weight * vector / np.linalg.norm(vector)
    norms = np.linalg.norm(pooled, axis=1, keepdims=True)
    if not np.isfinite(norms).all() or np.any(norms == 0):
        raise RagModelUnavailable("rag.invalid_embedding")
    return [list(map(float, row)) for row in pooled / norms]


def encode_passages(texts: list[str]) -> list[list[float]]:
    return _encode(texts, "passage:")


def encode_query(text: str) -> list[float]:
    return _encode([text], "query:")[0]
