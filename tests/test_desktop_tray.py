"""Render the Windows tray control without registering an icon or changing preferences."""

import ctypes
import sys
from types import SimpleNamespace

import pytest

pytestmark = pytest.mark.skipif(sys.platform != "win32", reason="requires WinForms")


@pytest.mark.parametrize("dpi", [96, 120, 144, 168, 192])
@pytest.mark.parametrize("dark", [False, True])
@pytest.mark.parametrize("english", [False, True])
def test_tray_layout_and_actions(
    monkeypatch: pytest.MonkeyPatch, dpi: int, dark: bool, english: bool
) -> None:
    clr = pytest.importorskip("clr")
    pytest.importorskip("pystray")
    clr.AddReference("System.Drawing")
    clr.AddReference("System.Windows.Forms")
    from pystray import Menu, MenuItem  # type: ignore[import-untyped]
    from System.Drawing import Bitmap, Rectangle  # type: ignore[import-not-found]
    from System.Windows.Forms import TextRenderer  # type: ignore[import-not-found]

    from shiros import desktop_tray

    monkeypatch.setattr(desktop_tray, "_dark_desktop", lambda: dark)
    monkeypatch.setattr(desktop_tray, "_popup_dpi", lambda popup, owner: dpi)
    actions: list[str] = []
    icon = SimpleNamespace(
        menu=Menu(
            MenuItem(
                "Open workspace" if english else "打开工作台",
                lambda: actions.append("show"),
                default=True,
            ),
            MenuItem(
                "Keep running in background" if english else "关闭窗口后在后台运行",
                lambda: actions.append("toggle"),
                checked=lambda _: not dark,
            ),
            Menu.SEPARATOR,
            MenuItem("Quit ShirOS" if english else "退出桌面程序", lambda: actions.append("quit")),
        )
    )
    popup = desktop_tray._popup(icon, SimpleNamespace(DeviceDpi=96))
    try:
        popup.CreateControl()
        popup.PerformLayout()
        assert not popup.DropShadowEnabled
        assert not popup.Region.IsVisible(0, 0)
        first, toggle, separator, last = list(popup.Items)
        scale = dpi / 96
        assert popup.Font.Size == round(13 * scale)
        assert popup.Width >= round(234 * scale)
        if not english:
            assert popup.Width <= round(245 * scale)
        assert popup.Height <= round(122 * scale)
        assert popup.GetItemAt(0, 0) is None
        assert popup.GetItemAt(popup.Width // 2, separator.Bounds.Top + 1) == separator
        assert bool(toggle.Checked) is not dark
        assert first.Bounds.Left == popup.Width - last.Bounds.Right
        assert first.Bounds.Top == popup.Height - last.Bounds.Bottom
        assert toggle.Bounds.Top == first.Bounds.Bottom
        assert toggle.Bounds.Bottom < last.Bounds.Top
        bitmap = Bitmap(popup.Width, popup.Height)
        try:
            for item in (first, toggle, last):
                assert item.Height == round(34 * scale)
                text = TextRenderer.MeasureText(item.AccessibleName, item.Font)
                assert text.Height <= item.Height
                assert (
                    text.Width
                    + round(32 * scale)
                    + round(10 * scale)
                    + (round(28 * scale) + round(8 * scale) if item == toggle else 0)
                    <= item.Width
                )
                y = item.Bounds.Top + item.Height // 2
                for x in (item.Bounds.Left, popup.Width // 2, item.Bounds.Right - 1):
                    assert popup.GetItemAt(x, y) == item
                item.Select()
                assert [i for i in popup.Items if i.Selected] == [item]
                popup.DrawToBitmap(bitmap, Rectangle(0, 0, popup.Width, popup.Height))
                # The center of the hover surface changes, its top inset remains clear.
                assert (
                    bitmap.GetPixel(
                        item.Bounds.Left + 4, item.Bounds.Top + item.Height // 2
                    ).ToArgb()
                    != popup.BackColor.ToArgb()
                )
                assert (
                    bitmap.GetPixel(popup.Width // 2, item.Bounds.Top).ToArgb()
                    == popup.BackColor.ToArgb()
                )
                item.PerformClick()
        finally:
            bitmap.Dispose()
        assert actions == ["show", "toggle", "quit"]
    finally:
        popup.Dispose()


def test_native_tray_dpi_and_thread_context() -> None:
    clr = pytest.importorskip("clr")
    pytest.importorskip("pystray")
    clr.AddReference("System.Windows.Forms")
    from System.Windows.Forms import ContextMenuStrip

    from shiros import desktop_tray

    user32 = ctypes.WinDLL("user32")
    if not hasattr(user32, "GetThreadDpiAwarenessContext"):
        pytest.skip("requires per-window DPI support")
    user32.GetThreadDpiAwarenessContext.restype = ctypes.c_void_p
    before = user32.GetThreadDpiAwarenessContext()
    with desktop_tray._monitor_dpi_context():
        popup = ContextMenuStrip()
        try:
            expected = user32.GetDpiForWindow(ctypes.c_void_p(popup.Handle.ToInt64()))
            assert expected > 0
            assert desktop_tray._popup_dpi(popup, SimpleNamespace(DeviceDpi=1)) == expected
        finally:
            popup.Dispose()
    assert user32.GetThreadDpiAwarenessContext() == before
