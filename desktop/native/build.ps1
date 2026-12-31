param(
    [string]$ProjectRoot = (Join-Path $PSScriptRoot '..\..'),
    [string]$OutputDirectory
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $ProjectRoot).Path
if (!$OutputDirectory) { $OutputDirectory = Join-Path $root 'dist\native' }
$output = [IO.Directory]::CreateDirectory($OutputDirectory).FullName
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$csc = Join-Path $framework 'csc.exe'
$refs = @(
    'System.dll','System.Core.dll','System.Drawing.dll','System.Net.Http.dll',
    'System.Web.Extensions.dll','System.Windows.Forms.dll','System.Xaml.dll',
    'WPF\WindowsBase.dll','WPF\PresentationCore.dll','WPF\PresentationFramework.dll'
)
$target = Join-Path $output 'ShirOS.Native.exe'
$staging = Join-Path $output ('.build-' + [Guid]::NewGuid().ToString('N'))
$null = [IO.Directory]::CreateDirectory($staging)
try {
    $compiled = Join-Path $staging 'ShirOS.Native.exe'
    $arguments = @('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',
        ('/out:'+$compiled),('/win32icon:'+(Join-Path $root 'desktop\shiros-icon.ico')),
        ('/win32manifest:'+(Join-Path $PSScriptRoot 'app.manifest')),
        ('/resource:'+(Join-Path $PSScriptRoot 'Theme.xaml')+',Theme.xaml'))
    $python = Join-Path $root '.venv\Scripts\python.exe'
    $version = & $python -c "import tomllib,sys; print(tomllib.load(open(sys.argv[1],'rb'))['project']['version'])" (Join-Path $root 'pyproject.toml')
    if ($LASTEXITCODE -ne 0 -or $version -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid ShirOS version.' }
    $assemblyInfo = Join-Path $staging 'AssemblyInfo.cs'
    [IO.File]::WriteAllLines($assemblyInfo, @(
        'using System.Reflection;',
        '[assembly: AssemblyTitle("ShirOS Native")]',
        '[assembly: AssemblyProduct("ShirOS")]',
        ('[assembly: AssemblyVersion("' + $version + '.0")]'),
        ('[assembly: AssemblyInformationalVersion("' + $version + '")]')
    ))
    $arguments += $assemblyInfo
    foreach ($banner in @('art-library-still-life.webp','personal-writing-desk.webp')) {
        $source = Join-Path (Join-Path $root 'src\shiros\apps\web') $banner
        $converted = Join-Path $staging ($banner + '.jpg')
        & $python -c "from PIL import Image; import sys; Image.open(sys.argv[1]).convert('RGB').save(sys.argv[2], 'JPEG', quality=94)" $source $converted
        if ($LASTEXITCODE -ne 0) { throw "Could not convert banner $banner" }
        $arguments += '/resource:' + $converted + ',' + $banner
    }
    foreach ($ref in $refs) { $arguments += '/reference:'+(Join-Path $framework $ref) }
    $arguments += (Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.cs' -File | Sort-Object Name | ForEach-Object FullName)
    & $csc @arguments
    if ($LASTEXITCODE -ne 0) { throw "Native build failed ($LASTEXITCODE)." }

    $requirements = Join-Path $PSScriptRoot 'requirements-native.txt'
    if (Test-Path -LiteralPath $requirements) {
        $python = Join-Path $root '.venv\Scripts\python.exe'
        & $python -c "from importlib.metadata import distributions; import pathlib,sys; installed={p.metadata['Name'].lower().replace('_','-'):p.version for p in distributions() if p.metadata['Name']}; lines=pathlib.Path(sys.argv[1]).read_text(encoding='utf-8-sig').splitlines(); sys.exit(any(installed.get(k.lower().replace('_','-'))!=v for k,v in (x.strip().split('==') for x in lines if x.strip() and not x.startswith('#'))))" $requirements 2>$null
        if ($LASTEXITCODE -ne 0) {
            & uv pip install --python $python -r $requirements
            if ($LASTEXITCODE -ne 0) { throw 'Could not install native file preview dependencies.' }
        }
    }
    foreach ($item in @('FileLibraryImage.py','requirements-native.txt')) {
        $source = Join-Path $PSScriptRoot $item
        if (Test-Path -LiteralPath $source) { Copy-Item -LiteralPath $source -Destination $output -Force }
    }
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'App.config') -Destination ($target + '.config') -Force
    if ([IO.File]::Exists($target)) { [IO.File]::Replace($compiled,$target,[System.Management.Automation.Language.NullString]::Value) }
    else { [IO.File]::Move($compiled,$target) }
    Write-Output $target
} finally {
    foreach ($tmp in @('ShirOS.Native.exe','AssemblyInfo.cs','personal-writing-desk.webp.jpg','art-library-still-life.webp.jpg')) { [IO.File]::Delete((Join-Path $staging $tmp)) }
    [IO.Directory]::Delete($staging)
}
