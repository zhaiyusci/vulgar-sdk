# SPDX-License-Identifier: GPL-3.0-or-later
[CmdletBinding()]
param(
    [switch] $Test,
    [string] $VectorBlockPath,
    [string] $Compiler = (Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe')
)
$ErrorActionPreference = 'Stop'
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$out = Join-Path $root 'build\block-interop'
[void](New-Item -ItemType Directory -Force -Path $out)
$dll = Join-Path $out 'VulgarSdk.BlockSvg.dll'
$refs = @(
    '/nologo', '/optimize+', '/codepage:65001', '/reference:System.dll', '/reference:System.Core.dll',
    '/reference:System.Xml.dll', '/reference:System.Xml.Linq.dll', '/reference:System.Web.Extensions.dll',
    "/reference:$framework\WPF\WindowsBase.dll", "/reference:$framework\WPF\PresentationCore.dll"
)
& $Compiler @refs '/target:library' "/out:$dll" "$PSScriptRoot\BlockSvg.cs" "$PSScriptRoot\VectorScene.cs"
if ($LASTEXITCODE -ne 0) { throw "Could not build $dll" }
Write-Output "Built $dll"
if ($Test -or $VectorBlockPath) {
    $testExe = Join-Path $out 'BlockSvgTests.exe'
    & $Compiler @refs '/target:exe' "/out:$testExe" "/reference:$dll" "$PSScriptRoot\tests\BlockSvgTests.cs"
    if ($LASTEXITCODE -ne 0) { throw 'Could not build the block SVG tests.' }
    if ($VectorBlockPath) {
        & $testExe (Resolve-Path -LiteralPath $VectorBlockPath).Path (Join-Path $out 'block.svg')
    } else {
        & $testExe
    }
    if ($LASTEXITCODE -ne 0) { throw 'Block SVG tests failed.' }
}
