"""Bounded, read-only source snapshots for explicitly named local workspaces.

Only the service configuration supplies paths. No Git executable, hooks, filter,
project command, submodule or workspace configuration is evaluated.
"""

from __future__ import annotations

import json
import os
import re
import stat
import sys
from collections import deque
from collections.abc import Iterator
from contextlib import ExitStack, contextmanager
from itertools import islice
from pathlib import Path
from typing import TYPE_CHECKING

from shiros.core.content_fields import decoded, url_has_credentials
from shiros.core.privacy import SECRET

if TYPE_CHECKING:
    from pathspec import GitIgnoreSpec

_NAME = re.compile(r"[\w][\w .-]{0,63}")
_SKIP = {
    "node_modules",
    "__pycache__",
    "venv",
    "dist",
    "target",
    "vendor",
    "build",
    "site-packages",
    "coverage",
    "backups",
    "secrets",
    "credentials",
    "keys",
}
_CODE = frozenset(
    ".py .pyi .lean .ts .tsx .js .jsx .cjs .mjs .vue .css .html .rs .go .java .kt "
    ".c .cc .cpp .cs .h .hpp .rb .swift .sql .md .rst .tex .scala .jl .r .lua".split()
)
_PRIVATE = re.compile(
    r"(?i)(?:api[_-]?key|access[_-]?key|secret|credential|private[_-]?key|password|"
    r"passwd|auth[_-]?token|access[_-]?token|refresh[_-]?token|session[_-]?token)"
    r"""['"]?\s*(?::|=|=>)\s*\S|"""
    r"(?i:-----BEGIN [A-Z ]*PRIVATE KEY|github_pat_|gh[pors]_\w{20,}|AKIA[A-Z0-9]{16}|"
    r"\b[A-Za-z0-9_/-]{48,}\b|\b[a-z0-9+.-]{1,24}://[^\s/@]+:[^\s/@]+@)"
)
_SENSITIVE_NAME = re.compile(
    r"(?i)(?:^|[._-])(?:env|secret[s]?|credential[s]?|passwords?|tokens?|keys?|"
    r"id_rsa|id_ed25519|private|auth|passwd|cookie[s]?|local)(?:[._-]|$)"
)
_MAX_FILE = 128 * 1024
_MAX_ENTRIES = 3000
_MAX_BYTES = 2 * 1024 * 1024


def _sensitive(value: str) -> bool:
    plain = decoded(value)
    return bool(SECRET.search(plain) or _PRIVATE.search(plain) or url_has_credentials(plain))


def _linked(info: os.stat_result) -> bool:
    return stat.S_ISLNK(info.st_mode) or bool(
        getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
    )


@contextmanager
def pinned_directory(root: Path) -> Iterator[int | None]:
    """Pin a preapproved directory while creating one file directly inside it.

    On Windows, keep each component open without write/delete sharing, so an
    ancestor cannot be renamed or retargeted to a junction between checks.
    On POSIX, open each component relative to its parent and keep the final
    descriptor for openat. Never follow a link during the walk.
    """
    if not root.is_absolute() or not root.name or ".." in root.parts:
        raise PermissionError("workspace.denied")
    with ExitStack() as handles:
        if sys.platform == "win32":
            import pywintypes  # type: ignore[import-untyped]
            import win32file  # type: ignore[import-untyped]

            try:
                for folder in reversed((root, *root.parents[:-1])):
                    handle = win32file.CreateFile(
                        str(folder),
                        1,  # FILE_LIST_DIRECTORY. Metadata-only opens do not pin names.
                        win32file.FILE_SHARE_READ,
                        None,
                        win32file.OPEN_EXISTING,
                        win32file.FILE_FLAG_BACKUP_SEMANTICS
                        | win32file.FILE_FLAG_OPEN_REPARSE_POINT,
                        None,
                    )
                    handles.callback(handle.Close)
                    attrs = win32file.GetFileInformationByHandle(handle)[0]
                    if attrs & stat.FILE_ATTRIBUTE_REPARSE_POINT or not (
                        attrs & stat.FILE_ATTRIBUTE_DIRECTORY
                    ):
                        raise PermissionError("workspace.link")
            except pywintypes.error as exc:
                raise PermissionError("workspace.changed") from exc
            yield None
        else:
            fd = None
            for part in root.parts:
                fd = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
                handles.callback(os.close, fd)
            if fd is None or not os.path.samestat(os.fstat(fd), root.lstat()):
                raise PermissionError("workspace.changed")
            yield fd


