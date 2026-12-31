"""Local read-only retrieval evaluation. Outputs metrics, ranks and execution details, no passages."""

import argparse
import hashlib
import json
import math
import statistics
import subprocess
import sys
import time
from pathlib import Path
from uuid import UUID

from shiros.adapters.database.connection import make_engine
from shiros.ai_models import Runtime
from shiros.ai_models import Settings as Models
from shiros.config import Settings
from shiros.unified_search import combined

STRATEGIES = {
    "keyword": "keyword",
    "dense": "semantic",
    "hybrid": "light",
    "rerank": "medium",
    "rewrite": "deep",
    "multi": "deep",
    "hyde": "deep",
    "gemma": "deep",
    "external": "deep",
    "full": "deep",
    "no_rules": "deep",
    "research": "research",
}


def validate(cases):
    assignments = {}
    for row in cases:
        if row["split"] not in {"dev", "validation", "blind"}:
            raise ValueError("unknown split")
        for key in ["family:" + row["group"], *row["targets"]]:
            if assignments.setdefault(key, row["split"]) != row["split"]:
                raise ValueError("cross-split leakage")
    return cases


def metrics(ids, targets, k=5):
    relevant = set(targets)
    found = [i for i, item in enumerate(ids[:k], 1) if item in relevant]
    dcg = sum(1 / math.log2(i + 1) for i in found)
    ideal = sum(1 / math.log2(i + 2) for i in range(min(k, len(relevant))))
    return {
        "recall": len(found) / len(relevant) if relevant else None,
        "precision": len(found) / k if relevant else None,
        "irrelevant": 1 - len(found) / len(ids[:k]) if ids else 0,
        "mrr": (1 / found[0] if found else 0) if relevant else None,
        "ndcg": dcg / ideal if ideal else None,
        **{f"hit{i}": int(bool(found and found[0] <= i)) if relevant else None for i in (1, 3, 5)},
    }


def memory():
    if sys.platform == "win32":
        import win32api
        import win32process

        return round(
            win32process.GetProcessMemoryInfo(win32api.GetCurrentProcess())["PeakWorkingSetSize"]
            / 2**20,
            1,
        )
    import resource

    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024


