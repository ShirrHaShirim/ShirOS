using System;
using System.IO;
using System.IO.MemoryMappedFiles;
using System.Runtime.InteropServices;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows;
using Forms = System.Windows.Forms;

namespace ShirOS.Native {
    static class NativeHost {
        [DllImport("user32.dll")]
        static extern bool AllowSetForegroundWindow(int processId);

        static bool IsWorkspace(string folder) {
            return Directory.Exists(folder) &&
                File.Exists(Path.Combine(folder, "src", "shiros", "cli.py")) &&
                File.Exists(Path.Combine(folder, "scripts", "local_db.py")) &&
                File.Exists(Path.Combine(folder, ".venv", "Scripts", "python.exe"));
        }

        static string RequireWorkspace(string path) {
            string folder = Path.GetFullPath(path);
            if (!IsWorkspace(folder))
                throw new DirectoryNotFoundException("找不到完整的 ShirOS 工作区：" + folder);
            return folder;
        }

        internal static string Workspace(string[] args) {
            if (args.Length == 2 && args[0] == "--workspace") return RequireWorkspace(args[1]);
            if (args.Length != 0) throw new ArgumentException("用法：ShirOS.Native.exe [--workspace 工作区目录]");
            var appDir = new DirectoryInfo(AppDomain.CurrentDomain.BaseDirectory);
            string settings = Path.Combine(appDir.FullName, "workspace.path");
            if (File.Exists(settings)) {
                string selected = File.ReadAllText(settings).Trim();
                return RequireWorkspace(Path.IsPathRooted(selected) ? selected : Path.Combine(appDir.FullName, selected));
            }
            for (var dir = appDir; dir != null; dir = dir.Parent)
                if (IsWorkspace(dir.FullName)) return dir.FullName;
            using (var picker = new Forms.FolderBrowserDialog { Description = "请选择已有的 ShirOS 工作区", ShowNewFolderButton = false }) {
                return picker.ShowDialog() == Forms.DialogResult.OK ? RequireWorkspace(picker.SelectedPath) : null;
            }
        }

        static string InstanceKey(string workspace) {
            using (var hash = SHA256.Create()) {
                byte[] data = Encoding.UTF8.GetBytes(Path.GetFullPath(workspace).TrimEnd('\\').ToUpperInvariant());
                return "Local\\ShirOS.Native." + BitConverter.ToString(hash.ComputeHash(data)).Replace("-", "");
            }
        }

        public static void Run(string[] args) {
            try {
                string workspace = Workspace(args);
                if (workspace == null) return;
                string key = InstanceKey(workspace);
                using (var activate = new EventWaitHandle(false, EventResetMode.AutoReset, key + ".activate"))
                using (var processInfo = MemoryMappedFile.CreateOrOpen(key + ".pid", sizeof(int)))
                using (var pid = processInfo.CreateViewAccessor())
                using (var instance = new Mutex(false, key)) {
                    bool acquired;
                    try { acquired = instance.WaitOne(0); } catch (AbandonedMutexException) { acquired = true; }
                    if (!acquired) {
                        int owner = pid.ReadInt32(0);
                        if (owner > 0) AllowSetForegroundWindow(owner);
                        activate.Set();
                        return;
                    }
                    using (var current = Process.GetCurrentProcess()) pid.Write(0, current.Id);
                    try {
                        var app = new Application();
                        var shell = new Shell(workspace);
                        var activation = ThreadPool.RegisterWaitForSingleObject(activate, (state, expired) => {
                            if (shell.Dispatcher.HasShutdownStarted) return;
                            shell.Dispatcher.BeginInvoke(new Action(shell.ShowDesktop));
                        }, null, Timeout.Infinite, false);
                        try { app.Run(shell); } finally { activation.Unregister(null); }
                    } finally { instance.ReleaseMutex(); }
                }
            } catch (Exception error) {
                Environment.ExitCode = 1;
                MessageBox.Show(error.Message, "ShirOS", MessageBoxButton.OK, MessageBoxImage.Error);
            }
        }
    }
}
