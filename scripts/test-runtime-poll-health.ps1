$ErrorActionPreference = 'Stop'
# Load only the pure helper; do not dispatch a runtime action during tests.
$parseErrors = $null
$tokens = $null
$path = Join-Path $PSScriptRoot 'ShirosRuntime.ps1'
$tree = [System.Management.Automation.Language.Parser]::ParseFile($path, [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count) { throw ($parseErrors | Out-String) }
$helper = $tree.FindAll({ param($node)
    $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
    $node.Name -eq 'Get-ShirosPollFreshness'
}, $true)[0]
Invoke-Expression $helper.Extent.Text
foreach ($case in @(
    @(1000, 1000, $true), @(880, 1000, $true), @(879, 1000, $false),
    @(0, 1000, $false), @($null, 1000, $false), @('invalid', 1000, $false),
    @(1010, 1000, $false), @('1e3', 1000, $true)
)) {
    $result = Get-ShirosPollFreshness $case[0] $case[1]
    if ($result.ok -ne $case[2]) { throw "Unexpected freshness for timestamp $($case[0])" }
}
$stateHelper = $tree.FindAll({ param($node)
    $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
    $node.Name -eq 'Get-ShirosTunnelState'
}, $true)[0]
Invoke-Expression $stateHelper.Extent.Text
# Simulate the official CLI reporting an old success as healthy. No process,
# network, credential or runtime action is used by these integration cases.
$TunnelClient = $PSCommandPath
function Get-ShirosTunnelConfig { [pscustomobject]@{ Alias = 'test'; HealthFile = 'unused' } }
function Get-Process { [pscustomobject]@{ Id = 123 } }
function Remove-SensitiveText { param($Text) $Text }
function Invoke-NativeCapture {
    param($FilePath, $Arguments)
    if ($Arguments[0] -eq 'runtimes') {
        return [pscustomobject]@{ ExitCode = 0; Output = '{"ready":true,"healthy":true,"local":{"control_plane_poll_health":{"state":"healthy"}}}' }
    }
    if ($script:FailProbe) { throw 'Simulated metrics failure' }
    $payload = @{
        healthz = @{ ok = $true }; readyz = @{ ok = $true }
        control_plane_poll = @{ ok = $true; value = $script:PollTimestamp }
    }
    [pscustomobject]@{ ExitCode = 0; Output = ($payload | ConvertTo-Json -Depth 4) }
}
$script:FailProbe = $false
$script:PollTimestamp = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() - 900
$state = Get-ShirosTunnelState
if ($state.control_plane_poll -or $state.ready -or $state.healthy) { throw 'Stale poll reported healthy' }
$script:PollTimestamp = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
$state = Get-ShirosTunnelState
if (-not ($state.control_plane_poll -and $state.ready -and $state.healthy)) { throw 'Fresh poll rejected' }
$script:FailProbe = $true
$state = Get-ShirosTunnelState
if ($state.control_plane_poll -or $state.ready -or $state.healthy) { throw 'Failed metrics probe retained healthy state' }
Write-Output 'PowerShell syntax, 8 timestamp cases and 3 tunnel health regression cases passed.'
