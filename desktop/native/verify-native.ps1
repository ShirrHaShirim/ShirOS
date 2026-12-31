[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$AssemblyPath,
    [Parameter(Mandatory)][string]$Root,
    [string]$ReportPath,
    [switch]$FixtureAccounts
)
$ErrorActionPreference = 'Stop'
if ([Threading.Thread]::CurrentThread.GetApartmentState() -ne 'STA') { throw 'Launch powershell.exe with -STA.' }
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase, System.Xaml
$wpfRefs = [Windows.Window].Assembly.Location, [Windows.Media.Visual].Assembly.Location, [Windows.DependencyObject].Assembly.Location, [System.Xaml.XamlReader].Assembly.Location
Add-Type -ReferencedAssemblies $wpfRefs -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
public static class NativeProbe {
    public static List<DependencyObject> Tree(DependencyObject root) {
        var result = new List<DependencyObject>(); var queue = new Queue<DependencyObject>(); queue.Enqueue(root);
        while (queue.Count > 0) {
            var node = queue.Dequeue(); result.Add(node);
            for (int i = 0; i < VisualTreeHelper.GetChildrenCount(node); i++) queue.Enqueue(VisualTreeHelper.GetChild(node, i));
        }
        return result;
    }
    public static void SubmitText(Window owner, Button open, string label, string value, string[] buttons) {
        bool submitted = false;
        Exception failure = null;
        var started = DateTime.UtcNow;
        var timer = new System.Windows.Threading.DispatcherTimer();
        timer.Interval = TimeSpan.FromMilliseconds(120);
        timer.Tick += delegate {
            if (owner.OwnedWindows.Count == 0) return;
            Window dialog = owner.OwnedWindows[0];
            if (!dialog.IsVisible) return;
            try {
                if (DateTime.UtcNow - started > TimeSpan.FromSeconds(12)) throw new TimeoutException("The editor did not finish saving.");
                if (submitted) return;
                dialog.UpdateLayout();
                TextBox name = null; Button save = null;
                foreach (var control in Tree(dialog)) {
                    var field = control as TextBox;
                    if (field != null && System.Windows.Automation.AutomationProperties.GetName(field) == label) name = field;
                    var action = control as Button;
                    if (action != null && Array.IndexOf(buttons, action.Content as string) >= 0) save = action;
                }
                if (name == null || save == null) throw new InvalidOperationException("Required editor control missing.");
                name.Text = value; submitted = true; Click(save);
            } catch (Exception e) { failure = e; timer.Stop(); dialog.Close(); }
        };
        timer.Start();
        try { Click(open); } finally { timer.Stop(); }
        if (failure != null) throw failure;
        if (!submitted) throw new InvalidOperationException("The editor did not open.");
    }
    public static void InspectSettings(Window owner, Button button) {
        bool found = false;
        var timer = new System.Windows.Threading.DispatcherTimer();
        timer.Interval = TimeSpan.FromMilliseconds(100);
        timer.Tick += delegate {
            if (owner.OwnedWindows.Count == 0) return;
            Window settings = owner.OwnedWindows[0];
            if (!settings.IsVisible) return;
            var tree = Tree(settings);
            found = (settings.Title.Contains("设置") || settings.Title.ToLowerInvariant().Contains("settings")) && tree.Exists(n => n is Button);
            timer.Stop();
            settings.Close();
        };
        timer.Start();
        try {
            Click(button);
            if (!found && owner.OwnedWindows.Count > 0) {
                var frame = new System.Windows.Threading.DispatcherFrame();
                var limit = new System.Windows.Threading.DispatcherTimer();
                int waits = 0;
                limit.Interval = TimeSpan.FromMilliseconds(100);
                limit.Tick += delegate { if (found || ++waits > 40) { limit.Stop(); frame.Continue = false; } };
                limit.Start(); System.Windows.Threading.Dispatcher.PushFrame(frame);
            }
        } finally { timer.Stop(); }
        if (!found) throw new InvalidOperationException("Could not inspect the native settings window.");
    }
    public static void Click(Button b) {
        if (b == null || !b.IsEnabled || !b.IsVisible) throw new InvalidOperationException("Control unavailable.");
        b.RaiseEvent(new RoutedEventArgs(Button.ClickEvent, b));
    }
}
'@
[Threading.SynchronizationContext]::SetSynchronizationContext([Windows.Threading.DispatcherSynchronizationContext]::new())
$sha=[Security.Cryptography.SHA256]::Create()
try { $hash=[BitConverter]::ToString($sha.ComputeHash([IO.File]::ReadAllBytes($AssemblyPath))).Replace('-','') } finally { $sha.Dispose() }
$assembly = [Reflection.Assembly]::LoadFrom((Resolve-Path $AssemblyPath))
$shellType = $assembly.GetType('ShirOS.Native.Shell', $true)
$routeType = $assembly.GetType('ShirOS.Native.Route', $true)
$flags = [Reflection.BindingFlags]'Instance,NonPublic,Public'
$results = New-Object 'Collections.Generic.List[object]'
$window = [Activator]::CreateInstance($shellType, @($Root))
$window.ShowInTaskbar = $false
$window.ShowActivated = $false
$window.WindowStartupLocation = 'Manual'
$window.Left = -20000
$window.Top = 0
$window.Width = 1320
$window.Height = 870
function Get-Field([string]$key) { return ,$shellType.GetField($key, $flags).GetValue($window) }
$body = Get-Field body
$nav = Get-Field nav
function Check([string]$id, [scriptblock]$test) {
    $t = [Diagnostics.Stopwatch]::StartNew()
    try { $null = & $test; $status = 'pass'; $reason = '' }
    catch { $status = 'fail'; $reason = $_.Exception.GetBaseException().Message }
    $results.Add([pscustomobject]@{check=$id; status=$status; ms=$t.ElapsedMilliseconds; reason=$reason})
    Write-Host ("{0,-4} {1} {2}" -f $status,$id,$reason)
}
function Pump {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    do {
        [Windows.Threading.Dispatcher]::CurrentDispatcher.Invoke([Windows.Threading.DispatcherPriority]::Background,[Action]{})
        if ($timer.Elapsed.TotalSeconds -gt 100) { throw 'Timed out while rendering the page.' }
        if ($null -eq $body.Content -or $body.Content -is [Windows.Controls.TextBlock]) { Start-Sleep -Milliseconds 45 }
    } while ($null -eq $body.Content -or $body.Content -is [Windows.Controls.TextBlock])
    $window.UpdateLayout()
    $tree = [NativeProbe]::Tree($body.Content)
    $labels = @($tree | Where-Object { $_ -is [Windows.Controls.TextBlock] })
    if ($labels.Count -lt 1) { throw 'The page has no readable WPF content.' }
    if ($labels[0].Text -in @('无法加载','Page unavailable','Could not load','Load failed')) {
        $errorText = ($labels | Select-Object -Skip 1 -First 1).Text
        if ($errorText -match '请求失败 \(\d+\) [a-zA-Z0-9_]+') { throw $Matches[0] }
        throw 'The error page was rendered.'
    }
    if ($tree | Where-Object { $_ -is [Windows.Controls.WebBrowser] -or $_.GetType().FullName -match 'WebView|CefSharp' } | Select-Object -First 1) { throw 'An embedded browser control is present.' }
}
function Expect([string]$page,[string]$kind='') {
    $r = Get-Field route
    if ($r.Page -ne $page -or ($kind -and $r.Kind -ne $kind)) { throw 'Navigation reached an unexpected page.' }
}
function Go([string]$page,[string]$kind='', [string]$filter='', [string]$id='') {
    $r = [Activator]::CreateInstance($routeType, @($page,$kind,$id,$kind))
    $r.Filter = $filter
    $null = $shellType.GetMethod('Go',$flags).Invoke($window,@($r))
    Pump
    Expect $page $kind
}
function Read-FirstRow([string]$action, [hashtable]$query) {
    $session = [IO.File]::ReadAllText((Join-Path $Root '.local\browser-session\session.json')) | ConvertFrom-Json
    $port = [int]$session.port
    if ($port -lt 1024 -or $port -gt 65535) { throw 'Invalid loopback session port.' }
    $client = New-Object Net.WebClient
    try {
        $client.Proxy = $null
        $client.Encoding = [Text.Encoding]::UTF8
        $client.Headers['Content-Type'] = 'application/json'
        $client.Headers['X-Shiros-Token'] = $session.token
        $response = $client.UploadString("http://127.0.0.1:$port/ui-api/$action", 'POST', ($query | ConvertTo-Json -Compress))
        return @(($response | ConvertFrom-Json).items)[0]
    } finally { $client.Dispose() }
}
function Check-Detail([string]$kind) {
    $id = "detail/$kind"
    $query = @{limit=1}
    $action = switch ($kind) {
        'memory' { 'library' }
        'music' { $query.kind='recording'; 'music/list' }
        {$_ -in 'film','literature','people'} { "art/$kind/list" }
        default { $query.domain=$kind; 'art/visual/list' }
    }
    try { $row = Read-FirstRow $action $query }
    catch { Check $id {throw 'Could not fetch a record ID for the detail check.'}; return }
    if ($null -eq $row) {
        $results.Add([pscustomobject]@{check=$id;status='skip';ms=0;reason='No records in this collection.'})
        Write-Host "skip $id (empty collection)"
        return
    }
    Check $id {
        if ($kind -eq 'memory') {
            $key = if ($row.memory_id) {$row.memory_id} else {$row.id}
            Go record '' '' $key
        } else {
            $key = $row.id
            Go artdetail $kind '' $key
        }
        if ((Get-Field route).Id -ne $key) { throw 'Unexpected detail identity.' }
        $titles = @($row.title, $row.name) | Where-Object { $_ }
        if ($titles) {
            $actual = @([NativeProbe]::Tree($body.Content) | Where-Object { $_ -is [Windows.Controls.TextBlock] } | ForEach-Object Text)
            if (!($actual | Where-Object { $_ -in $titles } | Select-Object -First 1)) { throw 'The detail page does not show the selected title.' }
        }
    }
}
function Find-Button([string[]]$names) {
    foreach ($node in [NativeProbe]::Tree($body.Content)) {
        if ($node -isnot [Windows.Controls.Button]) { continue }
        $a = [Windows.Automation.AutomationProperties]::GetName($node)
        if ($a -in $names -or ($node.Content -is [string] -and $node.Content -in $names)) { return ,$node }
    }
    throw 'Expected page action is missing.'
}
$references = @($assembly.GetReferencedAssemblies().Name)
try {
    Check 'binary/wpf' {
        if ('PresentationFramework' -notin $references -or -not $shellType.IsSubclassOf([Windows.Window])) { throw 'The shell is not a WPF Window.' }
        if ($references -match 'WebView|CefSharp|Chromium|Electron') { throw 'The executable references an embedded browser engine.' }
    }
    Check 'window/first-render' { $window.Show(); Pump; Expect memory }
    foreach ($key in @('personal','art','files','review','knowledge','settings','memory')) {
        Check "sidebar/$key" {
            if ($key -eq 'settings' -and $shellType.GetMethod('OpenDesktopSettings',$flags)) {
                [NativeProbe]::InspectSettings($window,$nav[$key])
                Go settings
            } else {
                [NativeProbe]::Click($nav[$key]); Pump; Expect $key
            }
        }
    }
    Check 'history/back' { [NativeProbe]::Click((Get-Field prev)); Pump; Expect settings }
    Check 'history/forward' { [NativeProbe]::Click((Get-Field next)); Pump; Expect memory }
    foreach ($kind in 'diary','ai_diary','person_note','logs') { Check "personal/$kind" { Go archive $kind } }
    Check 'memory/conversations' { Go memory conversations }
    Check 'personal/finance' { Go finance }
    foreach ($kind in 'music','literature','film','painting','sculpture','photography','architecture','stage','people','listening') {
        Check "art/$kind" { Go artlist $kind }
    }
    Check 'art/home-shelves' {
        [NativeProbe]::Click($nav['art']); Pump
        $deadline = [DateTime]::UtcNow.AddSeconds(90)
        do {
            [Windows.Threading.Dispatcher]::CurrentDispatcher.Invoke([Windows.Threading.DispatcherPriority]::Background,[Action]{})
            $blocks = @([NativeProbe]::Tree($body.Content) | Where-Object { $_ -is [Windows.Controls.TextBlock] })
            if ($blocks | Where-Object Text -in @('读取未完成','Could not load','Load failed')) { throw 'A gallery shelf failed to load.' }
            $loading = $blocks | Where-Object Text -in @('正在读取…','Loading…','Loading...') | Select-Object -First 1
            if (!$loading) { break }
            $loading.BringIntoView()
            Start-Sleep -Milliseconds 100
        } while ([DateTime]::UtcNow -lt $deadline)
        if ($loading) { throw 'A gallery shelf never finished loading after scrolling into view.' }
        if (!($blocks | Where-Object { $_.Text -match '[0-9]' } | Select-Object -First 1)) { throw 'Gallery totals are missing.' }
    }
    Check 'art/home-to-wishlist' { [NativeProbe]::Click($nav['art']); Pump; [NativeProbe]::Click((Find-Button @('Wishlist','愿望单'))); Pump; Expect artlist wishlist }
    Check 'art/wishlist' { Go artlist wishlist wish }
    Check 'art/featured' { Go artlist shelf featured }
    Check 'art/frequent' { Go artlist shelf frequent }
    foreach ($filter in 'reading','read') { Check "literature/$filter" { Go artlist literature $filter } }
    foreach ($kind in 'memory','music','literature','film','people','painting','sculpture','photography','architecture','stage') { Check-Detail $kind }
    if ($FixtureAccounts) {
        if (!(Test-Path (Join-Path $Root 'synthetic-native-fixture'))) { throw 'A dedicated synthetic fixture root is required.' }
        Check 'fixture/account/native-form' {
            Go finance
            [NativeProbe]::SubmitText($window,(Find-Button @('添加账户')),'账户名称','Native verification account',@('保存','创建账户'))
            $deadline = [DateTime]::UtcNow.AddSeconds(12)
            do {
                Pump
                $saved = [NativeProbe]::Tree($body.Content) | Where-Object { $_ -is [Windows.Controls.TextBlock] -and $_.Text -eq 'Native verification account' } | Select-Object -First 1
                if ($null -ne $saved) { break }
                Start-Sleep -Milliseconds 80
            } while ([DateTime]::UtcNow -lt $deadline)
            if (!$saved) { throw 'The synthetic account did not appear after saving the native form.' }
        }
        foreach ($artKind in 'painting','photography','architecture','sculpture','stage','film','literature') {
            Check "fixture/create/$artKind" {
                Go artlist $artKind
                $newTitle = 'WPF verification ' + $artKind
                [NativeProbe]::SubmitText($window,(Find-Button @('新建作品')),'作品名称',$newTitle,@('保存资料','保存'))
                Pump
                $row = Read-FirstRow ("art/"+$(if ($artKind -in 'film','literature') {$artKind} else {'visual'})+"/list") $(if ($artKind -in 'film','literature') {@{query=$newTitle;limit=1}} else {@{domain=$artKind;query=$newTitle;limit=1}})
                if (!$row -or $row.title -ne $newTitle) { throw 'The saved record did not survive an independent query.' }
            }
        }
        Check 'fixture/account/read-after-save' {
            Go finance
            $visible = @([NativeProbe]::Tree($body.Content) | Where-Object { $_ -is [Windows.Controls.TextBlock] } | ForEach-Object Text)
            if ('Native verification account' -notin $visible) { throw 'Synthetic account missing in the WPF finance page.' }
        }
    }
} finally {
    $window.Close()
    if ($ReportPath) {
        $report = [ordered]@{time_utc=[DateTime]::UtcNow.ToString('o'); sha256=$hash; checks=$results.ToArray()}
        [IO.File]::WriteAllText($ReportPath, ($report | ConvertTo-Json -Depth 5), [Text.UTF8Encoding]::new($false))
    }
}
if (@($results | Where-Object status -eq fail).Count) { exit 1 }
