using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using Microsoft.Win32;

namespace ShirOS.Native {
    sealed partial class Shell {
        sealed class FileImportItem {
            public string Path, Key;
            public bool Complete;
            public TextBlock Status;
        }
        void FileChooseImport(string target, string destination) {
            var dialog = new OpenFileDialog { Multiselect = true, Title = L("批量导入文件"), Filter = "所有文件|*.*" };
            if (dialog.ShowDialog(this) == true) FileBatchImport(dialog.FileNames, target, destination);
        }
        void FileBatchImport(IEnumerable<string> paths, string target, string destination) {
            var entries = paths.Distinct(StringComparer.OrdinalIgnoreCase)
                .Select(path => new FileImportItem { Path = path, Key = "native-import:" + Guid.NewGuid().ToString("N") }).ToList();
            if (entries.Count == 0) return;
            var body = Col(); var lines = Col(); var bar = Bar(); var summary = T("", 14);
            var progress = new ProgressBar { Minimum = 0, Maximum = entries.Count, Height = 6, Margin = new Thickness(0, 8, 0, 8) };
            NameControl(progress, L("导入进度"));
            Add(body, Heading(L("导入到 ") + destination), summary, progress, bar, lines);
            foreach (var entry in entries) {
                var name = T(Path.GetFileName(entry.Path), 14, true);
                name.TextTrimming = TextTrimming.CharacterEllipsis; name.ToolTip = entry.Path;
                entry.Status = T(L("待导入"), 12, false, "Muted");
                var block = Col(); block.Margin = new Thickness(0, 4, 0, 8); Add(block, name, entry.Status); Add(lines, block);
            }
            var window = Modal(L("批量导入"), body, 580, 490);
            bool running = false, stop = false;
            var pause = B(L("停止后续导入"), () => { stop = true; summary.Text = "正在完成当前文件…"; });
            var close = B(L("关闭"), () => window.Close());
            Button retry = null;
            Func<Task> import = async () => {
                if (running) return;
                running = true; stop = false;
                close.IsEnabled = false; pause.IsEnabled = true; retry.IsEnabled = false;
                try {
                    foreach (var entry in entries.Where(x => !x.Complete)) {
                        if (stop) break;
                        entry.Status.Text = "正在导入…";
                        try {
                            string payload = await Task.Run(() => FileBase64(entry.Path));
                            await service.Get("files/upload", D("filename", Path.GetFileName(entry.Path), "data", payload,
                                "folder_id", FileNullable(target), "external_key", entry.Key), CancellationToken.None);
                            entry.Complete = true; entry.Status.Text = "已导入";
                        } catch (Exception error) { entry.Status.Text = error.Message; }
                        progress.Value = entries.Count(x => x.Complete);
                        summary.Text = "已导入 " + progress.Value + " / " + entries.Count;
                    }
                } finally {
                    running = false; pause.IsEnabled = false; close.IsEnabled = true;
                    retry.IsEnabled = entries.Any(e => !e.Complete);
                    close.Focus();
                }
            };
            retry = B(L("重试未完成项"), () => Run(import));
            Add(bar, pause, retry, close);
            summary.Text = "共 " + entries.Count + " 个文件";
            window.Closing += (s, e) => { if (running) { e.Cancel = true; stop = true; summary.Text = "正在完成当前文件…"; } };
            window.ContentRendered += (s, e) => Run(import);
            window.ShowDialog();
            if (entries.Any(x => x.Complete)) Reload();
        }
        static string FileBase64(string path) {
            const int maxSize = 50 * 1024 * 1024;
            if (Directory.Exists(path)) throw new IOException("请打开文件夹并选择其中的文件。");
            using (var file = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read)) {
                if (file.Length > maxSize) throw new InvalidDataException(L("单个文件最大 50 MB。"));
                using (var reader = new BinaryReader(file)) return Convert.ToBase64String(reader.ReadBytes((int)file.Length));
            }
        }
    }
}
