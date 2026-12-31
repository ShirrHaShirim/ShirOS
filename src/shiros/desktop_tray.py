"""DPI-aware tray popup shared by the local and packaged desktop launchers."""

import ctypes
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from typing import Any

import pystray  # type: ignore[import-untyped]


def create_tray_icon(*args: Any, window: Callable[[], Any], **kwargs: Any) -> Any:
    """Keep pystray's notification lifecycle and dispatch the popup on the GUI thread."""
    if __import__("sys").platform != "win32":
        return pystray.Icon(*args, **kwargs)

    class WorkspaceIcon(pystray.Icon):  # type: ignore[misc]
        def _on_notify(self, wparam: Any, lparam: Any) -> None:
            if lparam != 0x0205:  # WM_RBUTTONUP
                super()._on_notify(wparam, lparam)
                return
            from System import Action  # type: ignore[import-not-found]

            window().native.BeginInvoke(Action(self.show_menu))

        def show_menu(self) -> None:
            previous = getattr(self, "_popup", None)
            if previous is not None:
                previous.Close()
                previous.Dispose()
            self._popup = _show_popup(self, window().native)

    return WorkspaceIcon(*args, **kwargs)


@contextmanager
def _monitor_dpi_context() -> Iterator[None]:
    """Only the new menu needs per-monitor coordinates. Leave WebView's DPI mode intact."""
    set_context = getattr(ctypes.WinDLL("user32"), "SetThreadDpiAwarenessContext", None)
    previous = None
    if set_context:
        set_context.argtypes = [ctypes.c_void_p]
        set_context.restype = ctypes.c_void_p
        previous = set_context(-4)  # DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2
    try:
        yield
    finally:
        if previous and set_context:
            set_context(previous)


def _popup_dpi(popup: Any, owner: Any) -> int:
    # .NET Framework's DeviceDpi can stay at 96 even on a 150% system-aware desktop.
    get_dpi = getattr(ctypes.windll.user32, "GetDpiForWindow", None)
    if get_dpi:
        dpi = get_dpi(ctypes.c_void_p(popup.Handle.ToInt64()))
        if dpi:
            return int(dpi)
    return int(owner.DeviceDpi)


def _show_popup(icon: Any, owner: Any) -> Any:
    with _monitor_dpi_context():
        popup = _popup(icon, owner)
        popup.Show(popup.Location)
    # The taskbar owns focus after a tray click. Route arrows, Enter and Esc to the
    # menu's UI thread even while the workspace is hidden.
    ctypes.windll.user32.SetForegroundWindow(ctypes.c_void_p(popup.Handle.ToInt64()))
    popup.Focus()
    return popup


def _dark_desktop() -> bool:
    """Tray menus live outside WebView and follow the Windows app palette."""
    import winreg

    try:
        path = r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, path) as key:
            return bool(winreg.QueryValueEx(key, "AppsUseLightTheme")[0] == 0)
    except OSError:
        return False


