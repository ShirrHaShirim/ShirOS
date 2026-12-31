"""Install or verify the pinned local models for ShirOS passage retrieval."""

import argparse
import os
import shutil
import tempfile
from pathlib import Path
from urllib.request import urlopen

from shiros import rag_model, rag_reranker


def install(root: Path, repo: str, revision: str, assets: dict[str, str], *, check: bool) -> None:
    root.mkdir(parents=True, exist_ok=True)
    for filename, digest in assets.items():
        target = root / Path(filename).name
        if rag_model.matches_digest(target, digest):
            print(f"Verified {target}")
            continue
        if check:
            raise SystemExit(f"Missing or invalid model file: {target}")
        url = f"https://huggingface.co/{repo}/resolve/{revision}/{filename}?download=true"
        with tempfile.NamedTemporaryFile(dir=root, delete=False) as out:
            tmp = Path(out.name)
        try:
            with urlopen(url, timeout=120) as response, tmp.open("wb") as out_file:
                shutil.copyfileobj(response, out_file, length=1 << 20)
            if not rag_model.matches_digest(tmp, digest):
                raise SystemExit(f"Downloaded file failed SHA-256 verification: {filename}")
            os.replace(tmp, target)
            print(f"Installed {target}")
        finally:
            tmp.unlink(missing_ok=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Verify files without network I/O")
    parser.add_argument(
        "--reranker", action="store_true", help="Also prepare the optional deep-search reranker"
    )
    args = parser.parse_args()
    models = [rag_model, rag_reranker] if args.reranker else [rag_model]
    for model in models:
        install(model.model_dir(), model.REPOSITORY, model.REVISION, model.ASSETS, check=args.check)


if __name__ == "__main__":
    main()