def gpu():
    try:
        return int(
            subprocess.check_output(
                ["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
                stderr=subprocess.DEVNULL,
                timeout=3,
            ).splitlines()[0]
        )
    except (OSError, ValueError, IndexError, subprocess.SubprocessError):
        return None


def evaluate(engine, scope, case, method, k, settings):
    q = case["query"]
    if method == "external" and settings is None:
        return {"skipped": "external disabled"}
    runtime = Runtime(settings if method == "external" else None)
    start = time.monotonic()
    if method == "no_rules" and case.get("sources") == ["knowledge"]:
        from shiros.rag_retrieval import search

        d = search(engine, scope, q, sources=["knowledge"], mode="deep", limit=k)
        d.update(
            evidence={"status": "legacy"},
            trace={
                "plan": {"queries": d["query_expansion"].get("query")},
                "warnings": [d["warning"]] if d["warning"] else [],
            },
        )
    else:
        d = combined(
            engine,
            scope,
            q,
            case.get("sources", ["knowledge"]),
            STRATEGIES[method],
            history=case.get("history", ""),
            limit=max(k, 5),
            strategy=method,
            runtime=runtime,
            filters=case.get("filters"),
        )
    elapsed = round((time.monotonic() - start) * 1000)
    hits = d["results"]
    keys = [r["id"] for r in hits]
    scores = metrics(keys, case["targets"], k)
    scores.update(
        ms=elapsed,
        peak_mb=memory(),
        gpu_used_mb=gpu(),
        warnings=d["trace"]["warnings"],
        relevant_ranks=[i for i, v in enumerate(keys, 1) if v in case["targets"]],
        expanded=method not in {"rerank", "keyword", "dense", "hybrid", "hyde"}
        and bool(d["trace"]["plan"]["queries"]),
        status=d["evidence"]["status"],
        tokens=None
        if method in ("gemma", "no_rules")
        or any(c.get("input") is None or c.get("output") is None for c in runtime.calls)
        else sum(c["input"] + c["output"] for c in runtime.calls),
        cost=sum(c["cost"] for c in runtime.calls)
        if all(c["cost"] is not None for c in runtime.calls)
        else None,
        logit=hits[0].get("rerank_score") if hits else None,
        top_relevant=bool(keys and keys[0] in case["targets"]),
    )
    return scores


def calibrate(rows):
    """Estimate a retrieval support margin, using validation labels only."""
    samples = [
        r
        for r in rows
        if r.get("split") == "validation"
        and r.get("method") == "rerank"
        and r.get("k") == 5
        and r.get("logit") is not None
        and not r.get("warnings")
    ]
    if len({r["digest"] for r in samples}) != 1:
        return None
    pos = [r["logit"] for r in samples if r["hit5"] == 1]
    neg = [r["logit"] for r in samples if r["hit5"] is None]
    if not pos or not neg or min(pos) <= max(neg):
        return None
    return dict(
        threshold=round((min(pos) + max(neg)) / 2, 5),
        positives=len(pos),
        absent=len(neg),
        skipped_misses=len(samples) - len(pos) - len(neg),
        digest=samples[0]["digest"],
    )


def summarize(rows):
    result = {}
    for name in sorted({r["method"] for r in rows}):
        samples = [r for r in rows if r["method"] == name and not r.get("skipped")]
        if not samples:
            continue
        s = {"n": len(samples)}
        for key in (
            "hit1",
            "hit3",
            "hit5",
            "mrr",
            "ndcg",
            "precision",
            "recall",
            "irrelevant",
            "ms",
            "tokens",
            "cost",
            "peak_mb",
            "gpu_used_mb",
        ):
            values = [r[key] for r in samples if r.get(key) is not None]
            s[key] = round(statistics.mean(values), 4) if values else None
        baseline = {r["i"]: r for r in rows if r["method"] == "rerank"}
        diffs = [
            r["mrr"] - baseline[r["i"]]["mrr"]
            for r in samples
            if r["expanded"] and r["i"] in baseline and r["mrr"] is not None
        ]
        s.update(
            improved=sum(v > 0 for v in diffs),
            regressed=sum(v < 0 for v in diffs),
            rewrite_effective=sum(v > 0 for v in diffs) / len(diffs) if diffs else None,
            degradations=sum(bool(r["warnings"]) for r in samples),
        )
        result[name] = s
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("cases", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--split", choices=["dev", "validation", "blind"], default="dev")
    parser.add_argument("--scope", type=UUID)
    parser.add_argument("--methods", nargs="+", choices=STRATEGIES, default=list(STRATEGIES)[:-1])
    parser.add_argument("--external-config", type=Path)
    parser.add_argument("-k", type=int, default=5, choices=range(5, 21))
    args = parser.parse_args()
    settings = (
        Models.model_validate_json(args.external_config.read_bytes())
        if args.external_config
        else None
    )
    engine = make_engine(Settings().database_url())
    from shiros.identity import LocalIdentity

    identity = LocalIdentity(engine)
    scope = args.scope or identity.bootstrap()
    from shiros.review_workflow import ReviewWorkflow

    with engine.connect() as c:
        ReviewWorkflow(engine, identity, Path(".local/inbox"))._actor(c, scope, "read")
    digest = hashlib.sha256(args.cases.read_bytes()).hexdigest()
    cases = validate(
        [json.loads(x) for x in args.cases.read_text("utf8").splitlines() if x.strip()]
    )
    rows = []
    with args.output.open("x", encoding="utf8") as out:
        for method in args.methods:
            for i, case in enumerate(cases):
                if case["split"] != args.split:
                    continue
                result = evaluate(engine, scope, case, method, args.k, settings)
                row = dict(i=i, split=args.split, method=method, digest=digest, k=args.k, **result)
                rows.append(row)
                print(json.dumps(row), file=out, flush=True)
            print(method, summarize(rows).get(method, "skipped"), flush=True)
    if args.split == "validation":
        print("validation margin", calibrate(rows))
    args.output.with_suffix(".summary.json").write_text(
        json.dumps(summarize(rows), indent=2), "utf8"
    )


if __name__ == "__main__":
    main()
