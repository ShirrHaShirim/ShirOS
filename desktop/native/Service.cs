using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Row = System.Collections.Generic.Dictionary<string, object>;

namespace ShirOS.Native {
    static class Data {
        public static Row Fields(params object[] pairs) {
            var row = new Row();
            for (int i = 0; i < pairs.Length; i += 2) row[(string)pairs[i]] = pairs[i+1];
            return row;
        }
        public static string S(this Row row, string key, string fallback = "") {
            object value;
            return row != null && row.TryGetValue(key, out value) && value != null ? Convert.ToString(value, System.Globalization.CultureInfo.InvariantCulture) : fallback;
        }
        public static Row Child(this Row row, string key) {
            object value;
            return row != null && row.TryGetValue(key, out value) && value is Row ? (Row)value : new Row();
        }
        public static List<Row> Rows(this Row row, string key="items") {
            object value;
            return row != null && row.TryGetValue(key,out value) && value is System.Collections.IEnumerable ? ((System.Collections.IEnumerable)value).OfType<Row>().ToList() : new List<Row>();
        }
        public static int N(this Row row, string key) { int n; return int.TryParse(row.S(key), out n) ? n : 0; }
        public static string Identity(this Row row) { return row.S("memory_id", row.S("id")); }
    }

    sealed class Service : IDisposable {
        readonly string root;
        EventWaitHandle stopServer;
        Process installedServer;
        bool closed;
        readonly HttpClient http;
        readonly SemaphoreSlim startup = new SemaphoreSlim(1, 1);

        public Service(string root) {
            this.root = root;
            http = new HttpClient(new HttpClientHandler { UseProxy=false, AllowAutoRedirect=false });
            http.Timeout = Timeout.InfiniteTimeSpan;
        }

        static JavaScriptSerializer Json() { return new JavaScriptSerializer { MaxJsonLength = 96*1024*1024 }; }
        Row Session() {
            var session = Json().Deserialize<Row>(File.ReadAllText(Path.Combine(root, ".local", "browser-session", "session.json")));
            var token = session.S("token");
            const string allowed = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
            if (token.Length != 43 || token.Any(c => allowed.IndexOf(c) < 0))
                throw new InvalidDataException("本地会话密钥无效。");
            Port(session);
            return session;
        }
        static int Port(Row session) {
            int port = session.N("port");
            if (port < 1024 || port > 65535) throw new InvalidDataException("本地会话端口无效。");
            return port;
        }
        internal string LocalOrigin { get { return "http://127.0.0.1:" + Port(Session()); } }

        Row LastSession() {
            try { return Session(); }
            catch (IOException) { return null; }
            catch (InvalidDataException) { return null; }
            catch (ArgumentException) { return null; }
            catch (InvalidOperationException) { return null; }
        }

        async Task<bool> Ready() {
            var session = LastSession();
            if (session == null) return false;
            string origin = "http://127.0.0.1:" + Port(session);
            try {
                using (var cancel = new CancellationTokenSource(1800))
                using (var health = await http.GetAsync(origin + "/workbench-health", cancel.Token)) {
                    if (!health.IsSuccessStatusCode || Json().Deserialize<Row>(await health.Content.ReadAsStringAsync()).S("service") != "ShirOS Workbench")
                        return false;
                }
                using (var cancel = new CancellationTokenSource(TimeSpan.FromSeconds(90)))
                using (var request = new HttpRequestMessage(HttpMethod.Post, origin + "/ui-api/session")) {
                    request.Headers.Add("X-Shiros-Token", session.S("token"));
                    request.Content = new StringContent("{}", Encoding.UTF8, "application/json");
                    using (var response = await http.SendAsync(request, cancel.Token)) {
                        if ((int)response.StatusCode >= 500) return false;
                        if (response.StatusCode == HttpStatusCode.Forbidden || response.StatusCode == HttpStatusCode.Unauthorized)
                            return false;
                        response.EnsureSuccessStatusCode();
                        return Json().Deserialize<Row>(await response.Content.ReadAsStringAsync()).S("principal") == "local";
                    }
                }
            } catch (HttpRequestException) { return false; }
            catch (TaskCanceledException) { return false; }
            catch (ArgumentException) { return false; }
        }

        Process Start(string args) {
            string python = Path.Combine(root, ".venv", "Scripts", "python.exe");
            var settings = new ProcessStartInfo(python,args) { WorkingDirectory=root, UseShellExecute=false, CreateNoWindow=true };
            settings.EnvironmentVariables["PYTHONPATH"] = Path.Combine(root,"src");
            settings.EnvironmentVariables["PYTHONNOUSERSITE"] = "1";
            return Process.Start(settings);
        }

        async Task Bootstrap(string arguments, string failure) {
            using (var process = Start(arguments)) {
                await Task.Run((Action)process.WaitForExit);
                if (process.ExitCode != 0) throw new InvalidOperationException(failure + " (退出码 " + process.ExitCode + ")");
            }
        }

        public async Task OpenConversation() {
            await Connect();
            await Bootstrap("-m shiros.cli open", Shell.L("无法打开网页工作台。"));
        }

