# SPDX-License-Identifier: GPL-3.0-or-later
[CmdletBinding()]
param(
    [string] $WebView2Root = $env:WEBVIEW2_SDK_ROOT,
    [string] $Compiler = (Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe')
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..')).Path
if (-not $WebView2Root) {
    $cache = if ($env:NUGET_PACKAGES) { $env:NUGET_PACKAGES } else { Join-Path $HOME '.nuget\packages' }
    $package = Join-Path $cache 'microsoft.web.webview2'
    $WebView2Root = Get-ChildItem -LiteralPath $package -Directory -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match '^\d+\.\d+\.\d+\.\d+$' } |
        Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $WebView2Root) { throw 'Pass -WebView2Root with an unpacked Microsoft.Web.WebView2 NuGet package.' }
$sdk = (Resolve-Path -LiteralPath $WebView2Root).Path
$core = Join-Path $sdk 'lib\net462\Microsoft.Web.WebView2.Core.dll'
$forms = Join-Path $sdk 'lib\net462\Microsoft.Web.WebView2.WinForms.dll'
$loader = Join-Path $sdk 'runtimes\win-x64\native\WebView2Loader.dll'
$license = Join-Path $sdk 'LICENSE.txt'
$notice = Join-Path $sdk 'NOTICE.txt'
$assets = Join-Path $root 'dist\assets'
$examples = Join-Path $root 'examples'
foreach ($file in @($Compiler, $core, $forms, $loader, $license, $notice)) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing build dependency $file" }
}
foreach ($file in @('examples\index.html', 'examples\document.html', 'examples\output.js', 'client\index.js',
                    'dist\assets\block.html', 'dist\assets\block.js', 'dist\assets\document.html', 'dist\assets\formula.html')) {
    if (-not (Test-Path -LiteralPath (Join-Path $root $file) -PathType Leaf)) {
        throw "Missing $file. Build the SDK from its repository root before packaging the desktop example."
    }
}

$out = Join-Path $root 'build\demo'
$app = Join-Path $out 'app'
$exe = Join-Path $out 'VulgarDemo.exe'
foreach ($folder in @((Join-Path $root 'build'), $out, $app, (Join-Path $app 'client'))) {
    $item = New-Item -ItemType Directory -Force -Path $folder
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Unsafe output directory $folder" }
}
$compilerArgs = @(
    '/nologo', '/target:winexe', '/optimize+', '/platform:x64', '/codepage:65001',
    "/out:$exe", "/win32manifest:$PSScriptRoot\VulgarDemo.exe.manifest",
    '/reference:System.dll', '/reference:System.Core.dll', '/reference:System.Drawing.dll',
    '/reference:System.Windows.Forms.dll', "/reference:$core", "/reference:$forms",
    '/reference:System.Xml.dll', '/reference:System.Xml.Linq.dll', '/reference:System.Web.Extensions.dll',
    "/reference:$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\WPF\WindowsBase.dll",
    "/reference:$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\WPF\PresentationCore.dll",
    (Join-Path $root 'windows\BlockSvg.cs'), (Join-Path $root 'windows\VectorScene.cs'),
    (Join-Path $PSScriptRoot 'VulgarDemo.cs')
)
& $Compiler @compilerArgs
if ($LASTEXITCODE -ne 0) { throw "C# compilation failed with exit code $LASTEXITCODE." }

Copy-Item -LiteralPath $core,$forms,$loader -Destination $out -Force
Copy-Item -LiteralPath $license -Destination (Join-Path $out 'WebView2-LICENSE.txt') -Force
Copy-Item -LiteralPath $notice -Destination (Join-Path $out 'WebView2-NOTICE.txt') -Force
Copy-Item -LiteralPath (Join-Path $examples 'index.html'),(Join-Path $examples 'document.html'),(Join-Path $examples 'output.js') -Destination $app -Force
Copy-Item -LiteralPath (Join-Path $root 'client\index.js') -Destination (Join-Path $app 'client') -Force

# Replacing only the generated asset tree prevents old hashed chunks being shipped.
$target = Join-Path $app 'assets'
if (Test-Path -LiteralPath $target) {
    $existing = Get-Item -LiteralPath $target -Force
    if ($existing.FullName -ne [IO.Path]::GetFullPath((Join-Path $root 'build\demo\app\assets')) -or
        -not $existing.PSIsContainer -or ($existing.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        (Get-ChildItem -LiteralPath $target -Recurse -Force -Attributes ReparsePoint | Select-Object -First 1)) {
        throw "Unsafe generated asset directory $target"
    }
    Remove-Item -LiteralPath $existing.FullName -Recurse -Force
}
Copy-Item -LiteralPath $assets -Destination $app -Recurse
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'README.md') -Destination $out -Force
Write-Output "Built $exe"
