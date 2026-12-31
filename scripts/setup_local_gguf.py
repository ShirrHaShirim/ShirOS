"""Check or provision ShirOS from offline archives and explicitly supplied local GGUFs."""

import argparse
import hashlib
import shutil
import tempfile
from pathlib import Path
from zipfile import ZipFile

from shiros.local_gguf import (
    BASE_MODEL,
    MODELS,
    NAMES,
    PROJECTOR,
    PROJECTOR_SHA,
    RETRIEVER,
    RUNTIME_BUILD,
    checked_asset,
    inference_dir,
    locations,
    model_dir,
)

PACKAGES = {
    "llama-b13368-bin-win-cuda-12.4-x64.zip": (
        "3295675782a69300436556f588fc56c3"
        "bd09200c6c9a259aca1114c0bcd56654"
    ),
    "cudart-llama-bin-win-cuda-12.4-x64.zip": (
        "8c79a9b226de4b3cacfd1f83d24f962d"
        "0773be79f1e7b75c6af4ded7e32ae1d6"
    ),
}


def verify(path: Path, expected: str) -> None:
    with path.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != expected:
            raise ValueError(f"SHA-256 mismatch for {path.name}")


def provision_runtime(archives: Path) -> None:
    runtime = inference_dir() / RUNTIME_BUILD
    target = runtime / "bin"
    runtime.mkdir(exist_ok=True, parents=True)
    for name, digest in PACKAGES.items():
        verify(archives / name, digest)
    # Check in place on reruns. Never overwrite another build or a running server.
    with tempfile.TemporaryDirectory(dir=runtime) as tmp:
        dest = Path(tmp) / "bin"
        dest.mkdir()
        for name in PACKAGES:
            with ZipFile(archives / name) as archive:
                for item in archive.infolist():
                    leaf = item.filename
                    if Path(leaf).name != leaf or not (
                        leaf.endswith(".dll")
                        or leaf == "llama-server.exe"
                        or leaf.startswith("LICENSE")
                    ):
                        continue
                    with archive.open(item) as f:
                        if target.exists():
                            verify(target / leaf, hashlib.file_digest(f, "sha256").hexdigest())
                        else:
                            with (dest / leaf).open("xb") as out:
                                shutil.copyfileobj(f, out, 1024 * 1024)
        if not target.exists():
            if not (dest / "llama-server.exe").is_file():
                raise ValueError("server missing from archives")
            dest.rename(target)
    print("Verified", target)


def import_weight(source: Path, filename: str, digest: str, copy: bool) -> None:
    target = model_dir() / filename
    if target.exists():
        checked_asset(filename, digest)
        return
    verify(source, digest)
    target.parent.mkdir(exist_ok=True, parents=True)
    if copy:
        with tempfile.TemporaryDirectory(dir=target.parent) as tmp:
            dest = Path(tmp) / filename
            shutil.copyfile(source, dest)
            verify(dest, digest)
            if target.exists():
                raise FileExistsError(target)
            dest.rename(target)
    else:
        target.hardlink_to(source)
    checked_asset(filename, digest)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--archives", type=Path, help="Directory containing both pinned runtime ZIPs"
    )
    parser.add_argument("--base", type=Path)
    parser.add_argument("--retriever", type=Path)
    parser.add_argument("--projector", type=Path)
    parser.add_argument("--copy", action="store_true", help="Copy instead of same-volume hardlinks")
    args = parser.parse_args()
    if args.archives:
        provision_runtime(args.archives)
    for source, filename, digest in [
        (args.base, NAMES[BASE_MODEL], MODELS[BASE_MODEL]),
        (args.retriever, NAMES[RETRIEVER], MODELS[RETRIEVER]),
        (args.projector, PROJECTOR, PROJECTOR_SHA),
    ]:
        if source:
            import_weight(source, filename, digest, args.copy)
    for model in MODELS:
        binary, weights = locations(model)
        print("Available", binary, "verified", weights)
    print("Verified", checked_asset(PROJECTOR, PROJECTOR_SHA))


if __name__ == "__main__":
    main()