        static bool Available(int port) {
            var socket = new System.Net.Sockets.TcpListener(IPAddress.Loopback, port);
            try { socket.ExclusiveAddressUse = true; socket.Start(); return true; }
            catch (System.Net.Sockets.SocketException) { return false; }
            finally { socket.Stop(); }
        }

        async Task<FileStream> StartupLock() {
            var directory = Directory.CreateDirectory(Path.Combine(root, ".local"));
            string path = Path.Combine(directory.FullName, "native-start.lock");
            var timer = Stopwatch.StartNew();
            while (true) {
                try { return new FileStream(path, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None); }
                catch (IOException) {
                    if (timer.Elapsed > TimeSpan.FromMinutes(4)) throw new TimeoutException("等待其他 ShirOS 进程启动超时。");
                }
                await Task.Delay(250);
            }
        }

        public async Task Connect() {
            await startup.WaitAsync();
            try {
                if (await Ready()) return;
                using (await StartupLock()) {
                    if (await Ready()) return;
                    bool installed = File.Exists(Path.Combine(root, "scripts", "serve_native.py"));
                    if (!installed) {
                        await Bootstrap("scripts/local_db.py start", "启动 ShirOS 数据库失败");
                        if (await Ready()) return;
                        await Bootstrap("-m shiros.cli migrate", "升级 ShirOS 资料库结构失败");
                    }
                    var previous = LastSession();
                    int preferred = previous == null ? 8001 : Port(previous);
                    int port = Enumerable.Repeat(preferred, 1).Concat(Enumerable.Range(8001, 10)).Distinct().FirstOrDefault(Available);
                    if (port == 0) throw new InvalidOperationException("ShirOS 本地服务端口均已占用。");
                    string args = "-m shiros.cli web --port " + port + (previous != null && preferred == port ? " --reuse-session" : "");
                    if (closed) throw new ObjectDisposedException("Service");
                    if (installed) {
                        string signal = "Local\\ShirOS.Native.Stop." + Guid.NewGuid().ToString("N");
                        stopServer = new EventWaitHandle(false, EventResetMode.ManualReset, signal);
                        args = args.Replace("-m shiros.cli web", "scripts/serve_native.py") +
                            " --parent " + Process.GetCurrentProcess().Id + " --event " + signal;
                    }
                    var process = Start(args);
                    if (installed) installedServer = process;
                    try {
                        var deadline = Stopwatch.StartNew();
                        while (deadline.Elapsed < TimeSpan.FromMinutes(installed ? 4 : 1.5)) {
                            if (await Ready()) return;
                            if (process.HasExited) throw new InvalidOperationException("工作台服务启动失败 (退出码 " + process.ExitCode + ")");
                            await Task.Delay(300);
                        }
                    }
                    finally { if (!installed) process.Dispose(); }
                    throw new TimeoutException("等待本地工作台服务启动超时。");
                }
            } finally { startup.Release(); }
        }

        async Task<HttpResponseMessage> Send(string action,Row input,CancellationToken token,bool headersOnly=false) {
            var session=Session();
            var uri=new Uri("http://127.0.0.1:"+Port(session)+"/ui-api/"+action);
            using(var timeout=CancellationTokenSource.CreateLinkedTokenSource(token))
            using(var request=new HttpRequestMessage(HttpMethod.Post,uri)) {
                timeout.CancelAfter(headersOnly || action == "conversations/import" ? TimeSpan.FromMinutes(30) : TimeSpan.FromSeconds(90));
                request.Headers.Add("X-Shiros-Token",session.S("token"));
                request.Content=new StringContent(Json().Serialize(input??new Row()),Encoding.UTF8,"application/json");
                var response=await http.SendAsync(request,headersOnly?HttpCompletionOption.ResponseHeadersRead:HttpCompletionOption.ResponseContentRead,timeout.Token);
                if(response.IsSuccessStatusCode)return response;
                using(response) {
                    string code=""; try{code=Json().Deserialize<Row>(await response.Content.ReadAsStringAsync()).S("error");}catch(ArgumentException){}
                    throw new InvalidOperationException("请求失败 ("+(int)response.StatusCode+") "+code);
                }
            }
        }
        public async Task<Row> Get(string action,Row input,CancellationToken token) {
            using(var res=await Send(action,input,token))return Json().Deserialize<Row>(await res.Content.ReadAsStringAsync())??new Row();
        }
        public async Task<byte[]> Bytes(string action,Row input,CancellationToken token) {
            using(var res=await Send(action,input,token)) return await res.Content.ReadAsByteArrayAsync();
        }
        public async Task DownloadTo(string action,Row input,Stream destination,CancellationToken token) {
            using(var response=await Send(action,input,token,true))
            using(var source=await response.Content.ReadAsStreamAsync()) {
                await source.CopyToAsync(destination,81920,token);
            }
        }
        public void Dispose() {
            closed = true;
            if (stopServer != null) stopServer.Set();
            if (installedServer != null) {
                installedServer.WaitForExit(15000);
                installedServer.Dispose();
            }
            if (stopServer != null) stopServer.Dispose();
            http.Dispose();
        }
    }
}