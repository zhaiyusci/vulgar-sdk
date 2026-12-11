# Vulgar SDK for native hosts

The C ABI embeds a mixed document editor or a single formula editor in a Qt Widgets or Windows application. Both modes can export PDF or SVG with the widget hidden. The installation includes the public header in `include/vulgar.h` and a complete C host in `examples/example.c`.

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

CMake copies the complete `dist/assets` tree to `build/installed/assets`. If you already have the matching prebuilt assets, set `-DVN_ASSETS_DIR=...` at configure time to the folder containing `document.html` and `formula.html`. The native runtime uses these local files, so Node.js is only a build dependency.

Deploy the Qt runtime, plugins, WebEngine helper, locales and resources alongside the native library. For SVG export, put Poppler's `pdftocairo` executable and its runtime dependencies beside the host executable or on `PATH`.

## Try the C example

From the installation directory, open one of the supplied launchers or run these commands.

```powershell
.\vn_example.exe assets paragraph --edit
.\vn_example.exe assets formula --edit
New-Item -ItemType Directory -Force samples
.\vn_example.exe assets paragraph samples
.\vn_example.exe assets formula samples
```

The export examples write 150 pt and 300 pt samples in each format. On Windows, `--check-host` exercises child-window attachment with a hidden parent. The sample uses both a structured formula and a paragraph with styled text and inline math.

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

Run SDK calls on the GUI thread. A Qt application uses its existing event loop. A Win32 host should call `vn_process_events` from its message loop while the editor is visible. Synchronous load and export functions process events while waiting. A reentrant call on a busy editor reports an error. Read the borrowed UTF-8 string returned by `vn_last_error` immediately after a failure. Destroy every editor and call `vn_shutdown` before unloading the DLL.

## Exchange content and render

Use `vn_set_text` for a plain paragraph in `VN_DOCUMENT` mode, or `vn_set_latex` in `VN_FORMULA` mode. `vn_load` accepts UTF-8 JSON in the corresponding native format, `.vulgar` or `.vulgar-math`. Save editable JSON with `vn_save` and free that returned string with `vn_free`. The host controls persistence.

`vn_set_layout_width` controls the widget's editing width. Each `vn_export` call chooses its own width in typographic points (72 per inch). A height of zero fits content to one sheet. A positive PDF height paginates longer documents. SVG uses height zero and converts the single PDF page to outlines with Poppler. Raster images remain raster images. Nonzero dimensions range from 1 to 14,400 pt. A formula that cannot fit within the requested measure can produce a layout error.
