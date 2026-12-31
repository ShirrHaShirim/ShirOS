using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Threading;
using Microsoft.Win32;
using Row = System.Collections.Generic.Dictionary<string, object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        const int FilePageSize = 50;
        static string FileNullable(string value) { return String.IsNullOrEmpty(value) ? null : value; }
        static string FileSizeLabel(int bytes) {
            if (bytes < 1024) return bytes + " B";
            return bytes < 1048576 ? (bytes / 1024d).ToString("0.#") + " KB" : (bytes / 1048576d).ToString("0.#") + " MB";
        }
        static string FileWhen(string value) {
            DateTimeOffset time;
            return DateTimeOffset.TryParse(value, out time) ? time.ToLocalTime().ToString("yyyy-MM-dd HH:mm") : value;
        }
        void GoFileFolder(string id, string name) { Go(new Route("files", "", id, name)); }
        string FileLayoutPath { get { return Path.Combine(root, ".local", "native-files-layout.txt"); } }

        async Task<FrameworkElement> NativeFiles(Route r, CancellationToken ct) {
            var first = await service.Get("files/list", FileListArgs(r), ct);
            var page = Col();
            var title = T(L("文件库"), 30, true);
            title.Margin = new Thickness(0, 4, 0, 12);
            var controls = Bar();
            var search = new TextBox { Width = 245, MaxLength = 250, Text = r.Query, ToolTip = L("搜索全部文件"), Margin = new Thickness(0,0,8,4) };
            NameControl(search, L("搜索全部文件"));
            var crumb = Bar();
            var summary = new DockPanel { Margin = new Thickness(0, 4, 0, 8) };
            var count = T("", 13, false, "Muted");
            count.VerticalAlignment = VerticalAlignment.Center;
            var layouts = Bar();
            layouts.Margin = new Thickness(0);
            DockPanel.SetDock(layouts, Dock.Right);
            Add(summary, layouts, count);
            var items = Col();
            var footer = Col();
            bool grid = File.Exists(FileLayoutPath) && File.ReadAllText(FileLayoutPath).Trim() == "grid";
            Row current = first;
            var buttons = new Dictionary<bool, Button>();
            Action draw = () => {
                items.Children.Clear(); crumb.Children.Clear(); footer.Children.Clear();
                var roots = new List<Row> { D("id", "", "name", "文件库") };
                roots.AddRange(current.Rows("breadcrumb"));
                foreach (var entry in roots) {
                    string id = entry.S("id"), name = entry.S("name");
                    if (crumb.Children.Count > 0) Add(crumb, T(" › ", 15, false, "Muted"));
                    var link = B(name, () => GoFileFolder(id, name));
                    FileDropTarget(link, id, name);
                    Add(crumb, link);
                }
                crumb.Visibility = roots.Count > 1 || r.Query != "" ? Visibility.Visible : Visibility.Collapsed;
                var folders = current.Rows("folders");
                var files = current.Rows();
                count.Text = r.Query == "" ? current.N("total") + " 个文件 · " + folders.Count + " 个文件夹" : current.N("total") + " 个匹配文件";
                foreach (var button in buttons) button.Value.IsEnabled = button.Key != grid;
                Panel list = grid ? (Panel)Cards(items, 235) : items;
                foreach (var folder in folders) Add(list, FileEntry(folder, true, grid, false));
                foreach (var file in files) Add(list, FileEntry(file, false, grid, r.Query != ""));
                if (files.Count == 0 && folders.Count == 0) {
                    var empty = Col();
                    empty.Margin = new Thickness(22);
                    Add(empty, Heading(r.Query != "" ? L("没有匹配的文件") : r.Id == "" ? L("文件库为空") : L("此文件夹为空")));
                    if (r.Query != "") Add(empty, B(L("清除搜索"), () => search.Clear()));
                    else Add(empty, T(L("可从资源管理器拖入文件，或使用上方的批量导入。"), 13, false, "Muted"));
                    Add(items, Box(empty));
                }
                Pager(footer, r, current.N("total"), FilePageSize);
            };
            foreach (bool choice in new[] { false, true }) {
                bool value = choice;
                var btn = B(choice ? L("网格") : L("列表"), () => {
                    grid = value;
                    File.WriteAllText(FileLayoutPath, grid ? "grid" : "list");
                    draw();
                });
                buttons[choice] = btn; Add(layouts, btn);
            }
            int revision = 0;
            var timer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(250) };
            CancellationTokenSource activeSearch = null;
            Func<Task> update = async () => {
                timer.Stop();
                int version = ++revision;
                if (activeSearch != null) activeSearch.Cancel();
                using (var request = CancellationTokenSource.CreateLinkedTokenSource(ct)) {
                    activeSearch = request;
                    try {
                        r.Query = search.Text.Trim(); r.Offset = 0;
                        var data = await service.Get("files/list", FileListArgs(r), request.Token);
                        if (!request.IsCancellationRequested && version == revision) { current = data; draw(); }
                    } finally { if (activeSearch == request) activeSearch = null; }
                }
            };
            timer.Tick += (s, e) => Run(update);
            search.TextChanged += (s, e) => { revision++; if (activeSearch != null) activeSearch.Cancel(); timer.Stop(); timer.Start(); };
            search.KeyDown += (s, e) => { if (e.Key == Key.Enter) { e.Handled = true; Run(update); } };
            page.Unloaded += (s, e) => { timer.Stop(); if (activeSearch != null) activeSearch.Cancel(); };
            string destination = first.Child("folder").S("name", "文件库");
            Add(controls, search, B(L("搜索"), () => Run(update)), B(L("新建文件夹"), () => Run(() => FileNameFolder(r.Id, null))),
                B(L("批量导入"), () => FileChooseImport(r.Id, destination), true), B(L("导入全部对话"), () => CaptureImport(Reload)));
            FileDropTarget(page, r.Id, destination);
            Add(page, title, controls, crumb, summary, items, footer);
            var help = Col();
            help.Margin = new Thickness(12, 8, 0, 8);
            Add(help, T(L("单个文件最多 50 MB。拖到文件夹或上方路径可以移动，右键可管理文件。"), 13, false, "Muted"),
                B(L("查看对话归档"), () => Go(new Route("memory", "conversations", "", "对话归档"))));
            Add(page, new Expander { Header = L("导入说明与对话归档"), Content = help, Margin = new Thickness(0,16,0,8) });
            draw();
            return page;
        }

        Row FileListArgs(Route r) { return D("folder_id", FileNullable(r.Id), "query", r.Query, "offset", r.Offset, "limit", FilePageSize); }
        FrameworkElement FileEntry(Row item, bool folder, bool grid, bool searching) {
            string id = item.S("id"), name = item.S(folder ? "name" : "filename");
            Action open = () => { if (folder) GoFileFolder(id, name); else Run(() => FileShowPreview(item)); };
            var primary = B("", open);
            primary.Margin = new Thickness(0,0,grid ? 8 : 0,grid ? 8 : 4);
            primary.Padding = new Thickness(12, 9, 12, 9);
            primary.HorizontalContentAlignment = HorizontalAlignment.Stretch;
            NameControl(primary, name);
            var line = new DockPanel();
            var image = T(folder ? "\uE8B7" : "\uE8A5", 24, false, "Accent");
            image.FontFamily = new FontFamily("Segoe MDL2 Assets");
            image.VerticalAlignment = VerticalAlignment.Center;
            image.Margin = new Thickness(0, 0, 12, 0);
            DockPanel.SetDock(image, Dock.Left); Add(line, image);
            var column = Col();
            var text = T(name, 15, true);
            text.TextWrapping = TextWrapping.NoWrap; text.TextTrimming = TextTrimming.CharacterEllipsis; text.ToolTip = name;
            string detail = folder ? item.N("file_count") + " 个文件 · " + item.N("folder_count") + " 个文件夹" :
                FileSizeLabel(item.N("size")) + "   " + FileWhen(item.S("updated_at"));
            if (searching) {
                string path = String.Join(" / ", item.Rows("folder_path").Select(part => part.S("name")));
                detail += "   ·   " + (path == "" ? "文件库" : path);
            }
            var meta = T(detail, 12, false, "Muted");
            meta.TextWrapping = TextWrapping.NoWrap; meta.TextTrimming = TextTrimming.CharacterEllipsis;
            Add(column, text, meta); Add(line, column); primary.Content = line;
            var menu = new ContextMenu();
            FileMenuItem(menu, folder ? L("打开") : L("预览"), open);
            if (folder) FileMenuItem(menu, L("重命名"), () => Run(() => FileNameFolder(null, item)));
            else {
                FileMenuItem(menu, L("另存为…"), () => Run(() => FileSaveOriginal(item)));
                if (searching) FileMenuItem(menu, L("打开所在文件夹"), () => GoFileFolder(item.S("folder_id"), item.Rows("folder_path").LastOrDefault().S("name","文件库")));
                string external = item.S("external_key");
                if (external.StartsWith("capture:", StringComparison.Ordinal) || external.StartsWith("conversation-export:", StringComparison.Ordinal))
                    FileMenuItem(menu, L("查看关联记忆"), () => Run(() => CaptureFileLinks(id)));
            }
            FileMenuItem(menu, L("移动到…"), () => Run(() => FileChooseMove(item, folder)));
            FileMenuItem(menu, L("删除"), () => Run(() => FileRemove(item, folder)));
            primary.ContextMenu = menu;
            FileDragSource(primary, item, folder);
            if (folder) FileDropTarget(primary, id, name);
            return primary;
        }
        static void FileMenuItem(ContextMenu menu, string title, Action action) {
            var entry = new MenuItem { Header = title };
            entry.Click += (s, e) => action();
            menu.Items.Add(entry);
        }
        async Task FileSaveOriginal(Row item) {
            var pick = new SaveFileDialog { FileName = Path.GetFileName(item.S("filename")), OverwritePrompt = true };
            if (pick.ShowDialog(this) != true) return;
            byte[] bytes = await service.Bytes("files/read", D("id", item.S("id")), CancellationToken.None);
            await Task.Run(() => File.WriteAllBytes(pick.FileName, bytes));
        }
        async Task FileNameFolder(string parent, Row item) {
            bool create = item == null;
            var fields = Form(create ? L("新建文件夹") : L("重命名文件夹"), new[] { L("文件夹名称") }, new[] { item.S("name") });
            if (fields == null) return;
            string name = fields[0].Trim();
            if (name == "" || name.Length > 120 || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || name == "." || name == "..") {
                Info("文件夹名称无效。"); return;
            }
            Row args = create ? D("folder_id", FileNullable(parent), "name", name) : D("id", item.S("id"), "name", name);
            await service.Get(create ? "files/folder-create" : "files/folder-rename", args, CancellationToken.None);
            if (create && route.Page == "files") { var nextRoute = route.Copy(); nextRoute.Query = ""; nextRoute.Offset = 0; Replace(nextRoute); }
            else Reload();
        }
        async Task FileRemove(Row item, bool folder) {
            string name = item.S(folder ? "name" : "filename");
            if (!Confirm(folder ? L("删除「") + name + L("」？其中的文件和子文件夹将移到上一级。") : L("永久删除文件「") + name + "」？", L("删除"))) return;
            await service.Get(folder ? "files/folder-delete" : "files/delete", D("id", item.S("id")), CancellationToken.None);
            Reload();
        }
        async Task FileChooseMove(Row item, bool folder) {
            var result = await service.Get("files/folder-tree", null, CancellationToken.None);
            string id = item.S("id"), source = item.S(folder ? "parent_id" : "folder_id");
            var folders = result.Rows("folders");
            var parents = folders.ToDictionary(f => f.S("id"), f => f.S("parent_id"));
            var choices = new List<Row> { D("id", "", "path", "文件库") };
            choices.AddRange(folders.Where(f => !folder || !FileUnder(f.S("id"), id, parents)));
            choices.RemoveAll(f => f.S("id") == source);
            if (choices.Count == 0) { Info("没有可选择的目标文件夹。"); return; }
            var form = Col();
            var select = Select(form, L("目标文件夹"), choices.Select(f => f.S("id")), choices.Select(f => f.S("path")), choices[0].S("id"));
            var window = Modal(L("移动「") + item.S(folder ? "name" : "filename") + "」", form, 540, 270);
            var buttons = Bar();
            Add(buttons, B(L("移动"), () => window.DialogResult = true, true), B(L("取消"), () => window.DialogResult = false)); Add(form, buttons);
            if (window.ShowDialog() == true) await FileMoveTo(id, folder, (string)select.SelectedValue);
        }
        static bool FileUnder(string candidate, string ancestor, Dictionary<string,string> parents) {
            var seen = new HashSet<string>();
            while (!String.IsNullOrEmpty(candidate) && seen.Add(candidate)) {
                if (candidate == ancestor) return true;
                if (!parents.TryGetValue(candidate, out candidate)) break;
            }
            return false;
        }
        async Task FileMoveTo(string id, bool folder, string destination) {
            await service.Get(folder ? "files/folder-move" : "files/file-move", D("id", id, "target_folder_id", FileNullable(destination)), CancellationToken.None);
            Reload();
        }
        sealed class FileDragItem {
            public string Id, Parent;
            public bool Folder;
        }
        FileDragItem fileDrag;
        const string FileDragFormat = "ShirOS.Native.FileEntry";
        void FileDragSource(Button row, Row item, bool folder) {
            Point? first = null;
            row.PreviewMouseLeftButtonDown += (s, e) => first = e.GetPosition(row);
            row.PreviewMouseLeftButtonUp += (s, e) => first = null;
            row.PreviewMouseMove += (s, e) => {
                if (!first.HasValue || e.LeftButton != MouseButtonState.Pressed) return;
                Point p = e.GetPosition(row);
                if (Math.Abs(p.X-first.Value.X) < SystemParameters.MinimumHorizontalDragDistance && Math.Abs(p.Y-first.Value.Y) < SystemParameters.MinimumVerticalDragDistance) return;
                first = null;
                row.ReleaseMouseCapture();
                fileDrag = new FileDragItem { Id = item.S("id"), Parent = item.S(folder ? "parent_id" : "folder_id"), Folder = folder };
                try { DragDrop.DoDragDrop(row, new DataObject(FileDragFormat, "move"), DragDropEffects.Move); }
                finally { fileDrag = null; }
                e.Handled = true;
            };
        }
        void FileDropTarget(FrameworkElement element, string id, string label) {
            element.AllowDrop = true;
            DragEventHandler hover = (s, e) => {
                var drag = e.Data.GetDataPresent(FileDragFormat, false) ? fileDrag : null;
                if (drag == null && !e.Data.GetDataPresent(DataFormats.FileDrop)) return;
                e.Effects = drag == null ? DragDropEffects.Copy : drag.Parent == id || drag.Id == id ? DragDropEffects.None : DragDropEffects.Move;
                e.Handled = true;
            };
            element.DragEnter += hover; element.DragOver += hover;
            element.Drop += (s, e) => {
                e.Handled = true;
                if (fileDrag != null && e.Data.GetDataPresent(FileDragFormat, false)) {
                    var drag = fileDrag;
                    if (drag.Id != id && drag.Parent != id) Run(() => FileMoveTo(drag.Id, drag.Folder, id));
                } else if (e.Data.GetDataPresent(DataFormats.FileDrop)) {
                    var paths = (string[])e.Data.GetData(DataFormats.FileDrop);
                    if (paths != null && paths.Length > 0) FileBatchImport(paths, id, label);
                }
            };
        }
    }
}
