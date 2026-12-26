# Vulgar SDK for native hosts

The C ABI embeds an auto-height content block, mixed document or single formula editor in a Qt Widgets or Windows application. All three modes can export PDF or SVG with the widget hidden. The installation includes the public header in `include/vulgar.h` and a complete C host in `examples/example.c`.

Use `vn_create_with_options(mode, assets, parent, "{\"features\":{\"equationNumbering\":false}}")` to open an editor with equation numbering disabled. The same option applies to its PDF, SVG and content block exports. `vn_create` uses the default enabled setting.

Set `features.mathFonts` to `"default"` or `"all"` to select the math font policy. These options are available starting with v0.4.0.

## Build on Windows

Use a C and C++17 toolchain, CMake 3.21 or newer, and a matching Qt 6.8+ kit with Widgets, WebEngineWidgets, Network and PDF, including their dependencies. Run the following commands from the SDK repository root in a Qt developer shell. Set `QtPrefix` to your kit's installation directory.

```powershell
npm ci
npm run build
cmake -S native -B build/native "-DCMAKE_PREFIX_PATH=$QtPrefix" -DCMAKE_BUILD_TYPE=Release
cmake --build build/native --config Release
cmake --install build/native --config Release --prefix build/installed
Set-Location build/installed
windeployqt --release vulgar_embed.dll
```

CMake copies the complete `dist/assets` tree to `build/installed/assets`. If you already have the matching prebuilt assets, set `-DVN_ASSETS_DIR=...` at configure time to the complete assets folder containing `block.html`, `block.js`, `document.html` and `formula.html`. The native runtime uses these local files, so Node.js is only a build dependency.

Deploy the Qt runtime, plugins, WebEngine helper, locales and resources alongside the native library. For outlined SVG (`VN_SVG`), put Poppler's `pdftocairo` executable and its runtime dependencies beside the host executable or on `PATH`.

## Verify native rendering

With the Qt runtime on `PATH` and matching assets in place, run the hidden-widget regression test from the SDK root. It opens all three editors, exports a formula and a long document as SVG and PDF, and checks that pagination includes content outside the initial viewport. For a block it checks saving and reopening, invalid input, formula counting, frame style, automatic height at two widths and exact agreement between the standalone SVG and the page embedded in HTML. The test uses Qt WebEngine and Qt PDF and requires no Poppler installation.

```powershell
cmake -S native -B build/native -DVN_BUILD_TESTS=ON
cmake --build build/native --config Release
ctest --test-dir build/native -C Release -R native_block --output-on-failure
```

## Try the C example

From the installation directory, open one of the supplied launchers or run these commands.

```powershell
.\vn_example.exe assets block --edit
.\vn_example.exe assets paragraph --edit
.\vn_example.exe assets formula --edit
New-Item -ItemType Directory -Force samples
.\vn_example.exe assets block samples
.\vn_example.exe assets paragraph samples
.\vn_example.exe assets formula samples
```

The export examples write 150 pt and 300 pt samples in each format. The block sample saves and reopens a mixed block, checks the two numbered equations, then writes JSON, HTML, PDF and SVG at both widths. On Windows, `--check-host` exercises child-window attachment with a hidden parent. The sample uses both a structured formula and a paragraph with styled text and inline math.

## Link and embed

Add the installation's `include` directory to your include path and link against `lib/vulgar_embed.lib` on Windows. The DLL and its Qt dependencies must be discoverable at runtime. A CMake project can also use `add_subdirectory` on the SDK's `native` directory and link to the `vulgar_embed` target.

```c
#include <stdio.h>
#include "vulgar.h"

int main(void) {
    vn_editor *editor = vn_create(VN_FORMULA, "assets", 0);
    int ok = editor && vn_set_latex(editor, "\\frac{1}{\\sqrt{2}}")
                    && vn_export(editor, VN_PDF, 180.0, 0, "formula.pdf");
    if (!ok) fprintf(stderr, "%s\n", vn_last_error());
    if (editor) vn_destroy(editor);
    vn_shutdown();
    return ok ? 0 : 1;
}
```

Pass a path to the dedicated installed assets directory. The example resolves `assets` against the working directory. Each editor runs an off-the-record WebEngine profile and serves its static assets on a local loopback port.

