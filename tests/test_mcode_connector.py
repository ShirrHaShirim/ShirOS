"""The connector adapter never lets a remote name or a search term reach a shell."""

import json
import subprocess

import pytest

from shiros.adapters.connectors.mcode import ConnectorError, McodeConnector


class _Recorder:
    """Stand in for subprocess.run and capture what the adapter tried to run."""

    def __init__(self, payload: object) -> None:
        self.payload = payload
        self.calls: list[list[str]] = []
        self.arguments: list[object] = []

    def __call__(
        self, command: list[str], **kwargs: object
    ) -> subprocess.CompletedProcess[str]:
        self.calls.append(list(command))
        for index, item in enumerate(command):
            if item == "--args-file":
                with open(command[index + 1], encoding="utf-8") as handle:
                    self.arguments.append(json.load(handle))
        return subprocess.CompletedProcess(command, 0, json.dumps(self.payload), "")


def test_tool_name_must_match_the_catalog_pattern(monkeypatch: pytest.MonkeyPatch) -> None:
    connector = McodeConnector()
    for hostile in ["a&b", "tool;rm", "tool name", "tool\nx", "../tool", ""]:
        with pytest.raises(ConnectorError, match="connector.invalid_request"):
            connector.tool(hostile)
        with pytest.raises(ConnectorError, match="connector.invalid_request"):
            connector.call(hostile, {})


def test_keyword_loses_command_syntax(monkeypatch: pytest.MonkeyPatch) -> None:
    recorder = _Recorder({"tools": [], "partial": False, "provider_failures": []})
    monkeypatch.setattr(subprocess, "run", recorder)
    monkeypatch.setattr("shiros.adapters.connectors.mcode.shutil.which", lambda _: "mcode-tools")

    connector = McodeConnector()
    connector.tools("image & rm -rf")

    keyword = recorder.calls[0][recorder.calls[0].index("--keyword") + 1]
    assert "&" not in keyword
    assert "rm" in keyword


def test_call_writes_arguments_to_a_file(monkeypatch: pytest.MonkeyPatch) -> None:
    recorder = _Recorder({"ok": True})
    monkeypatch.setattr(subprocess, "run", recorder)
    monkeypatch.setattr("shiros.adapters.connectors.mcode.shutil.which", lambda _: "mcode-tools")

    connector = McodeConnector()
    result = connector.call("connector__matrix__generate_image", {"prompt": "a"})

    assert result == {"ok": True}
    command = recorder.calls[0]
    assert "--args-file" in command
    assert "--args" not in command
    assert recorder.arguments == [{"prompt": "a"}]


def test_missing_executable_is_reported(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("shiros.adapters.connectors.mcode.shutil.which", lambda _: None)
    with pytest.raises(ConnectorError, match="connector.unavailable"):
        McodeConnector().tools()


def test_failed_call_never_reveals_output(monkeypatch: pytest.MonkeyPatch) -> None:
    def _fail(command: list[str], **kwargs: object) -> subprocess.CompletedProcess[str]:
        return subprocess.CompletedProcess(command, 1, "", "token=secret-value")

    monkeypatch.setattr(subprocess, "run", _fail)
    monkeypatch.setattr("shiros.adapters.connectors.mcode.shutil.which", lambda _: "mcode-tools")

    with pytest.raises(ConnectorError) as failure:
        McodeConnector().tools()
    assert str(failure.value) == "connector.failed"
    assert "secret" not in str(failure.value)
