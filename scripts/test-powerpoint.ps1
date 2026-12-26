# SPDX-License-Identifier: GPL-3.0-or-later
[CmdletBinding()]
param(
    [string] $TormulaextRoot = (Join-Path $PSScriptRoot '..\..\Tormulaext'),
    [string] $MSBuild = 'C:\Program Files\Microsoft Visual Studio\18\Community\MSBuild\Current\Bin\MSBuild.exe'
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$office = (Resolve-Path -LiteralPath $TormulaextRoot).Path
$project = Join-Path $office 'src\Tormulaext.PowerPoint.AddIn\Tormulaext.PowerPoint.AddIn.csproj'
$compiler = Join-Path (Split-Path $MSBuild) 'Roslyn\csc.exe'
$manifest = Join-Path $root 'examples\windows\VulgarDemo.exe.manifest'
$check = Join-Path $root 'build\powerpoint-tests'
$run = Join-Path $check ([guid]::NewGuid().ToString('N'))
$out = Join-Path $run 'out'
$obj = Join-Path $run 'obj'
foreach ($file in @($project, $MSBuild, $compiler, $manifest, (Join-Path $root 'dist\powerpoint\document.html'))) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing $file" }
}
foreach ($folder in @($check, $run, $out, $obj)) {
    $item = New-Item -ItemType Directory -Force -Path $folder
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Invalid test folder $folder" }
}
# Exercise the actual assembly and its resources. Do not register an add-in or sign a release.
$options = @(
    '/t:Build', '/p:Configuration=Debug', '/p:EnableVstoProjectRegistration=false',
    '/p:SignManifests=false', '/p:GenerateManifests=false', '/p:ManifestCertificateThumbprint=',
    '/p:ManifestKeyFile=', '/p:RegisterForComInterop=false', '/p:PrepareForRunDependsOn=CopyFilesToOutputDirectory',
    "/p:OutputPath=$out/", "/p:IntermediateOutputPath=$obj/", "/p:BaseIntermediateOutputPath=$obj/",
    "/p:VulgarSdkRoot=$root", '/nologo', '/v:minimal', '/nodeReuse:false'
)
$targets = Join-Path $office 'src\Tormulaext.Shared\VulgarSdk.targets'
if ((Test-Path -LiteralPath $targets) -and (Select-String -LiteralPath $targets -SimpleMatch '<_OfficeWebAssets>' -Quiet)) {
    $web = Join-Path $run 'web'
    & node (Join-Path $PSScriptRoot 'powerpoint-test-assets.cjs') $office $web
    if ($LASTEXITCODE -ne 0) { throw 'Could not stage the PowerPoint test resources.' }
    $options += @("/p:_OfficeWebAssets=$web", "/p:_VulgarVectorScene=$root\windows\VectorScene.cs")
}
& $MSBuild $project @options
if ($LASTEXITCODE -ne 0) { throw 'Could not build the PowerPoint host.' }
if ((Get-Content -LiteralPath "$out\web\asset-version.txt" -Raw).Trim() -cnotmatch '^[a-f0-9]{16}$') { throw 'Invalid WebView2 resource version.' }
foreach ($relative in @('document.html','vulgar-sdk\block.js','vulgar-sdk\mathjax-config.js','vulgar-sdk\plate.css')) {
    $source = if ($relative -eq 'document.html') { "$root\dist\powerpoint\document.html" } else { "$root\dist\assets\$(Split-Path $relative -Leaf)" }
    if ((Get-FileHash -LiteralPath $source).Hash -ne (Get-FileHash -LiteralPath "$out\web\$relative").Hash) { throw "Incorrect host asset $relative" }
}
# WPF font outlining and WebView2 must share a stable DPI awareness for the
# entire process, just as they do inside the Office host.
foreach ($name in @('EditorClose','EditorReuse')) {
    $exe = Join-Path $out "$name.exe"
    $program = Join-Path $office "tests\$name\Program.cs"
    # Older host fixtures read the visible equation number from CHTML.
    # Read the equivalent SVG glyphs in a test-local copy. Preserve the
    # expected strings, save gate and delayed numbering assertions.
    $oldLabel = "Array.from(document.querySelectorAll('#plateMount [data-math-id=fixture-eq] mjx-labels mjx-mtd'), cell => cell.textContent).join('')"
    $source = [IO.File]::ReadAllText($program)
    if ($source.Contains($oldLabel)) {
        $svgLabel = "Array.from(document.querySelectorAll('#plateMount [data-math-id=fixture-eq] svg[data-labels] :is(use[data-c],text)'), e => e.hasAttribute('data-c') ? String.fromCodePoint(parseInt(e.getAttribute('data-c'),16)) : e.textContent).join('')"
        $program = Join-Path $run "$name.cs"
        [IO.File]::WriteAllText($program, $source.Replace($oldLabel,$svgLabel), [Text.UTF8Encoding]::new($true))
    }
    $argsForCompiler = @('/nologo','/platform:x64','/langversion:7.3','/target:exe',"/win32manifest:$manifest",
        "/out:$exe",'/reference:System.dll','/reference:System.Drawing.dll','/reference:System.Core.dll',
        '/reference:System.Windows.Forms.dll',"/reference:$out\Tormulaext.PowerPoint.AddIn.dll",
        "/reference:$out\Microsoft.Web.WebView2.Core.dll", "/reference:$out\Microsoft.Web.WebView2.WinForms.dll",
        $program)
    $shared = Join-Path $office "tests\$name\SharedRender.cs"
    if (Test-Path -LiteralPath $shared -PathType Leaf) { $argsForCompiler += $shared }
    & $compiler @argsForCompiler
    if ($LASTEXITCODE -ne 0) { throw "Compilation failed for $name" }
    $log = Join-Path $check "$name.log"
    $errors = Join-Path $check "$name-errors.log"
    $process = Start-Process -FilePath $exe -WorkingDirectory $out -WindowStyle Hidden -PassThru -RedirectStandardOutput $log -RedirectStandardError $errors
    if (-not $process.WaitForExit(150000)) {
        $process.Kill()
        throw "Test timed out, see $log"
    }
    Get-Content -LiteralPath $log, $errors
    if ($process.ExitCode -ne 0) { throw "Failed $name" }
}
