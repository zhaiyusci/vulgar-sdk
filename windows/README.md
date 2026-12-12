# Outlined block SVG for Windows

`VulgarSdk.BlockSvg.Export(string vectorBlockJson)` returns a complete SVG string. It accepts the version 1 **VectorBlock** produced by the browser editor, the off-screen block renderer or the native C API. The input contains measured line breaks, text baselines, glyph advances, highlights, inline math, display math and equation labels.

## Build the library

Use 64-bit Windows with .NET Framework 4.8. Run this command from the SDK root in PowerShell.

```powershell
.\windows\build.ps1 -Test
```

Reference `build\block-interop\VulgarSdk.BlockSvg.dll` in your .NET Framework project. You can also compile `BlockSvg.cs` and `VectorScene.cs` into your application. The sources use C# 5 and reference System, System.Core, System.Xml, System.Xml.Linq, System.Web.Extensions, WindowsBase and PresentationCore. The bundled build script uses the .NET Framework compiler and requires no NuGet packages.

## Export a block

The JavaScript side supplies one JSON string. Send it through your own application's trusted bridge, or save it as a UTF-8 file.

```js
const json = JSON.stringify(await editor.exportVectorBlock());
// An off-screen renderer can also produce this data.
const anotherJson = JSON.stringify(await renderer.renderVector(savedBlock));
```

From C, `vn_export_vector_block` returns an equivalent UTF-8 JSON string. Release it with `vn_free` after copying it to the host. A saved editable block alone has no measured scene. Render it before requesting an SVG.

```csharp
using System.IO;
using System.Text;
using VulgarSdk;

string vectorBlockJson = File.ReadAllText("block.json");
string svg = BlockSvg.Export(vectorBlockJson);
File.WriteAllText("block.svg", svg, new UTF8Encoding(false));
```

Pass optional viewport dimensions to fit the existing scene into a fixed output area. The dimensions use points. Unspecified dimensions follow the authored width or measured height respectively. Choose `Top`, `Middle` or `Bottom` for vertical placement. The output clips at the inner padding edges and preserves the captured line layout and glyph sizes.

```csharp
string cropped = BlockSvg.Export(vectorBlockJson,
    viewportWidthPt: 220, viewportHeightPt: 72,
    alignment: BlockVerticalAlignment.Middle);
```

To validate a real exported scene and inspect the generated `build\block-interop\block.svg`, run the following after the native block example.

```powershell
.\windows\build.ps1 -Test -VectorBlockPath .\build\installed\samples\block-300.json
```

## Rendering and validation

- Use the same installed fonts as the web editor for best fidelity. WPF resolves only local font families and converts text to paths. It fits each run to its measured advance, preserving the browser's baseline and direction. Unavailable fonts can result in different glyph shapes.
- All dimensions are typographic points. The exporter verifies that the VectorBlock width and height match its scene and padding. It places the outlined content in the requested viewport and adds the block's background and inset border.
- Each formula's path and clipping references are scoped to that formula. DTDs, external glyph references, unsupported SVG elements and invalid coordinates are rejected. Text inside a formula also becomes outlines. No fonts or runtime scripts are required to display the result.
- The limits are 12 Mi characters of input JSON, 10 Mi characters of output SVG, 80,000 scene items and 16,000 characters per text run. Handle conversion errors before updating a saved file or host object.
- Keep the editable block separately for reopening. The returned SVG is the presentation asset.
