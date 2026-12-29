# Vulgar SDK

Embed a rich document editor or a single-formula editor in a web app. Reflow saved documents at a chosen print width, read the positions of text, images and equations, or render one LaTeX expression to SVG. A separate [C interface](https://github.com/zhaiyusci/vulgar-sdk/blob/v0.8.1/native/README.md) supports Qt and Windows hosts.

[中文快速开始](README.zh-CN.md) · [Runnable example](https://github.com/zhaiyusci/vulgar-sdk/blob/v0.8.1/examples/index.html) · [TypeScript API](client/index.d.ts) · [Releases](https://github.com/zhaiyusci/vulgar-sdk/releases)

## Vulgar SDK v0.8.1

Empty formula slots have dashed outlines in the input panel and editor. The active slot has a solid outline. Selection highlighting runs behind the glyphs on each line. This update also fixes clicking small script slots and saving formulas with empty subscripts. Hosts upgrading from v0.8.0 can keep their API calls and saved documents. Update the client and redeploy the matching assets.

The document, block and formula editors expose `exportLayout()`. With the same text width and settings, it reads the positions of text and images from the editor and copies the displayed formula SVGs. The resulting [HTML, SVG and PDF output](#using-the-same-pages-for-html-svg-and-pdf) uses the same pages and omits slot outlines, selections and carets.

The document demo uses one editable column. Choose A4, Letter or a custom width. Typing updates the editor directly, and the demo paginates on export. Press Ctrl+P to print the current document or save it as a PDF.

[Windows x64 installer](https://github.com/zhaiyusci/vulgar-sdk/releases/download/v0.8.1/VulgarDemo-0.8.1-win-x64-Setup.exe) · [Portable ZIP](https://github.com/zhaiyusci/vulgar-sdk/releases/download/v0.8.1/VulgarDemo-0.8.1-win-x64.zip) · [Browser SDK](https://github.com/zhaiyusci/vulgar-sdk/releases/download/v0.8.1/vulgar-sdk-0.8.1.tgz)

Install Vulgar Demo for your Windows account or extract the entire ZIP and run `VulgarDemo.exe`. Switch between the mixed-content and single-formula editors in the same window. Run `VulgarDemo.exe --no-equation-numbers` to try a host with numbering disabled. The demo uses WebView2 and works offline. It includes an auto-height editor for mixed text and equations, editable `.vblock` files, HTML export, outlined SVG and vector scene export. See the [Windows example](https://github.com/zhaiyusci/vulgar-sdk/blob/v0.8.1/examples/windows/README.md) for requirements.

## Upgrading from v0.5.x through v0.7.8

Update the client and deploy the matching assets to a fresh directory. Existing font choices still work. Use the full asset set for DINish, Lete Sans Math and Noto Sans Math. The default-only deployment still uses New Computer Modern.

Print HTML now embeds static SVG pages. Hosts that inspected the old print markup can use `(await editor.exportLayout()).pages` for SVG or `captureLayout()` for the live document DOM. Store editable documents with `save()`. Native hosts can use `VN_SVG_PAGE` for the original single-sheet SVG with selectable text. `VN_SVG` continues to produce outlines.

The SDK ships the MathJax SVG runtime and font components. If your deployment validates individual files, update checks for `tex-chtml.js`, `chtml.js` and CHTML web fonts to use the shipped SVG components. Use the SDK entry pages to load the matching runtime. Custom integrations that query CHTML tags also need to account for SVG equation labels.

### For hosts upgrading from v0.4.0

Remove `features.excalidraw`, `features.mermaid` and `features.citations` from host options. JavaScript ignores the old flags. The TypeScript definitions now expose only `equationNumbering` and `mathFonts`. Deploy the client and assets together to a fresh directory.

Older drawings and attachments appear as placeholders. Native saves preserve their stored data. Citations display as source text and no bibliography is generated. Use v0.4.0 if you still need to edit these objects. LanguageTool remains available for manual spelling checks. An older AI configuration does not enable it.

## Try the example

Use Node.js 24 or newer and npm to build from source. The initial example opens an editable content block. Drag the right edge to adjust the width, adjust its typography or change the formula numbering. The bottom right of the canvas shows the measured size and zoom level. HTML, SVG, vector export and printing read the active editor layout. The [long document example](https://github.com/zhaiyusci/vulgar-sdk/blob/v0.8.1/examples/document.html) is linked from the footer.

```sh
npm ci
npm run build
npm run demo
```

Open <http://127.0.0.1:4173/>. Set `PORT` to choose another port. The example server only listens on loopback.

The [document editor](http://127.0.0.1:4173/document.html) opens at the text width of A4 paper with 20 mm margins. Changing the paper or choosing a custom width updates the editable column directly. HTML and printing include all pages. For a multi-page document, SVG export asks which page to save.

## Install in an existing web app

Install the versioned tarball from GitHub Releases. It includes the ESM client, TypeScript declarations and compiled browser assets. React, Plate and MathJax run inside the SDK frames. Your app does not need to install them separately.

```sh
npm install https://github.com/zhaiyusci/vulgar-sdk/releases/download/v0.8.1/vulgar-sdk-0.8.1.tgz
npx vulgar-sdk-assets public/vulgar
```

Use an empty, dedicated directory. On upgrades, deploy to a fresh directory to avoid retaining obsolete scripts and assets. Serve the complete directory at `/vulgar/` on the **same origin** as your app, with the usual JavaScript, CSS and font MIME types. Keep the client and assets at the same version. A double-clicked `file:` URL cannot provide the required frame access.

Give the editor a container with a height, for example `<div id="editor" style="height: 70vh"></div>`. In a browser module with a bundler, mount the editor after the container is connected. The live editor displays the document at its export width.

```js
import { mountDocumentEditor } from 'vulgar-sdk'

const options = { baseUrl: '/vulgar/', locale: 'en' }
const editor = await mountDocumentEditor(document.querySelector('#editor'), options)
editor.setWidth(360)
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

// Call from the host's Save button.
const snapshot = editor.save()
// Call editor.dispose() when the host view unmounts.
```

Persist the string returned by `save()` as a native `.vulgar` document or a `.vulgar-math` formula. After the write succeeds, call `editor.markSaved(snapshot)` with that exact string. Later edits remain dirty. Restore the string with `editor.load(snapshot)`. The host controls file access and unsaved-change prompts.

When replacing a formula in document JSON, set its `texExpression` and remove that node's old `snapshot`. Editing and rendering both use the structured snapshot when present. Removing an obsolete snapshot makes the editor parse the replacement source. Older files that contain only the snapshot recover the missing source when opened. Keep both fields intact when storing a document without changes.

TeX macros, environments and custom colors can be used by later formulas in the same document. A new document or a separate call to `svg.formula()` starts with fresh definitions. Disposing a frame rejects its pending calls.

## Using the same pages for HTML, SVG and PDF

The document and block editors use HTML `contenteditable` for prose. Plate and Slate manage the document and selection. MathJax renders equations as embedded SVG. Ordinary typing in prose preserves existing formula drawings. Editing a single equation normally updates only that equation. Changes to TeX macro definitions also trigger checks on later equations that depend on them.

A document scrolls as a continuous column and receives page breaks at export. A block updates its frame height while you edit and typically fits on one sheet. View zoom up to 1500% preserves line breaks and page dimensions.

At the same measure and settings, `exportLayout()` waits for fonts and math, reads line positions, baselines and advances from the mounted column and copies the displayed formula SVGs. The first export measures the full column. Subsequent exports can reuse unchanged paragraphs and tables. Typing does not trigger a full export. `settle()` waits for the editor to be ready. The formula editor also supports `exportLayout()`. Keep the result for all consumers of that revision.

```js
// The document editor already has this width. Only the page breaks are new.
const layout = await editor.exportLayout({ widthPt: 360, heightPt: 540 })
const pages = layout.pages.map(page => new Blob([page.svg], { type: 'image/svg+xml' }))
const html = new Blob([layout.html], { type: 'text/html' })
```

For a document on A4 or Letter paper, set the text width before editing. A4 is 210 mm wide in portrait orientation. With 20 mm margins the text occupies 170 mm. Page numbers and margins can then be added without changing line breaks.

```js
const paper = { paper: 'a4', landscape: false, marginMm: 20, pageNumbers: true }
editor.setWidth((210 - 2 * paper.marginMm) * 72 / 25.4)
// In the export or print handler, capture the current revision once.
const a4 = await editor.exportLayout(paper)
```

- `layout.html` contains the exact SVG string for each page, in order. It is a static file with no MathJax dependency. `editor.print(layoutOptions)` returns this HTML. In a PDF host, honor the CSS page size, disable browser headers and footers and use 100% scale.
- `widthPt` and `heightPt` describe one sheet. `contentWidthPt` and `contentHeightPt` describe the continuous column before pagination, excluding block padding. Omitting `heightPt` fits one sheet. With a height, page breaks preserve whole rows where possible and repeat leading table header rows. Blocks also expose `page.svg` as shorthand for `page.pages[0].svg` when called without arguments.
- Changing the width, font, styling or numbering can change line breaks and requires a new layout. For a saved block, call `renderLayout(block)` on the instance returned by `await createBlockRenderer(options)`. For saved documents and formulas, use `documentLayout(json, layout)` or `formulaLayout(input, layout)` on the instance returned by `await createPrintRenderer(options)`. Call `dispose()` when finished.
- Body text stays selectable. SVG viewers need the same system fonts to reproduce the exact letter shapes. Math uses vector outlines with text for labels and fallback characters. For outlined blocks use the [Windows library](windows/README.md). The [native API](native/README.md) returns a page directly with `VN_SVG_PAGE`, or outlines it through Poppler with `VN_SVG`.
- Antialiasing can vary at small sizes. Browsers can also round the physical size of a PDF sheet during printing. Check the page dimensions separately from text baselines and formula outlines.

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

Mount the block editor in its own container with a height, as in the document example.

```js
import { mountBlockEditor } from 'vulgar-sdk'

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
const page = await editor.exportLayout()
const svg = new Blob([page.svg], { type: 'image/svg+xml' })
const { vectorScene } = await editor.exportVectorBlock()
console.log(page.widthPt, page.heightPt, svg.size, vectorScene.items)
```

`save()` and `load()` round-trip a block JSON string. The object APIs `saveBlock()` and `loadBlock()` expose the native document together with the surrounding layout. Height follows the content and twice the padding. Older fixed frame heights are ignored when loading a block. Block coordinates use points. A vector scene contains text runs with baseline coordinates, painted rectangles and formula SVGs relative to the unpadded content area. Offset the content by the padding on each axis when painting the scene. Use `exportLayout()` for blocks with images. The host supplies numbering offsets and handles storage. Dispose the editor when closing the view.

If you draw the vector scene yourself, use each text item's `x` position. A gap between items can represent a space. To refresh an existing SVG, reopen the editable block and export it again.

To preview a host-owned frame, call `editor.setPreviewFrame({heightPt: 96, verticalAlign: 'middle'})`. The preview clips inside the padding at the current zoom. Pass `null` to restore automatic height. Saved blocks and exported scenes use their full content dimensions. To crop the final SVG at the same height, use the fixed-viewport overload of [`BlockSvg.Export`](windows/README.md).

## Host integration

Keep application data in the JSON object `metadata`. Block snapshots also retain `blockId`, `objectKind` and `host`. Call `editor.markSaved(json)` with the exact result of `editor.save()` only after a successful write. Check `editor.isDirty()` on close. Invalid formulas can be stored in drafts, but both HTML and vector exports reject them.

Supply installed font names with `editor.setFontCatalog(names)`. The callback passed to `editor.onStyleChange(listener)` receives user edits to the block style. Call the returned function to unsubscribe. The interactive width control accepts 30–2000 pt. Programmatic layout supports 1–14400 pt.

Use `renderer.measureEquationNumberCount(block)` to count preceding blocks without exporting them. Load a block with `equationNumberPending: true` to allow editing while preventing premature saves. Apply the preceding count using `editor.setEquationNumberOffset(offset)`, including zero for the first block. Use `editor.setEquationNumberPending(true, message)` if the host calculation fails. Discard replies for an older session. Call `editor.measureEquationNumberCount()` for the active document.

For a single formula, use `formula.setMathFont('mathjax-lete')` and await `formula.settle()`. SVG requests also accept `mathFont`. The [Windows converter](windows/README.md) turns a complete VectorBlock into a standalone SVG with outlined text. The [native C interface](https://github.com/zhaiyusci/vulgar-sdk/blob/v0.8.1/native/README.md) includes `VN_BLOCK`, HTML export and vector scene export. The optional PowerPoint adapter uses `dist/powerpoint/document.html` and `dist/assets` mounted at `web/vulgar-sdk/` within the add-in. Use the regular mount functions above for other hosts.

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
import { createPrintRenderer } from 'vulgar-sdk'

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
- After building, run `npm run bench:editing` to measure continuous typing and deletion in a short block, a long document, a paper with headings, cross-references and endnotes, a document with a TeX macro, and two 720-formula documents with repeated and varied expressions. It waits for `settle()` on each fixture, sends 25 keys per second, checks the saved content and reports feedback times through the first observed frame with the expected text or SVG glyphs. Compare results on the same machine and browser.
- Run `npm run bench:editing -- --navigation` to measure selecting a character, collapsing the range, selecting the whole document, and clearing that selection with Ctrl+Home. Each runs three times. The test checks formula highlights, scroll position and saved content. Scroll timings cover 144 frame intervals in each multi-paragraph document.
- Run `npm run bench:editing -- --loading` to start typing as soon as the first formula is observed in a 720-formula document. It uses fresh pages for text and math. Times are in milliseconds from load for `firstDrawing` and `settled`, and from key dispatch for `firstKey`. `beforeSettle` counts keys with visible feedback before the initial layout completed.
- Run `npm run bench:editing -- --ime` to test Chinese composition on the same six fixtures. Each run commits 12 two-character words. Pinyin and Chinese character feedback are measured from the browser’s `compositionupdate` event. System candidate window latency is outside the measurement.
- `npm pack` builds a package from the checkout. Pages and local fonts are under `dist/assets/`.
- [Native build and deployment](https://github.com/zhaiyusci/vulgar-sdk/blob/v0.8.1/native/README.md) covers the optional Qt C ABI and the Poppler dependency for outlined SVG export.

The browser SDK needs a DOM and same-origin iframe access. Its assets include the MathJax runtime and fonts. Remote images and remote LanguageTool services require a network connection.

## Source and licensing

Derived from [Vulgar Notes](https://github.com/zhaiyusci/vulgar-notes). This repository contains the sources and build scripts for the SDK. The original code is [GPL-3.0-or-later](LICENSE). Review [third-party notices](THIRD_PARTY_NOTICES.md) and the license files shipped with the assets before integrating or redistributing.

