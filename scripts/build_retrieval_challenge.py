"""Make a private, reproducible local holdout from real objects and graph edges.

The sampled questions contain material from this library. Keep them on this machine.
"""

import argparse
import json
import re
from pathlib import Path

from sqlalchemy import text

from shiros.adapters.database.connection import make_engine
from shiros.config import Settings
from shiros.identity import LocalIdentity
from shiros.rag_domains import allowed, bind, projection
from shiros.review_workflow import ReviewWorkflow


def build(engine, scope, seed, blocked):
    cases = []

    def add(family, targets, q, sources):
        ids = [str(i) for i in targets]
        if set(ids) & blocked:
            return False
        cases.append(dict(group=family, split="blind", query=q, sources=sources, targets=ids))
        blocked.update(ids)
        return True

    with engine.connect() as c:
        for source, table, role, a, b, label, instruction in (
            (
                "music",
                "music_relations",
                "role='work' AND l.kind='recording' AND r.kind='work'",
                "subject_id",
                "object_id",
                "recording-work",
                "录音《{}》对应哪一部作品？",
            ),
            (
                "knowledge",
                "kb_relations",
                "relation_type='depends_on'",
                "source_entry_id",
                "target_entry_id",
                "prerequisite",
                "知识卡《{}》列出的依赖条目是什么？",
            ),
        ):
            live = (
                "SELECT id,title,kind FROM music_objects WHERE scope_id=:scope AND NOT archived"
                if source == "music"
                else projection(source)
            )
            statement = f"""WITH docs AS NOT MATERIALIZED ({live}), links AS (
              SELECT l.id AS origin,l.title AS title, r.id AS target,
                count(*) OVER(PARTITION BY l.id) AS choices
              FROM {table} rel JOIN docs l ON rel.{a}=l.id JOIN docs r ON rel.{b}=r.id
              WHERE rel.scope_id=:scope AND {role} AND length(l.title) BETWEEN 6 AND 64)
              SELECT * FROM links WHERE choices=1 ORDER BY md5(origin::text || :seed) LIMIT 80"""
            for row in c.execute(text(statement), bind(scope, source, seed=seed)):
                if str(row.origin) in blocked:
                    continue
                if add(label, [row.target], instruction.format(row.title), [source]):
                    blocked.add(str(row.origin))
                    break
        query = text(f"""SELECT * FROM ({projection("file")}) d
            WHERE length(body)>15000 ORDER BY md5(id::text || :seed) LIMIT 10""")
        for row in c.execute(query, bind(scope, "file", seed=seed)):
            if not allowed("file", row):
                continue
            s = len(row.body) // 2
            phrases = re.finditer(
                r"[\w\u3400-\u9fff ,，。！？、（）·-]{16,48}", row.body[s : s + 1500]
            )
            q = next((m[0].strip() for m in phrases if row.body.count(m[0].strip()) == 1), None)
            if q and add("middle-of-document", [row.id], q, ["file"]):
                break
        pair = []
        for source in ("art", "knowledge"):
            for row in c.execute(
                text(f"""SELECT * FROM ({projection(source)}) d
                WHERE length(title) BETWEEN 12 AND 45 ORDER BY md5(id::text || :seed) LIMIT 24"""),
                bind(scope, source, seed=seed),
            ):
                if str(row.id) not in blocked and allowed(source, row):
                    pair.append(row)
                    break
        if len(pair) == 2:
            add(
                "two-libraries",
                [r.id for r in pair],
                f"分别查找《{pair[0].title}》和《{pair[1].title}》的原始条目。",
                ["knowledge", "art"],
            )
    return cases


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    parser.add_argument("--seed", required=True)
    parser.add_argument("--exclude", type=Path, nargs="*", default=[])
    args = parser.parse_args()
    blocked = {
        target
        for path in args.exclude
        for line in path.read_text("utf8").splitlines()
        if line.strip()
        for target in json.loads(line)["targets"]
    }
    engine = make_engine(Settings().database_url())
    identity = LocalIdentity(engine)
    scope = identity.bootstrap()
    with engine.connect() as c:
        ReviewWorkflow(engine, identity, Path(".local/inbox"))._actor(c, scope, "read")
    cases = build(engine, scope, args.seed, blocked)
    with args.output.open("x", encoding="utf8") as out:
        for case in cases:
            print(json.dumps(case, ensure_ascii=False), file=out)
    print("Groups:", [c["group"] for c in cases])


if __name__ == "__main__":
    main()
