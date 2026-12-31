using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Documents;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Microsoft.Win32;
using Row = System.Collections.Generic.Dictionary<string, object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        static readonly string[] FilePictures = { ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".avif", ".ico", ".svg", ".tif", ".tiff" };
        static readonly string[] FileMarkdownExtensions = { ".md", ".markdown", ".mdown" };
        static readonly string[] FilePlainText = { ".txt", ".csv", ".tsv", ".json", ".yaml", ".yml", ".xml", ".log", ".srt" };
        Task FileShowPreview(Row item) {
            string name = item.S("filename"), ext = Path.GetExtension(name).ToLowerInvariant();
            var shell = new DockPanel { Margin = new Thickness(22) };
            var bar = Bar(); DockPanel.SetDock(bar, Dock.Top);
            var body = new ContentControl { HorizontalContentAlignment = HorizontalAlignment.Stretch, VerticalContentAlignment = VerticalAlignment.Stretch };
            Add(shell, bar, body);
            var window = Modal(name, shell, 840, 650);
            window.Content = shell;
            var cancel = new CancellationTokenSource();
            var download = B(L("另存为…"), () => Run(() => FileSaveOriginal(item)));
            Add(bar, download, B(L("关闭"), () => window.Close()));
            body.Content = T(L("正在读取…"), 14, false, "Muted");
            window.Closed += (s, e) => cancel.Cancel();
            window.ContentRendered += async (s, e) => {
                var token = cancel.Token;
                try {
                    bool markdown = FileMarkdownExtensions.Contains(ext);
                    bool image = FilePictures.Contains(ext);
                    if (!image && !markdown && !FilePlainText.Contains(ext)) {
                        body.Content = T(L("该文件可另存到电脑后打开。"), 14, false, "Muted"); return;
                    }
                    if (!image && item.N("size") > 2 * 1024 * 1024) {
                        body.Content = T(L("文本预览支持最多 2 MB，可另存后查看全文。"), 14, false, "Muted"); return;
                    }
                    byte[] bytes = await service.Bytes("files/read", D("id", item.S("id")), token);
                    token.ThrowIfCancellationRequested();
                    if (image) {
                        var picture = new Image { Stretch = Stretch.Uniform };
                        NameControl(picture, name);
                        await FileRenderImage(bytes, ext, frame => { picture.Source = frame; body.Content = picture; }, token);
                        return;
                    }
                    string source = await Task.Run(() => FileDecodeText(bytes), token);
                    token.ThrowIfCancellationRequested();
                    var raw = new TextBox { Text = source, IsReadOnly = true, AcceptsReturn = true, AcceptsTab = true, FontFamily = new FontFamily("Consolas, Microsoft YaHei"),
                        TextWrapping = TextWrapping.Wrap, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
                    NameControl(raw, L("文件源码"));
                    if (!markdown) { body.Content = raw; return; }
                    var rendered = new FlowDocumentScrollViewer { Document = FileMarkdown(source), IsToolBarVisible = false, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
                    body.Content = rendered;
                    Button toggle = null;
                    toggle = B(L("查看源码"), () => {
                        bool showSource = body.Content == rendered; body.Content = showSource ? (object)raw : rendered;
                        toggle.Content = showSource ? L("渲染预览") : L("查看源码");
                    });
                    bar.Children.Insert(0, toggle);
                } catch (OperationCanceledException) {
                } catch (Exception error) {
                    if (!token.IsCancellationRequested) body.Content = T(L("无法预览") + name + "。" + Environment.NewLine + error.Message, 14, false, "Muted");
                } finally { if (!window.IsVisible) cancel.Dispose(); }
            };
            window.ShowDialog();
            return Task.FromResult(0);
        }
        static string FileDecodeText(byte[] bytes) {
            if (bytes.Length > 2 * 1024 * 1024) throw new InvalidDataException(L("文本预览支持最多 2 MB。"));
            Encoding encoding = new UTF8Encoding(false, true); int skip = 0;
            if (bytes.Length >= 2 && bytes[0] == 0xff && bytes[1] == 0xfe) { encoding = new UnicodeEncoding(false, true, true); skip = 2; }
            else if (bytes.Length >= 2 && bytes[0] == 0xfe && bytes[1] == 0xff) { encoding = new UnicodeEncoding(true, true, true); skip = 2; }
            else if (bytes.Length >= 3 && bytes[0] == 0xef && bytes[1] == 0xbb && bytes[2] == 0xbf) skip = 3;
            return encoding.GetString(bytes, skip, bytes.Length - skip);
        }
        async Task FileRenderImage(byte[] bytes, string extension, Action<BitmapSource> show, CancellationToken cancel) {
            string program = Path.GetDirectoryName(typeof(Shell).Assembly.Location);
            string helper = Path.Combine(program, "FileLibraryImage.py");
            string python = Path.Combine(program, ".venv", "Scripts", "python.exe");
            if (!File.Exists(python)) python = Path.Combine(root, ".venv", "Scripts", "python.exe");
            var start = new ProcessStartInfo(python, "-I \"" + helper + "\" " + (extension == ".svg" ? "svg" : "raster")) {
                UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true
            };
            using (var process = Process.Start(start)) {
                Action kill = () => { try { if (!process.HasExited) process.Kill(); } catch (InvalidOperationException) {} };
                using (cancel.Register(kill)) {
                    var input = process.StandardInput.BaseStream;
                    var output = process.StandardOutput.BaseStream;
                    var stderr = process.StandardError.ReadToEndAsync();
                    var write = Task.Run(async () => { using (input) await input.WriteAsync(bytes, 0, bytes.Length, cancel); });
                    bool shown = false;
                    Exception renderError = null;
                    try {
                        var header = new byte[8];
                        while (await FileReadFrame(output, header, true, cancel)) {
                            int size = BitConverter.ToInt32(header, 0), delay = BitConverter.ToInt32(header, 4);
                            if (size < 1 || size > 16 * 1024 * 1024 || delay < 0 || delay > 60000) throw new InvalidDataException(L("图片帧无效。"));
                            var frame = new byte[size]; await FileReadFrame(output, frame, false, cancel);
                            var image = await Task.Run(() => {
                                var result = new BitmapImage();
                                using (var payload = new MemoryStream(frame)) {
                                    result.BeginInit(); result.StreamSource = payload; result.CacheOption = BitmapCacheOption.OnLoad; result.EndInit(); result.Freeze();
                                }
                                return result;
                            }, cancel);
                            cancel.ThrowIfCancellationRequested(); show(image); shown = true;
                            if (delay > 0) await Task.Delay(delay, cancel);
                        }
                        await write;
                        string error = (await stderr).Trim();
                        cancel.ThrowIfCancellationRequested();
                        if (!shown || error != "") throw new InvalidDataException(error == "" ? L("无法解码图片。") : error);
                    } catch (Exception failure) { renderError = failure; }
                    finally { kill(); }
                    try { await write; } catch (IOException) {} catch (OperationCanceledException) {}
                    if(renderError!=null)System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(renderError).Throw();
                }
            }
        }
        static async Task<bool> FileReadFrame(Stream stream, byte[] frame, bool allowEof, CancellationToken token) {
            int read = 0;
            while (read < frame.Length) {
                int n = await stream.ReadAsync(frame, read, frame.Length - read, token);
                if (n == 0) {
                    if (allowEof && read == 0) return false;
                    throw new EndOfStreamException("图片帧不完整。");
                }
                read += n;
            }
            return true;
        }
    }
}
