"""Release invariants for the installed services, web shell and Windows launcher."""

import tomllib
from pathlib import Path
from xml.etree import ElementTree

from shiros import __version__
from shiros.apps.api import create_app

ROOT = Path(__file__).resolve().parents[1]


def test_release_version_matches_project_and_lock() -> None:
    project = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf8"))["project"]
    lock = tomllib.loads((ROOT / "uv.lock").read_text(encoding="utf8"))
    versions = [p["version"] for p in lock["package"] if p["name"] == project["name"]]
    assert versions == [project["version"]]
    assert create_app().version == __version__ == project["version"]


def test_version_visible_in_browser_and_windows_manifest() -> None:
    page = (ROOT / "src/shiros/apps/web/index.html").read_text(encoding="utf8")
    assert f'name="shiros-version" content="{__version__}"' in page
    assert f'class="principal">v{__version__}</span>' in page
    identity = ElementTree.parse(ROOT / "desktop/native/app.manifest").find("{*}assemblyIdentity")
    assert identity is not None and identity.get("version") == f"{__version__}.0"
