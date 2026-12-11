# Vulgar SDK

Embed a rich document editor or a single-formula editor in a web app. Reflow saved documents at a chosen print width, read the positions of text, images and equations, or render one LaTeX expression to SVG. A separate [C interface](native/README.md) supports Qt and Windows hosts.

[中文快速开始](README.zh-CN.md) · [Runnable example](examples/index.html) · [TypeScript API](client/index.d.ts) · [Releases](https://github.com/zhaiyusci/vulgar-sdk/releases)

## Try the example

Use Node.js 24 or newer and npm to build from source. The example opens a document with prose, two inline formulas, a numbered equation and a figure. Change the print width, compare the preview with the live editor and download either the editable document or the print HTML.

```sh
git clone https://github.com/zhaiyusci/vulgar-sdk.git
cd vulgar-sdk
npm ci
npm run build
npm run demo
```

Open <http://127.0.0.1:4173/>. Set `PORT` to choose another port. The example server only listens on loopback.

## Install in an existing web app

Install the prebuilt package from GitHub Releases. It includes the ESM client, TypeScript declarations and compiled browser assets. React, Plate and MathJax run inside the SDK frames. Your app does not need to install them separately.

```sh
npm install https://github.com/zhaiyusci/vulgar-sdk/releases/download/v0.1.0/vulgar-sdk-0.1.0.tgz
npx vulgar-sdk-assets public/vulgar
```

Use an empty, dedicated destination. The copy command can be repeated there after upgrading. Serve the complete directory at `/vulgar/` on the **same origin** as your app, with the usual JavaScript, CSS and font MIME types. Keep the client and assets at the same version. A double-clicked `file:` URL cannot provide the required frame access.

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
  const { source, display } = formula.content()
  const { svg: markup, widthPt, heightPt, depthPt } =
    await svg.formula({ latex: source, display, fontSizePt: 18, color: '#234777' })
  console.log(markup, widthPt, heightPt, depthPt)
} finally {
  svg.dispose()
  formula.dispose()
}
```

`depthPt` measures the distance from the baseline to the bottom. For a printable formula, call `renderer.formula({ latex: 'x_g' }, { widthPt: 160 })` or pass `{ nativeJson: snapshot }`. Choose the interface language at mount time with the optional `locale` setting (`'en'` or `'zh-CN'`). All four factories accept `baseUrl` (default `./assets/`), `timeoutMs` (default 30000) and an optional `AbortSignal` as `signal` during startup. Each handle exposes its `frame` and an idempotent `dispose()`.

## Build and verify

- `npm test` builds the local pages, type-checks the sources and runs the Node tests.
- `npx playwright install chromium` followed by `npm run test:browser` exercises both editors and both renderers while blocking external requests. Set `BROWSER_CHANNEL=msedge` to use an installed Edge browser.
- `npm pack` builds a package from the checkout. The four pages are `document.html`, `formula.html`, `render.html` and `render-svg.html` in `dist/assets/`.
- [Native build and deployment](native/README.md) covers the optional Qt C ABI and the Poppler dependency for full-page SVG export.

The browser SDK needs a DOM and same-origin iframe access. Its assets include the MathJax runtime and fonts. Content that references remote media or explicitly enabled external services may still need a network connection. Citations and bibliography formatting are available. The separate library-management application is excluded.

## Source and licensing

Derived from [Vulgar Notes](https://github.com/zhaiyusci/vulgar-notes). This repository contains the sources and build scripts for the SDK. The original code is [GPL-3.0-or-later](LICENSE). The bundled citeproc-js processor uses AGPL-3.0-or-later, including network source-availability requirements for the combination. Review [third-party notices](THIRD_PARTY_NOTICES.md) and the license files shipped with the assets before integrating or redistributing. The [v0.1.0 source tree](https://github.com/zhaiyusci/vulgar-sdk/tree/v0.1.0) corresponds to the prebuilt download above.

