"""Additional workbench windows share the local core, with per-window chrome."""

from collections.abc import Callable
from typing import Any

from shiros.desktop_settings import (
    DesktopSettings,
    drag_window,
    ensure_borderless,
    is_maximized,
    native_minimize,
    resize_window,
)


def open_secondary_window(
    *,
    port: int,
    token: str,
    language: str,
    private: bool,
    quit_desktop: Callable[[], None],
    open_workspace: Callable[[bool], None],
    set_language: Callable[[str], None],
) -> None:
    import webview

    origin = f"http://127.0.0.1:{port}"
    title = "ShirOS · Workspace" if language == "en" else "ShirOS · 我的工作台"
    if private:
        # Owner sign-in has its own credentials and uses the system title bar.
        webview.create_window("ShirOS", origin + "/private-space", width=1080, height=800)
        return

    window: Any = None
    fullscreen = False

    def full(enabled: bool) -> None:
        nonlocal fullscreen
        if fullscreen != enabled:
            window.toggle_fullscreen()
            fullscreen = enabled
        ensure_borderless(window)

    def maximize() -> None:
        if fullscreen:
            full(False)
            window.maximize()
        elif is_maximized(window):
            window.restore()
        else:
            window.maximize()
        ensure_borderless(window)

    def drag() -> None:
        if fullscreen:
            full(False)
        if is_maximized(window):
            window.restore()
        ensure_borderless(window)
        drag_window(window)

    bridge = DesktopSettings(
        origin, lambda: window.get_current_url(), lambda: False, None,
        quit_desktop, lambda: fullscreen, full,
        lambda: native_minimize(window), lambda: window.destroy(), maximize, drag,
        lambda edge: resize_window(window, edge),
        lambda: not fullscreen and not is_maximized(window),
        set_language=set_language, open_workspace=open_workspace,
    )
    # Same fragment bootstrap as the primary WebView. app.js removes
    # the fragment before routing. Never hand this address to a system browser.
    window = webview.create_window(
        title, f"{origin}/#token={token}", width=1160, height=800,
        min_size=(900, 640), js_api=bridge, frameless=True, easy_drag=False,
    )
    if window is None:
        raise RuntimeError("desktop.window_unavailable")
    ensure_borderless(window)
