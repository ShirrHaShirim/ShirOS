"""The alternate entry point uses the same owner session as the ordinary workbench."""

import json
import runpy
import sys
import webbrowser
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlsplit

import pytest

from shiros import browser_session

ROOT = Path(__file__).resolve().parents[1]


def test_start_shirlean_preserves_the_default_and_reuses_a_running_host(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    token = "x" * 43
    port = 15893
    (tmp_path / "session.json").write_text(
        json.dumps({"port": port, "token": token}), encoding="utf-8"
    )
    monkeypatch.setattr(browser_session, "SESSION_ROOT", tmp_path)
    monkeypatch.chdir(ROOT)
    urls: list[str] = []

    def capture(url: str) -> bool:
        urls.append(url)
        return True

    script = ROOT / "scripts/launch_workbench.py"
    monkeypatch.setattr(sys, "argv", [str(script), "--shirlean"])
    monkeypatch.setattr(webbrowser, "open", capture)
    with (
        patch("urllib.request.urlopen") as health,
        patch("subprocess.run") as maintenance,
        patch("subprocess.Popen") as process,
    ):
        health.return_value.__enter__.return_value.read.return_value = (
            b'{"service":"ShirOS Workbench"}'
        )
        browser_session.open_session()
        runpy.run_path(str(script), run_name="__main__")
        maintenance.assert_not_called()
        process.assert_not_called()
    assert len(urls) == 2
    home, studio = map(urlsplit, urls)
    assert home.netloc == studio.netloc == f"127.0.0.1:{port}"
    assert home.query == ""
    assert studio.query == "view=kb&tab=shirlean"
    assert home.fragment == studio.fragment == "token=" + token
    captured = capsys.readouterr()
    assert token not in captured.out + captured.err
    assert "scripts\\launch_workbench.py --shirlean" in (ROOT / "Start-ShirLean.cmd").read_text()
