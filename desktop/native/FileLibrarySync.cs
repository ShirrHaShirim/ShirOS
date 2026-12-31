using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Threading;

namespace ShirOS.Native {
    sealed partial class Shell {
        DispatcherTimer fileSyncTimer;
        CancellationTokenSource fileSyncCancel;
        FileDownloadSync fileSync;
        TextBlock fileSyncStatus;
        bool fileSyncBusy;
        string FileSyncPreference { get { return Path.Combine(root, ".local", "native-gpt-sync.txt"); } }

        void InitializeFileSync() {
            if (fileSyncTimer != null) return;
            string folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads", "ShirOS-GPT");
            fileSync = new FileDownloadSync(folder, Path.Combine(root, ".local", "native-gpt-sync-state.json"),
                (name, data, token) => service.Get("files/upload", D("filename", name, "data", data, "external_key", "chatgpt-browser:" + name), token));
            fileSyncTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(5) };
            fileSyncTimer.Tick += async (s, e) => {
                if (fileSyncBusy || fileSyncCancel == null || !connected) return;
                var lifetime = fileSyncCancel; var token = lifetime.Token; fileSyncBusy = true;
                try {
                    string status = await Task.Run(() => fileSync.Scan(token), token);
                    if (!token.IsCancellationRequested && fileSyncStatus != null) fileSyncStatus.Text = status;
                } catch (OperationCanceledException) {
                } catch (Exception ex) { if (!token.IsCancellationRequested && fileSyncStatus != null) fileSyncStatus.Text = ex.Message; }
                finally { fileSyncBusy = false; if (fileSyncCancel != lifetime) lifetime.Dispose(); }
            };
            Closed += (s, e) => FileSetSync(false);
            FileSetSync(File.Exists(FileSyncPreference) && File.ReadAllText(FileSyncPreference).Trim() == "on");
        }
        void FileSetSync(bool on) {
            if (on && fileSyncCancel == null) { fileSyncCancel = new CancellationTokenSource(); fileSyncTimer.Start(); }
            if (!on && fileSyncCancel != null) {
                fileSyncTimer.Stop();
                var prior = fileSyncCancel; fileSyncCancel = null; prior.Cancel();
                if (!fileSyncBusy) prior.Dispose();
            }
        }
        FrameworkElement FileSyncSettings() {
            InitializeFileSync();
            var section = Col();
            Add(section, Heading(L("浏览器对话同步")));
            var toggle = new CheckBox { Content = L("同步 ShirOS GPT Sync 下载的对话"), IsChecked = fileSyncCancel != null, Margin = new Thickness(0,4,0,8) };
            var status = T(fileSyncCancel == null ? L("已关闭") : L("等待同步"), 12, false, "Muted");
            fileSyncStatus = status;
            Add(section, toggle, T(L("开启后，每 5 秒检查 Downloads\\ShirOS-GPT 下的 Markdown 文件。修改过的同名对话会更新到文件库。"), 13, false, "Muted"), status);
            toggle.Click += (s, e) => {
                bool on = toggle.IsChecked == true;
                try {
                    Directory.CreateDirectory(Path.GetDirectoryName(FileSyncPreference));
                    File.WriteAllText(FileSyncPreference, on ? "on" : "off");
                    FileSetSync(on); status.Text = on ? "等待同步" : "已关闭";
                } catch (IOException ex) { toggle.IsChecked = fileSyncCancel != null; status.Text = ex.Message; }
                catch (UnauthorizedAccessException ex) { toggle.IsChecked = fileSyncCancel != null; status.Text = ex.Message; }
            };
            return section;
        }
    }

    sealed class FileDownloadSync {
        readonly string folder, checkpoint;
        readonly Func<string,string,CancellationToken,Task> upload;
        readonly Dictionary<string,string> previous;
        static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
        public FileDownloadSync(string folder, string checkpoint, Func<string,string,CancellationToken,Task> upload) {
            this.folder = folder; this.checkpoint = checkpoint; this.upload = upload;
            previous = new Dictionary<string,string>(StringComparer.Ordinal);
            if (File.Exists(checkpoint)) {
                try {
                    var data = Json.Deserialize<Dictionary<string,string>>(File.ReadAllText(checkpoint));
                    if (data != null) foreach (var entry in data) previous[entry.Key] = entry.Value;
                } catch (ArgumentException) {} catch (InvalidOperationException) {} catch (IOException) {}
            }
        }
        void Save() {
            Directory.CreateDirectory(Path.GetDirectoryName(checkpoint));
            string temp = checkpoint + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try {
                File.WriteAllText(temp, Json.Serialize(previous));
                if (File.Exists(checkpoint)) File.Replace(temp, checkpoint, null);
                else File.Move(temp, checkpoint);
            } finally { if (File.Exists(temp)) File.Delete(temp); }
        }
        public async Task<string> Scan(CancellationToken token) {
            int errors = 0, updated = 0; bool dirty = false;
            if (!Directory.Exists(folder)) return "等待扩展下载对话";
            string parent = Path.GetDirectoryName(folder);
            if ((File.GetAttributes(folder) & FileAttributes.ReparsePoint) != 0 || (File.GetAttributes(parent) & FileAttributes.ReparsePoint) != 0) return "同步目录是链接，已跳过";
            foreach (var path in Directory.EnumerateFiles(folder, "*.md", SearchOption.TopDirectoryOnly)) {
                token.ThrowIfCancellationRequested();
                try {
                    var file = new FileInfo(path);
                    if (!file.Extension.Equals(".md", StringComparison.OrdinalIgnoreCase) || file.Length > 50 * 1024 * 1024 || (file.Attributes & FileAttributes.ReparsePoint) != 0) continue;
                    string stamp = file.LastWriteTimeUtc.Ticks + ":" + file.Length + ":";
                    string last;
                    if (previous.TryGetValue(file.Name, out last) && last.StartsWith(stamp, StringComparison.Ordinal)) continue;
                    byte[] bytes;
                    using (var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read)) {
                        if (stream.Length > 50 * 1024 * 1024) continue;
                        using (var reader = new BinaryReader(stream)) bytes = reader.ReadBytes((int)stream.Length);
                    }
                    string digest;
                    using (var hash = SHA256.Create()) digest = Convert.ToBase64String(hash.ComputeHash(bytes));
                    if (last == null || !last.EndsWith(":" + digest, StringComparison.Ordinal)) {
                        token.ThrowIfCancellationRequested();
                        await upload(file.Name, Convert.ToBase64String(bytes), token).ConfigureAwait(false);
                        updated++;
                    }
                    previous[file.Name] = stamp + digest; dirty = true;
                } catch (OperationCanceledException) { throw; }
                catch (Exception) { errors++; }
            }
            if (dirty) Save();
            string result = "上次检查 " + DateTime.Now.ToString("HH:mm:ss") + " · 更新 " + updated + " 个文件";
            return errors == 0 ? result : result + " · " + errors + " 个文件将在下次重试";
        }
    }
}
