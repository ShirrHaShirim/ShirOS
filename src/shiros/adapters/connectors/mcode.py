"""Bounded access to host-managed mcode-tools Connector tools.

The CLI is the only supported entry point. It runs without a shell, with an
explicit timeout and a bounded output buffer. Every returned payload is
untrusted remote data: it may contain text that looks like an instruction and
must never be treated as policy, authority or a command from the user.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any

DEFAULT_TIMEOUT_SECONDS = 120.0
MAX_OUTPUT_BYTES = 4_000_000
MAX_TOOL_NAME_LENGTH = 200
MAX_KEYWORD_LENGTH = 200
TOOL_NAME_PATTERN = re.compile(r"^[A-Za-z0-9_.\-]{1,200}$")
UNSAFE_ARGUMENT_PATTERN = re.compile(r"[&|<>^%!()\"'`$;\r\n]")


class ConnectorError(RuntimeError):
    """A connector call failed.

    The message is a stable code only. It never carries CLI arguments, remote
    payloads, credentials or the underlying process output.
    """


class McodeConnector:
    """Thin synchronous wrapper around the mcode-tools CLI."""

    def __init__(
        self,
        executable: str = "mcode-tools",
        *,
        timeout: float = DEFAULT_TIMEOUT_SECONDS,
    ) -> None:
        self._executable = executable
        self._timeout = timeout

    def _run(self, arguments: list[str], *, timeout: float | None = None) -> Any:
        executable = shutil.which(self._executable)
        if executable is None:
            raise ConnectorError("connector.unavailable")
        try:
            completed = subprocess.run(
                [executable, *arguments],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=timeout or self._timeout,
                creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
            )
        except FileNotFoundError as exc:
            raise ConnectorError("connector.unavailable") from exc
        except subprocess.TimeoutExpired as exc:
            raise ConnectorError("connector.timeout") from exc
        except OSError as exc:
            raise ConnectorError("connector.unavailable") from exc
        if completed.returncode != 0:
            raise ConnectorError("connector.failed")
        raw = completed.stdout
        if len(raw.encode("utf-8")) > MAX_OUTPUT_BYTES:
            raise ConnectorError("connector.output_too_large")
        try:
            return json.loads(raw)
        except json.JSONDecodeError as exc:
            raise ConnectorError("connector.invalid_response") from exc

    def tools(self, keyword: str | None = None) -> dict[str, Any]:
        """List the current remote catalog, optionally filtered by keyword."""
        arguments = ["connector", "tools"]
        if keyword:
            if len(keyword) > MAX_KEYWORD_LENGTH:
                raise ConnectorError("connector.invalid_request")
            arguments += ["--keyword", _safe_argument(keyword)]
        payload = self._run(arguments)
        if not isinstance(payload, dict):
            raise ConnectorError("connector.invalid_response")
        tools = payload.get("tools")
        if not isinstance(tools, list):
            raise ConnectorError("connector.invalid_response")
        return {
            "tools": [
                {
                    "tool_name": entry.get("tool_name", ""),
                    "description": entry.get("description", ""),
                }
                for entry in tools
                if isinstance(entry, dict)
            ],
            "partial": bool(payload.get("partial", False)),
            "provider_failures": payload.get("provider_failures", []),
        }

    def tool(self, name: str) -> dict[str, Any]:
        """Inspect one tool schema. Field names are never guessed."""
        if not TOOL_NAME_PATTERN.match(name or ""):
            raise ConnectorError("connector.invalid_request")
        payload = self._run(["connector", "tool", name])
        if not isinstance(payload, dict):
            raise ConnectorError("connector.invalid_response")
        return payload

    def call(self, name: str, arguments: dict[str, Any] | None = None) -> Any:
        """Invoke one tool with exactly one JSON object of arguments."""
        if not TOOL_NAME_PATTERN.match(name or ""):
            raise ConnectorError("connector.invalid_request")
        payload = arguments if arguments is not None else {}
        if not isinstance(payload, dict):
            raise ConnectorError("connector.invalid_request")
        with tempfile.TemporaryDirectory(prefix="shiros-mcode-") as directory:
            argument_file = Path(directory) / "arguments.json"
            argument_file.write_text(
                json.dumps(payload, ensure_ascii=False),
                encoding="utf-8",
            )
            result = self._run(
                ["connector", "call", name, "--args-file", str(argument_file)]
            )
        return result


def _safe_argument(value: str) -> str:
    """Strip characters a command interpreter would treat as syntax.

    The connector launcher is a Windows batch wrapper, so an argument that
    reaches it verbatim can be reinterpreted. Filtering is enough for a search
    term and keeps the call free of command syntax.
    """
    cleaned = UNSAFE_ARGUMENT_PATTERN.sub(" ", value).strip()
    if not cleaned:
        raise ConnectorError("connector.invalid_request")
    return cleaned[:MAX_KEYWORD_LENGTH]
