param(
    [string]$ProjectRoot = (Join-Path $PSScriptRoot '..\..'),
    [string]$OutputDirectory,
    [string]$PreparedRuntime,
    [string]$InnoCompiler
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $ProjectRoot).Path
if (!$OutputDirectory) { $OutputDirectory = Join-Path $root 'dist\native' }
$binary = & (Join-Path $PSScriptRoot 'build.ps1') -ProjectRoot $root -OutputDirectory $OutputDirectory
$payload = $PreparedRuntime
if (!$payload) { $payload = Join-Path $env:TEMP ('ShirOS-native-package-' + [Guid]::NewGuid().ToString('N')) }
try {
    $options = @('--project',$root,'--output',$OutputDirectory,'--payload',$payload,'--binary',$OutputDirectory)
    if ($PreparedRuntime) { $options += '--prepared' }
    if ($InnoCompiler) { $options += '--iscc',$InnoCompiler }
    & (Join-Path $root '.venv\Scripts\python.exe') (Join-Path $PSScriptRoot 'Package.py') @options
    if ($LASTEXITCODE -ne 0) { throw "Installer build failed ($LASTEXITCODE)." }
    Get-ChildItem -LiteralPath $OutputDirectory -Filter 'ShirOS-Native-*-Setup.exe' | ForEach-Object FullName
} finally {
    if (!$PreparedRuntime -and (Test-Path -LiteralPath $payload)) {
        $resolved = (Resolve-Path -LiteralPath $payload).Path
        $expected = [IO.Path]::GetFullPath($env:TEMP).TrimEnd('\') + '\ShirOS-native-package-'
        if ($resolved.StartsWith($expected,[StringComparison]::OrdinalIgnoreCase)) {
            Remove-Item -LiteralPath $resolved -Recurse -Force
        }
    }
}
