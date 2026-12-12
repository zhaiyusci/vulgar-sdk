// SPDX-License-Identifier: GPL-3.0-or-later
const assert = require('node:assert/strict');
const {once} = require('node:events');
const {chromium} = require('playwright');
const {createDemoServer} = require('./demo.cjs');

const sample = JSON.stringify({
  version: 1,
  value: [
    {type: 'p', children: [
      {text: 'Mixed prose ', bold: true},
      {type: 'inline_equation', id: 'inline', texExpression: 'x_g', children: [{text: ''}]},
      {text: ' and enough text to wrap onto several lines at a narrow print width.'},
    ]},
    {type: 'equation', id: 'display', texExpression: 'a=b', children: [{text: ''}]},
  ],
});

async function exerciseClient(source) {
  const sdk = await import('/client/index.js');
  const options = {baseUrl: '/assets/', locale: 'en'};
  const container = document.createElement('div');
  container.style.cssText = 'width:1000px;height:700px';
  document.body.append(container);

  async function use(handle, exercise) {
    try {
      return await exercise(handle);
    } finally {
      handle.dispose();
      if (handle.frame.isConnected) throw Error('SDK frame survived disposal.');
    }
  }

  function inspect(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return {
      height: Number(doc.querySelector('meta[name="vn-page-height-pt"]').content),
      formulas: doc.querySelectorAll('mjx-container').length,
      bold: doc.querySelector('strong')?.textContent.trim(),
    };
  }

  const mixed = await use(await sdk.mountDocumentEditor(container, options), async editor => {
    editor.load(source);
    const doc = editor.frame.contentDocument;
    if (doc.documentElement.lang !== 'en' || doc.getElementById('uiLocale')) throw Error('Expected a host-controlled locale.');
    editor.setEquationNumberOffset(4);
    const layout = await editor.captureLayout(({root, formulas, equationNumberCount}) => ({
      count: formulas.size,
      painted: root.querySelectorAll('.inline-formula mjx-container').length,
      equationNumberCount,
    }));
    const snapshot = editor.save();
    return {layout, snapshot, print: inspect(await editor.print({widthPt: 240}))};
  });

  const single = await use(await sdk.mountFormulaEditor(container, options), async editor => {
    editor.latex('x_g', {display: false});
    await editor.settle();
    const snapshot = editor.save();
    editor.load(snapshot);
    return {snapshot, content: editor.content()};
  });

  const print = await use(await sdk.createPrintRenderer(options), async renderer => {
    const captured = await renderer.captureDocument(mixed.snapshot, {widthPt: 240},
      {background: 'transparent', paragraphSpacing: 'compact', equationNumberOffset: 4},
      async ({root, formulas, widthPt, heightPt}) => {
        await root.ownerDocument.fonts.ready;
        return {widthPt, heightPt, count: formulas.length, connected: root.isConnected,
          measured: formulas.every(({element}) => element.getBoundingClientRect().width > 0)};
      });
    const narrow = inspect(await renderer.document(mixed.snapshot, {widthPt: 130}));
    const wide = inspect(await renderer.document(mixed.snapshot, {widthPt: 350}));
    const formula = inspect(await renderer.formula({nativeJson: single.snapshot}, {widthPt: 160}));
    return {captured, narrow, wide, formula};
  });
  const svg = await use(await sdk.createSvgRenderer(options), renderer =>
    renderer.formula({latex: single.content.source, fontSizePt: 18, color: '#2359bf', outlineOnly: true}));
  return {layout: mixed.layout, livePrint: mixed.print, content: single.content, print, svg};
}

async function main() {
  const server = createDemoServer();
  let browser;
  try {
    await once(server.listen(0, '127.0.0.1'), 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    browser = await chromium.launch({headless: true, channel: process.env.BROWSER_CHANNEL || undefined});
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = route.request().url();
      // Start with an empty host so the interactive demo cannot mount its own editors.
      if (url === origin + '/smoke.html') return route.fulfill({contentType: 'text/html', body: '<!doctype html><body>'});
      if (url.startsWith(origin + '/') || url.startsWith('data:')) return route.continue();
      errors.push('External request: ' + url);
      return route.abort();
    });
    await page.goto(origin + '/smoke.html');
    const {layout, livePrint, content, print, svg} = await page.evaluate(exerciseClient, sample);
    assert.deepEqual(layout, {count: 2, painted: 2, equationNumberCount: 1});
    assert.equal(livePrint.formulas, 2);
    assert.equal(livePrint.bold, 'Mixed prose');
    assert.equal(content.display, false);
    assert.equal(print.captured.widthPt, 240);
    assert.ok(print.captured.heightPt > 0 && print.captured.connected && print.captured.measured);
    assert.equal(print.captured.count, 2);
    assert.equal(print.narrow.formulas, 2);
    assert.ok(print.narrow.height > print.wide.height && print.wide.height > 0);
    assert.equal(print.formula.formulas, 1);
    assert.ok(svg.widthPt > 0 && svg.heightPt > 0 && svg.depthPt > 0);
    assert.match(svg.svg, /<path/);
  assert.match(svg.svg, /fill="#2359bf"/);
  assert.doesNotMatch(svg.svg, /<(?:text|image|foreignObject)\b/);
    assert.equal(await page.locator('iframe').count(), 0);
    assert.deepEqual(errors, []);
    console.log('Passed browser checks for both editors, mixed print layout, SVG and disposal.');
  } finally {
    try { await browser?.close(); } finally { server.close(); }
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