def _popup(icon: Any, owner: Any) -> Any:
    from System.Drawing import (  # type: ignore[import-not-found]
        Color,
        Font,
        FontStyle,
        GraphicsUnit,
        Pen,
        Point,
        Rectangle,
        Region,
        Size,
        SolidBrush,
        SystemColors,
    )
    from System.Drawing.Drawing2D import (  # type: ignore[import-not-found]
        GraphicsPath,
        LineCap,
        SmoothingMode,
    )
    from System.Windows.Forms import (  # type: ignore[import-not-found]
        ContextMenuStrip,
        Cursor,
        Padding,
        Screen,
        SystemInformation,
        TextFormatFlags,
        TextRenderer,
        ToolStripMenuItem,
        ToolStripProfessionalRenderer,
        ToolStripSeparator,
    )

    @contextmanager
    def using(resource: Any) -> Any:
        try:
            yield resource
        finally:
            resource.Dispose()

    point = Cursor.Position
    area = Screen.FromPoint(point).WorkingArea
    popup = ContextMenuStrip()
    # Create the hidden HWND well inside the tray monitor, including at screen edges.
    popup.Location = Point(area.Left + area.Width // 2, area.Top + area.Height // 2)
    scale = max(1.0, _popup_dpi(popup, owner) / 96)

    def px(value: float) -> int:
        return round(value * scale)

    def rounded(rect: Any, radius: int) -> Any:
        path = GraphicsPath()
        diameter = radius * 2
        for x, y, angle in (
            (rect.Left, rect.Top, 180),
            (rect.Right - diameter, rect.Top, 270),
            (rect.Right - diameter, rect.Bottom - diameter, 0),
            (rect.Left, rect.Bottom - diameter, 90),
        ):
            path.AddArc(x, y, diameter, diameter, angle, 90)
        path.CloseFigure()
        return path

    dark = _dark_desktop()
    contrast = SystemInformation.HighContrast

    def tone(day: int, night: int) -> Any:
        value = night if dark else day
        return Color.FromArgb(value >> 16, (value >> 8) & 255, value & 255)

    surface = tone(0xFCFCFD, 0x24262B)
    ink = tone(0x242A35, 0xF1F3F6)
    accent = tone(0x315DA7, 0x99BFFF)
    hover = tone(0xE3ECFA, 0x384660)
    edge = tone(0xCED3DD, 0x555B66)
    rule = tone(0xE4E7EC, 0x424650)
    off = tone(0x858E9B, 0x687282)
    if contrast:
        surface, ink = SystemColors.Menu, SystemColors.MenuText
        accent, hover, edge, rule, off = ink, SystemColors.Highlight, ink, ink, ink

    popup.AutoSize = False
    popup.ShowImageMargin = False
    popup.ShowCheckMargin = False
    popup.DropShadowEnabled = False
    popup.BackColor = surface
    font = Font("Microsoft YaHei UI", float(px(13)), FontStyle.Regular, GraphicsUnit.Pixel)
    popup.Font = font
    descriptors = [d for d in icon.menu if d.visible]
    gap, row, divider = px(6), px(34), px(6)
    label_left, right, switch_width = px(32), px(10), px(28)
    switch_space = right + switch_width + px(8)
    content = max(
        (
            TextRenderer.MeasureText(d.text, font).Width
            for d in descriptors
            if d is not pystray.Menu.SEPARATOR
        ),
        default=0,
    )
    width = max(px(234), content + 2 * gap + label_left + switch_space)
    height = gap * 2 + sum(divider if d is pystray.Menu.SEPARATOR else row for d in descriptors)
    popup.Size = Size(width, height)

    renderer = ToolStripProfessionalRenderer()
    renderer.RoundedEdges = False
    popup.Renderer = renderer
    popup.Disposed += lambda sender, event: font.Dispose()

    def border(sender: Any, event: Any) -> None:
        # Replace the system renderer's square frame before applying the rounded clip.
        g, strip = event.Graphics, event.ToolStrip
        with using(Pen(surface, 3.0)) as eraser:
            g.DrawRectangle(eraser, 0, 0, strip.Width - 1, strip.Height - 1)
        g.SmoothingMode = SmoothingMode.AntiAlias
        frame = Rectangle(1, 1, strip.Width - 3, strip.Height - 3)
        with using(Pen(edge, 1.0)) as pen, using(rounded(frame, px(11) - 1)) as path:
            g.DrawPath(pen, path)

    def glyph(g: Any, kind: str, color: Any, mid: int) -> None:
        left, top = right, mid - px(8)

        def unit(value: int) -> int:
            return px(value)

        def line(x1: int, y1: int, x2: int, y2: int) -> None:
            g.DrawLine(pen, left + unit(x1), top + unit(y1), left + unit(x2), top + unit(y2))

        with using(Pen(color, float(1.35 * scale))) as pen:
            pen.StartCap = pen.EndCap = LineCap.Round
            if kind == "open":
                rect = Rectangle(left + unit(1), top + unit(2), unit(14), unit(12))
                with using(rounded(rect, px(2))) as path:
                    g.DrawPath(pen, path)
                line(5, 3, 5, 13)
            elif kind == "background":
                g.DrawArc(pen, left + unit(1), top + unit(1), unit(14), unit(14), 5, 304)
                line(8, 4, 8, 8)
                line(8, 8, 11, 10)
            else:
                g.DrawArc(pen, left + unit(1), top + unit(1), unit(14), unit(14), -52, 284)
                line(8, 0, 8, 7)

    def item_background(sender: Any, event: Any) -> None:
        g, item = event.Graphics, event.Item
        g.SmoothingMode = SmoothingMode.HighSpeed
        mid = item.Height // 2
        # WinForms paints its own selection before raising the render event.
        with using(SolidBrush(surface)) as brush:
            g.FillRectangle(brush, 0, 0, item.Width, item.Height)
        g.SmoothingMode = SmoothingMode.AntiAlias
        color = accent if item.Tag == "open" else ink
        if item.Selected:
            rect = Rectangle(0, px(1), item.Width, item.Height - px(2))
            with using(SolidBrush(hover)) as brush, using(rounded(rect, px(7))) as path:
                g.FillPath(brush, path)
            if contrast:
                color = SystemColors.HighlightText
        if not item.Enabled:
            color = SystemColors.GrayText
        glyph(g, item.Tag, color, mid)
        reserve = switch_space if item.Tag == "background" else right
        rect = Rectangle(label_left, 0, item.Width - label_left - reserve, item.Height)
        flags = (
            TextFormatFlags.Left
            | TextFormatFlags.VerticalCenter
            | TextFormatFlags.NoPrefix
            | TextFormatFlags.SingleLine
            | TextFormatFlags.EndEllipsis
        )
        TextRenderer.DrawText(g, item.AccessibleName, item.Font, rect, color, flags)
        if item.Tag == "background":
            radius, inset = px(7.5), px(1.5)
            track = Rectangle(
                item.Width - right - switch_width, mid - radius, switch_width, 2 * radius
            )
            fill = accent if item.Checked else off
            if contrast:
                fill = color
            with using(SolidBrush(fill)) as brush, using(rounded(track, radius)) as path:
                g.FillPath(brush, path)
            diameter = track.Height - 2 * inset
            left = track.Right - inset - diameter if item.Checked else track.Left + inset
            knob = surface if contrast or dark else Color.White
            if contrast and item.Selected:
                knob = hover
            with using(SolidBrush(knob)) as brush:
                g.FillEllipse(brush, left, track.Top + inset, diameter, diameter)

    def separator(sender: Any, event: Any) -> None:
        g = event.Graphics
        with using(SolidBrush(surface)) as brush:
            g.FillRectangle(brush, 0, 0, event.Item.Width, event.Item.Height)
        with using(SolidBrush(rule)) as brush:
            g.FillRectangle(brush, px(14), event.Item.Height // 2, event.Item.Width - px(28), 1)

    renderer.RenderToolStripBackground += lambda sender, event: event.Graphics.Clear(surface)
    renderer.RenderMenuItemBackground += item_background
    renderer.RenderSeparator += separator
    renderer.RenderToolStripBorder += border

    for index, descriptor in enumerate(descriptors):
        if descriptor is pystray.Menu.SEPARATOR:
            item = ToolStripSeparator()
            item.AutoSize = False
            item.Size = Size(width, divider)
        else:
            item = ToolStripMenuItem()
            item.AccessibleName = descriptor.text
            item.AutoSize = False
            item.Size = Size(width - 2 * gap, row)
            # WinForms resets strip padding when it adjusts its image/check gutters.
            top = max(0, gap - popup.Padding.Top) if index == 0 else 0
            item.Margin = Padding(gap, top, gap, 0)
            item.Padding = Padding(0)
            item.Enabled = descriptor.enabled
            item.Tag = "open" if descriptor.default else "quit"
            if descriptor.checked is not None:
                item.Tag = "background"
                item.Checked = bool(descriptor.checked)
            item.Click += lambda sender, event, action=descriptor: action(icon)
        popup.Items.Add(item)

    popup.PerformLayout()
    popup.Location = Point(
        max(area.Left, min(point.X - popup.Width, area.Right - popup.Width)),
        max(area.Top, min(point.Y - popup.Height - px(8), area.Bottom - popup.Height)),
    )
    with using(rounded(Rectangle(0, 0, popup.Width, popup.Height), px(11))) as path:
        popup.Region = Region(path)
    return popup