For a Win32 child window, pass the parent HWND as the third argument to `vn_create`. Call `vn_show` when the parent is shown or resized, using Qt device-independent pixels. A Qt Widgets host can pass zero and place the borrowed `QWidget` from `vn_qwidget` into a layout. Keep the parent alive until `vn_destroy` returns.

When measuring typing latency, time the first load, interactive editing and export separately. The browser benchmark (`npm run bench:editing`) measures editing after initial layout. For native integrations, test the Qt widget at the host's actual size and display scale. Record any graphics overrides such as `--disable-gpu` separately. Software rendering can change the time between input and paint.

Run SDK calls on the GUI thread. A Qt application uses its existing event loop. A Win32 host should call `vn_process_events` from its message loop while the editor is visible. Synchronous load and export functions process events while waiting. A reentrant call on a busy editor reports an error. Read the borrowed UTF-8 string returned by `vn_last_error` immediately after a failure. Destroy every editor and call `vn_shutdown` before unloading the DLL.

## Exchange content and render

Use `vn_set_text` for a plain paragraph in `VN_DOCUMENT` or `VN_BLOCK` mode, or `vn_set_latex` in `VN_FORMULA` mode. `vn_load` accepts UTF-8 JSON in the corresponding native format, `.vblock`, `.vulgar` or `.vulgar-math`. Save editable JSON with `vn_save` and free that returned string with `vn_free`. The host controls persistence.

`vn_set_layout_width` controls the widget's editing width. In document and formula modes each `vn_export` call chooses its own width in typographic points (72 per inch). A height of zero fits content to one sheet. A positive PDF height paginates longer documents. Both SVG formats use height zero. `VN_SVG_PAGE` returns the original SVG page used in HTML and PDF, with positioned text and the formula outlines. It needs no Poppler installation. Body fonts must be available to the SVG viewer. The existing `VN_SVG` option converts the same page to outlines with Poppler for readers without those fonts. Raster images remain raster images. Nonzero dimensions range from 1 to 14,400 pt. A formula that cannot fit within the requested measure can produce a layout error.

## Content blocks

Use `VN_BLOCK` to preserve the authored width, padding, typography, frame colors and equation offset along with the native document. Height always follows the content. The block accepts either a saved block from `vn_save` or a native document from `VN_DOCUMENT`. A successful load replaces the previous content.

```c
#include "vulgar.h"
#include <stdio.h>

int main(void) {
    vn_editor *block = vn_create(VN_BLOCK, "assets", 0);
    int count = 0;
    int ok = block && vn_set_text(block, "A measured content block.")
        && vn_set_layout_width(block, 280)
        && vn_set_block_style(block, "{\"paddingPt\":8,\"fillColor\":\"#f4f7ff\",\"equationNumberOffset\":0}")
        && vn_measure_equation_count(block, &count);
    char *json = ok ? vn_export_vector_block(block) : NULL;
    if (json) puts(json);
    else fprintf(stderr, "%s\n", vn_last_error());
    ok = json != NULL;
    vn_free(json);
    if (block) vn_destroy(block);
    vn_shutdown();
    return ok ? 0 : 1;
}
```

- `vn_set_block_style` takes a JSON object containing the `BlockStyle` fields to change. Supply `equationNumberOffset` as the count of numbered equations before this block. Use `vn_measure_equation_count` to calculate the increment for the next block without generating graphics.
- `vn_export_vector_block` returns the complete `VectorBlock` JSON, including the editable document, LaTeX, dimensions, count and `vectorScene`. Scene coordinates are points relative to the unpadded area. Text uses baseline positions. Rectangles and formula SVGs use their top edges. On Windows the SDK's `windows/BlockSvg.cs` and `windows/VectorScene.cs` convert this JSON to a standalone outlined SVG.
- `vn_export_block_html` returns a self-contained HTML snapshot. Both it and `vn_export_vector_block` return UTF-8 strings owned by the caller. Pass each to `vn_free` once. Neither method requires Poppler.
- For a PDF or a PDF-derived SVG use `vn_export(block, VN_PDF, 0, 0, "block.pdf")` or `vn_export(block, VN_SVG, 0, 0, "block.svg")`. Width zero uses the block's authored width. You can also pass its exact current width. Call `vn_set_layout_width` to reflow the content before exporting. Height must be zero.
