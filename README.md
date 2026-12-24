# Vulgar SDK

Embed a rich document editor or a single-formula editor in a web app. Reflow saved documents at a chosen print width, read the positions of text, images and equations, or render one LaTeX expression to SVG. A separate [C interface](https://github.com/zhaiyusci/vulgar-sdk/blob/v0.7.6/native/README.md) supports Qt and Windows hosts.

[中文快速开始](README.zh-CN.md) · [Runnable example](https://github.com/zhaiyusci/vulgar-sdk/blob/v0.7.6/examples/index.html) · [TypeScript API](client/index.d.ts) · [Releases](https://github.com/zhaiyusci/vulgar-sdk/releases)

## Vulgar SDK v0.7.6

Radicals and tall delimiters now use continuous outlines in the editor, SVG exports and printed PDFs across all 14 math fonts. Floor and ceiling signs follow the same size steps as square brackets, including in DINish and Lete Sans Math.

Zoom blocks and documents up to 1500% to inspect a formula. View zoom leaves saved dimensions and export sizes unchanged. The matrix preview in the math palette also keeps the brackets outside the cells.

[Windows x64 installer](https://github.com/zhaiyusci/vulgar-sdk/releases/download/v0.7.6/VulgarDemo-0.7.6-win-x64-Setup.exe) · [Portable ZIP](https://github.com/zhaiyusci/vulgar-sdk/releases/download/v0.7.6/VulgarDemo-0.7.6-win-x64.zip) · [Browser SDK](https://github.com/zhaiyusci/vulgar-sdk/releases/download/v0.7.6/vulgar-sdk-0.7.6.tgz)

Install Vulgar Demo for your Windows account or extract the entire ZIP and run `VulgarDemo.exe`. Switch between the mixed-content and single-formula editors in the same window. Run `VulgarDemo.exe --no-equation-numbers` to try a host with numbering disabled. The demo uses WebView2 and works offline. It includes an auto-height editor for mixed text and equations, editable `.vblock` files, HTML export, outlined SVG and vector scene export. See the [Windows example](https://github.com/zhaiyusci/vulgar-sdk/blob/v0.7.6/examples/windows/README.md) for requirements.

## Upgrading from v0.5.x through v0.7.5

Update the client and deploy the matching assets to a fresh directory. Existing font choices still work. Use the full asset set for DINish, Lete Sans Math and Noto Sans Math. The default-only deployment still uses New Computer Modern.

### For hosts upgrading from v0.4.0

Remove `features.excalidraw`, `features.mermaid` and `features.citations` from host options. JavaScript ignores the old flags. The TypeScript definitions now expose only `equationNumbering` and `mathFonts`. Deploy the client and assets together to a fresh directory.

Older drawings and attachments appear as placeholders. Native saves preserve their stored data. Citations display as source text and no bibliography is generated. Use v0.4.0 if you still need to edit these objects. LanguageTool remains available for manual spelling checks. An older AI configuration does not enable it.

## Try the example

Use Node.js 24 or newer and npm to build from source. The initial example opens an editable content block. Drag the right edge to adjust the width, adjust its typography or change the formula numbering. The bottom right of the canvas shows the measured size and zoom level. The HTML and vector exports use an independent offscreen renderer. The [long document example](https://github.com/zhaiyusci/vulgar-sdk/blob/v0.7.6/examples/document.html) is linked from the footer.

```sh
npm ci
npm run build
npm run demo
```

Open <http://127.0.0.1:4173/>. Set `PORT` to choose another port. The example server only listens on loopback.

## Install in an existing web app

Install the versioned tarball from GitHub Releases. It includes the ESM client, TypeScript declarations and compiled browser assets. React, Plate and MathJax run inside the SDK frames. Your app does not need to install them separately.

```sh
npm install https://github.com/zhaiyusci/vulgar-sdk/releases/download/v0.7.6/vulgar-sdk-0.7.6.tgz
npx vulgar-sdk-assets public/vulgar
```

Use an empty, dedicated directory. On upgrades, deploy to a fresh directory to avoid retaining obsolete scripts and assets. Serve the complete directory at `/vulgar/` on the **same origin** as your app, with the usual JavaScript, CSS and font MIME types. Keep the client and assets at the same version. A double-clicked `file:` URL cannot provide the required frame access.

Add a preview iframe `<iframe id="preview"></iframe>` and give the editor a height, for example `<div id="editor" style="height: 70vh"></div>`. In a browser module with a bundler, mount the editor after the container is connected.

```js
import { mountDocumentEditor, createPrintRenderer } from 'vulgar-sdk'

const options = { baseUrl: '/vulgar/', locale: 'en' }
const editor = await mountDocumentEditor(document.querySelector('#editor'), options)
editor.load(JSON.stringify({
  version: 1,
  value: [
    { type: 'p', children: [
      { text: 'The energy is ' },
      { type: 'inline_equation', texExpression: 'E=mc^2', children: [{ text: '' }] },
      { text: '.' }
    ] },
    { type: 'equation', texExpression: 'F=ma', children: [{ text: '' }] }
  ]
}))

const snapshot = editor.save()
const renderer = await createPrintRenderer(options)
try {
  const html = await renderer.document(snapshot, { widthPt: 360 })
  document.querySelector('#preview').srcdoc = html // <iframe id="preview"></iframe>
} finally {
  renderer.dispose()
}
// Call editor.dispose() when the host view unmounts.
```

Persist the string returned by `save()` as a native `.vulgar` document or a `.vulgar-math` formula. After the write succeeds, call `editor.markSaved(snapshot)` with that exact string. Later edits remain dirty. Restore the string with `editor.load(snapshot)`. The host controls file access and unsaved-change prompts.

When replacing a formula in document JSON, set its `texExpression` and remove that node's old `snapshot`. The editor uses the structured snapshot for editing and the source for printing. Older files that contain only the snapshot recover the missing source when opened. Keep both fields intact when storing a document without changes.

TeX macros, environments and custom colors can be used by later formulas in the same document. A new document or a separate call to `svg.formula()` starts with fresh definitions. Disposing a frame rejects its pending calls.

## Document tools

The document editor supports headings, author affiliations, a table of contents, captions, labels, cross-references and endnotes. External images load from their original URLs. Insert local images for offline documents.

LanguageTool spell checking is off by default. To enable it, open Preferences, enter your LanguageTool service address and choose the text language. The default address is `http://127.0.0.1:8081/v2`. You must run the service separately. Clicking Check paragraph or Check document sends the corresponding prose to that service one paragraph at a time. The offline Windows demo blocks service requests.

## Math fonts

Set `features.mathFonts` to `'default'` for New Computer Modern only, or `'all'` (the default) for the full set of math fonts. The policy applies to the editor and typeset output. Editable snapshots retain previously selected fonts. To deploy only the default math font and its required extensions, run `npx vulgar-sdk-assets public/vulgar --math-fonts default`. A compact deployment uses New Computer Modern for all hosts. Use `--math-fonts all` to restore the complete font set.

The full SDK offers 14 math fonts. DINish Math SemiCondensed uses DINish for Latin letters, digits and basic operators. Lete supplies the Greek letters and two distinct alphabets for `\mathcal` and `\mathscr`, both at 89% of their original width. Noto Sans Math supplies the remaining symbols, including radicals, integrals and extensible delimiters. Select DINish in the block editor or call `formula.setMathFont('mathjax-dinish')` in the single-formula editor. Try `\mathcal{F}(x)=\alpha x^2+\mathscr{F}(x)-1.25`.

Noto Sans Math uses Playwrite CU for `\mathscr`, `\mathbfscr` and the corresponding Unicode script letters. The SDK selects decorative forms for A, M and N and keeps the default CU forms for all other letters. Try `\mathscr{M}_m \cap \mathscr{N}_n \subseteq \mathscr{A}`. The separate `\mathcal` alphabet keeps its Noto-based forms.

## Edit and render a content block

In a content block or document, press `Ctrl+A` (`⌘A` on macOS) in prose to select the entire document. Inside a formula, the first press selects the current math region and the second selects the document. The toolbar's text and background colors apply to prose, inline math and display equations in the selection. Explicit colors in the TeX source are preserved.

Blocks, documents and standalone formulas share one `xcolor` palette for text and backgrounds. The 14 hues appear in two groups of seven. Each group shows the base colors, then shades mixed with 25% black (`!75!black`), then tints mixed with 75% white (`!25`). For example, the blue column shows `#0000FF`, `#0000BF` and `#BFBFFF` from top to bottom. The final row contains five shades from black to white.

Hover over a swatch to see its name and hex value, or enter a six-digit hex value and press Enter or click Apply. The picker saves and exports explicit RGB values. Existing documents keep their saved colors.

To disable equation numbering for a host, pass `features: { equationNumbering: false }` in the options for each editor and renderer. The setting applies to that instance, including imported formulas and typeset output. Editable snapshots can retain their original numbering settings. Numbering is enabled by default.

Use the same editor and preview elements as above, with a separate editor mount.

```js
import { mountBlockEditor, createBlockRenderer } from 'vulgar-sdk'

const options = { baseUrl: '/vulgar/', locale: 'en' }
const editor = await mountBlockEditor(document.getElementById('editor'), options)
editor.loadBlock({
  layoutWidthPt: 480, paddingPt: 20,
  fontSize: 18, mathFontSize: null,
  document: JSON.stringify({ version: 1, value: [
    { type: 'p', children: [
      { text: 'Energy ' },
      { type: 'inline_equation', texExpression: 'E=mc^2', children: [{ text: '' }] },
      { text: '.' }
    ] },
    { type: 'equation', texExpression: 'F=ma', children: [{ text: '' }] }
  ] })
})
await editor.settle()
const snapshot = editor.saveBlock()
const renderer = await createBlockRenderer(options)
try {
  const preview = await renderer.render(snapshot)
  document.getElementById('preview').srcdoc = preview.html
  const { vectorScene } = await renderer.renderVector(snapshot)
  console.log(vectorScene.items)
} finally {
  renderer.dispose()
}
```

`save()` and `load()` round-trip a block JSON string. The object APIs `saveBlock()` and `loadBlock()` expose the native document together with the surrounding layout. Height follows the content and twice the padding. Older fixed frame heights are ignored when loading a block. Block coordinates use points. A vector scene contains text runs with baseline coordinates, painted rectangles and formula SVGs relative to the unpadded content area. Offset the content by the padding on each axis when painting the scene. Use the HTML path for blocks with images. The host supplies numbering offsets and handles storage. Dispose the editor when closing the view.

If you draw the vector scene yourself, use each text item's `x` position. A gap between items can represent a space. To refresh an existing SVG, reopen the editable block and export it again.

To preview a host-owned frame, call `editor.setPreviewFrame({heightPt: 96, verticalAlign: 'middle'})`. The preview clips inside the padding at the current zoom. Pass `null` to restore automatic height. Saved blocks and exported scenes use their full content dimensions. To crop the final SVG at the same height, use the fixed-viewport overload of [`BlockSvg.Export`](windows/README.md).

## Host integration

Keep application data in the JSON object `metadata`. Block snapshots also retain `blockId`, `objectKind` and `host`. Call `editor.markSaved(json)` with the exact result of `editor.save()` only after a successful write. Check `editor.isDirty()` on close. Invalid formulas can be stored in drafts, but both HTML and vector exports reject them.

Supply installed font names with `editor.setFontCatalog(names)`. The callback passed to `editor.onStyleChange(listener)` receives user edits to the block style. Call the returned function to unsubscribe. The interactive width control accepts 30–2000 pt. Programmatic layout supports 1–14400 pt.

Use `renderer.measureEquationNumberCount(block)` to count preceding blocks without exporting them. Load a block with `equationNumberPending: true` to allow editing while preventing premature saves. Apply the preceding count using `editor.setEquationNumberOffset(offset)`, including zero for the first block. Use `editor.setEquationNumberPending(true, message)` if the host calculation fails. Discard replies for an older session. Call `editor.measureEquationNumberCount()` for the active document.

For a single formula, use `formula.setMathFont('mathjax-lete')` and await `formula.settle()`. SVG requests also accept `mathFont`. The [Windows converter](windows/README.md) turns a complete VectorBlock into a standalone SVG with outlined text. The [native C interface](https://github.com/zhaiyusci/vulgar-sdk/blob/v0.7.6/native/README.md) includes `VN_BLOCK`, HTML export and vector scene export. The optional PowerPoint adapter uses `dist/powerpoint/document.html` and `dist/assets` mounted at `web/vulgar-sdk/` within the add-in. Use the regular mount functions above for other hosts.

## Read a whole document layout

Use `editor.captureLayout` to read the live editing surface at its current width. It settles math and fonts, then supplies the connected root element, a map from formula elements to their rendered metadata, the equation count, editable JSON and LaTeX. Reading a bounding rectangle gives CSS pixels relative to the frame viewport. Subtract the root rectangle for positions relative to the document. A concurrent document change rejects the capture.

```js
const result = await editor.captureLayout(({ root, formulas, document, latex }) => {
  const origin = root.getBoundingClientRect()
  const boxes = Array.from(formulas, ([element, { source, display }]) => {
    const box = element.getBoundingClientRect()
    return { source, display, x: box.left - origin.left, y: box.top - origin.top,
      width: box.width, height: box.height }
  })
  return { document, latex, boxes }
})
```

For an Office object, annotation or other fixed-width surface, `captureDocument` reflows the whole saved document in an isolated print view. Walk `root` to collect text ranges and images alongside equations. Use `root.ownerDocument` for ranges and its `defaultView` for computed styles. Finish DOM work inside the callback and return plain data. The temporary print view is released when the callback finishes.

```js
const print = await createPrintRenderer({ baseUrl: '/vulgar/', locale: 'en' })
try {
  const metrics = await print.captureDocument(result.document, { widthPt: 280 },
    { equationNumberOffset: 4, background: 'transparent', paragraphSpacing: 'compact' },
    ({ root, widthPt, heightPt, formulas }) => ({
      widthPt, heightPt, text: root.textContent,
      equations: formulas.map(({ source, firstNumber }) => ({ source, firstNumber }))
    }))
  console.log(metrics)
} finally {
  print.dispose()
}
```

A point is 1/72 inch. Page dimensions range from 1 to 14,400 pt. Omit `heightPt` to fit the content to one sheet. Supply it for a fixed paper size. `editor.print(layout, options)` and `renderer.document(json, layout, options)` return print HTML. Use the browser's print facility or the native interface for a PDF. Use the native PDF-to-SVG path for an entire document as outlines.

## Edit and render a single formula

```js
import { mountFormulaEditor, createSvgRenderer } from 'vulgar-sdk'

const options = { baseUrl: '/vulgar/', locale: 'en' }
const formula = await mountFormulaEditor(document.querySelector('#formula'), options)
formula.latex(String.raw`\frac{1}{\sqrt{2}}`, { display: true })
await formula.settle()
const svg = await createSvgRenderer(options)
try {
  const { source, display, mathFont } = formula.content()
  const { svg: markup, widthPt, heightPt, depthPt } =
    await svg.formula({ latex: source, display, mathFont, fontSizePt: 18, color: '#234777' })
  console.log(markup, widthPt, heightPt, depthPt)
} finally {
  svg.dispose()
  formula.dispose()
}
```

`depthPt` measures the distance from the baseline to the bottom. For a printable formula, call `renderer.formula({ latex: 'x_g' }, { widthPt: 160 })` or pass `{ nativeJson: snapshot }`. Choose the interface language at mount time with the optional `locale` setting (`'en'` or `'zh-CN'`). All factories accept `baseUrl` (default `./assets/`), `timeoutMs` (default 30000) and an optional `AbortSignal` as `signal` during startup. Each handle exposes its `frame` and an idempotent `dispose()`.

For a host that requires glyph outlines, use `outlineOnly: true` on `svg.formula()`. This mode validates the SVG, unwraps links, and rejects browser font fallback and images. If a glyph needs fallback text, the error identifies its Unicode code point. Supply a six-digit hex color or use the default black. In the single-formula editor, the color palette can apply or clear a background on the current selection.

## Build and verify

- `npm test` builds the local pages, type-checks the sources and runs the Node tests.
- `npx playwright install chromium` followed by `npm run test:browser` exercises the editors, renderers and demo while blocking external requests. Set `BROWSER_CHANNEL=msedge` to use an installed Edge browser.
- `npm pack` builds a package from the checkout. Pages and local fonts are under `dist/assets/`.
- [Native build and deployment](https://github.com/zhaiyusci/vulgar-sdk/blob/v0.7.6/native/README.md) covers the optional Qt C ABI and the Poppler dependency for full-page SVG export.

The browser SDK needs a DOM and same-origin iframe access. Its assets include the MathJax runtime and fonts. Remote images and remote LanguageTool services require a network connection.

## Source and licensing

Derived from [Vulgar Notes](https://github.com/zhaiyusci/vulgar-notes). This repository contains the sources and build scripts for the SDK. The original code is [GPL-3.0-or-later](LICENSE). Review [third-party notices](THIRD_PARTY_NOTICES.md) and the license files shipped with the assets before integrating or redistributing.