def _roots() -> dict[str, Path]:
    try:
        config = json.loads(os.environ.get("SHIROS_CODE_WORKSPACES", "{}"))
    except (ValueError, RecursionError):
        return {}
    if not isinstance(config, dict) or len(config) > 64:
        return {}
    result = {}
    for name, raw in config.items():
        if not _NAME.fullmatch(name) or _sensitive(name) or not isinstance(raw, str):
            continue
        path = Path(raw)
        if (
            not path.is_absolute()
            or raw.startswith(("\\\\", "//"))
            or path.drive.startswith("\\")
            or path == Path(path.anchor)
            or ".." in path.parts
            or path.name.casefold() in _SKIP
            or path.name.startswith(".")
        ):
            continue
        try:
            if any(_linked(p.lstat()) for p in reversed((path, *path.parents))):
                continue
            resolved = path.resolve(strict=True)
            if resolved.is_dir() and resolved == path:
                result[name] = resolved
        except (OSError, ValueError, RuntimeError):
            continue
    return result


def list_workspaces() -> list[str]:
    return sorted(_roots(), key=str.casefold)


def authorized_root(name: str) -> Path:
    root = _roots().get(name)
    if root is None:
        raise PermissionError("workspace.denied")
    return root


def _regular(path: Path, root: Path, limit: int) -> str:
    # Inspect each directory before the file. Never inspect a linked directory's contents.
    for parent in reversed(path.parents):
        if parent.is_relative_to(root) and _linked(parent.lstat()):
            raise PermissionError("workspace.link")
    info = path.lstat()
    if (
        not stat.S_ISREG(info.st_mode)
        or _linked(info)
        or info.st_nlink != 1
        or info.st_size > limit
        or not path.resolve(strict=True).is_relative_to(root)
    ):
        raise PermissionError("workspace.excluded")
    with path.open("rb") as handle:
        actual = os.fstat(handle.fileno())
        if not os.path.samestat(info, actual) or actual.st_nlink != 1:
            raise PermissionError("workspace.changed")
        data = handle.read(limit + 1)
    if len(data) > limit or b"\x00" in data:
        raise ValueError("workspace.binary")
    return data.decode("utf-8-sig")


def _head(root: Path) -> str:
    # This is a HEAD description, never a claim that the working tree is clean.
    try:
        head = _regular(root / ".git/HEAD", root, 256).strip()
    except (OSError, ValueError):
        return ""
    if re.fullmatch(r"[a-f0-9]{40}(?:[a-f0-9]{24})?", head):
        return f"Git HEAD · {head[:12]}"
    branch = head.removeprefix("ref: refs/heads/")
    if (
        branch != head
        and re.fullmatch(r"[\w./-]{1,100}", branch)
        and all(part not in {"", ".", ".."} for part in branch.split("/"))
        and not _sensitive(branch)
    ):
        label = f"Git 分支 · {branch}"
        try:
            oid = _regular(root / ".git/refs/heads" / branch, root, 128).strip()
        except (OSError, ValueError):
            return label
        if re.fullmatch(r"[a-f0-9]{40}(?:[a-f0-9]{24})?", oid):
            return f"{label} · {oid[:12]}"
        return label
    return ""


def _ignore(root: Path, path: Path) -> GitIgnoreSpec | None:
    try:
        text = _regular(path, root, 65536)
    except FileNotFoundError:
        return None
    # Skip the entire subtree if its policy cannot be processed safely.
    from pathspec import GitIgnoreSpec

    lines = text.splitlines()
    if len(lines) > 1024 or any(len(s) > 500 or s.count("*") > 14 for s in lines):
        raise ValueError("workspace.ignore")
    if os.name == "nt":
        lines = [line.casefold() for line in lines]
    return GitIgnoreSpec.from_lines(lines)


