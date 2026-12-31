"""Honor the workspace's explicit music-import pause before starting a batch."""

from pathlib import Path


def imports_paused() -> bool:
    return (Path(__file__).resolve().parents[1] / ".local/music-import.paused.json").exists()


def pause_message() -> str:
    return "Music imports are paused by the user (.local/music-import.paused.json)."
