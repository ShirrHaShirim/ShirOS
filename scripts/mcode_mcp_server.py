"""Launch the ShirOS connector MCP host from any working directory.

The host publishes host-managed connector tools over stdio. Diagnostics never
contaminate protocol stdout.
"""

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def run() -> None:
    os.chdir(ROOT)
    sys.path.insert(0, str(ROOT / "src"))
    from shiros.adapters.mcp.connector_server import create_connector_server

    create_connector_server().run(transport="stdio")


if __name__ == "__main__":
    run()