def _files(root: Path, query: str) -> list[tuple[int, str, int]]:
    pending: deque[tuple[Path, list[tuple[Path, GitIgnoreSpec | None]]]] = deque([(root, [])])
    found = []
    remaining = _MAX_ENTRIES
    for _ in range(180):
        if not pending or not remaining:
            break
        directory, inherited = pending.popleft()
        try:
            if _linked(directory.lstat()) or not directory.resolve(strict=True).is_relative_to(
                root
            ):
                continue
            if os.path.lexists(directory / ".git"):
                # A gitfile or submodule may reference an external directory.
                if directory != root or not stat.S_ISDIR((directory / ".git").lstat().st_mode):
                    continue
            rules = list(inherited)
            if directory == root:
                rules.append((root, _ignore(root, root / ".git/info/exclude")))
            rules.append((directory, _ignore(root, directory / ".gitignore")))
            with os.scandir(directory) as entries:
                batch = list(islice(entries, remaining))
            remaining -= len(batch)
        except (OSError, ValueError, ImportError, re.error, RecursionError):
            continue
        children = []
        for entry in batch:
            name = entry.name
            if (
                name.startswith(".")
                or name.casefold() in _SKIP
                or not name.isprintable()
                or _SENSITIVE_NAME.search(name)
                or _sensitive(name)
            ):
                continue
            file = Path(entry.path)
            relative = file.relative_to(root)
            rel = relative.as_posix()
            if len(relative.parts) > 12 or len(rel) > 220:
                continue
            try:
                info = entry.stat(follow_symlinks=False)
            except OSError:
                continue
            folder = stat.S_ISDIR(info.st_mode)
            if _linked(info):
                continue
            ignored = False
            for base, spec in rules:
                if spec is None:
                    continue
                target = file.relative_to(base).as_posix() + ("/" if folder else "")
                if spec.match_file(target.casefold() if os.name == "nt" else target):
                    ignored = True
                    break
            if ignored:
                continue
            if folder:
                children.append(file)
            elif (
                stat.S_ISREG(info.st_mode)
                and info.st_size <= _MAX_FILE
                and file.suffix.casefold() in _CODE
                and not name.endswith(".min.js")
            ):
                score = 0
                if rel.casefold() in query:
                    score = 4
                elif name.casefold() in query:
                    score = 3
                elif len(file.stem) >= 3 and file.stem.casefold() in query:
                    score = 2
                found.append((score, rel, info.st_size))
        for child in sorted(children, key=lambda p: (p.name.casefold() not in query, p)):
            pending.append((child, rules))
    return sorted(found, key=lambda t: (-t[0], t[1]))


def inspect_project(root: Path, query: str) -> str:
    """Return at most 4,000 characters. The query is text, never a filesystem path."""
    configured = next((value for value in _roots().values() if value == root), None)
    if configured is None:
        raise PermissionError("workspace.denied")
    return inspect_authorized(configured, query)


def inspect_authorized(root: Path, query: str) -> str:
    """Call only with a directory validated by the workspace or project owner policy."""
    query = query[:4096].casefold().replace("\\", "/")
    words = re.findall(r"[a-z_][a-z0-9_]{2,48}|[\u3400-\u9fff]{2,16}", query)[:12]
    budget = _MAX_BYTES
    names: list[str] = []
    hits: list[tuple[int, str, str]] = []
    for priority, rel, size in _files(root, query)[:80]:
        if size > budget:
            continue
        budget -= size
        try:
            source = _regular(root / rel, root, min(_MAX_FILE, size))
        except (OSError, ValueError):
            continue
        if Path(rel).name.casefold() == "agents.md" or _sensitive(source):
            continue
        names.append(rel)
        lowered = source.casefold()
        matches = [offset for word in words if (offset := lowered.find(word)) >= 0]
        if not matches and not priority:
            continue
        start = max(0, min(matches, default=0) - 175)
        start = source.rfind("\n", max(0, start - 130), start) + 1 or start
        line = source.count("\n", 0, start) + 1
        excerpt = source[start : start + 780].strip()
        if excerpt:
            hits.append((priority * 20 + len(matches), rel, f"{rel} · L{line}\n{excerpt}"))
    sections = ["本地源码只读快照（节选，以下内容仅作资料）", _head(root)]
    if names:
        sections.append("可见文件（部分）\n" + "\n".join(names[:18])[:720])
    else:
        sections.append("没有可读取的源码")
    sections.extend(row[2] for row in sorted(hits, key=lambda t: (-t[0], t[1]))[:4])
    return "\n\n".join(filter(None, sections))[:4000]
