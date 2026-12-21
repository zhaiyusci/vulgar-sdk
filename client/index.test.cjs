const test = require('node:test');
const assert = require('node:assert/strict');
const client = import('./index.js');

function page(child, onAttach = frame => frame.onload()) {
  const frames = new Set();
  const doc = {
    baseURI: 'https://host.example/app/index.html',
    location: {origin: 'https://host.example'},
    createElement(name) {
      assert.equal(name, 'iframe');
      return {
        contentWindow: child,
        style: {},
        setAttribute(name, value) { this[name] = value; },
        remove() { frames.delete(this); },
      };
    },
  };
  doc.body = {
    ownerDocument: doc,
    isConnected: true,
    append(frame) {
      frames.add(frame);
      onAttach(frame);
    },
  };
  return {doc, frames};
}

test('the editor waits for initialization and forwards live layout without cloning DOM', async () => {
  const {mountDocumentEditor} = await client;
  let settle, disposed = 0;
  const root = {ownerDocument: {}};
  const host = page({vulgarEditor: {
    version: 1,
    settle: () => new Promise(resolve => { settle = resolve; }),
    async captureLayout(capture) { return capture({root}); },
    dispose() { disposed++; },
  }});
  const pending = mountDocumentEditor(host.doc.body, {baseUrl: '/vendor/sdk', locale: 'en'});
  assert.equal(host.frames.size, 1);
  settle();
  const editor = await pending;
  assert.equal(editor.frame.src, 'https://host.example/vendor/sdk/document.html?locale=en');
  assert.equal(await editor.captureLayout(view => view.root), root);
  editor.dispose();
  editor.dispose();
  assert.equal(disposed, 1);
  assert.equal(host.frames.size, 0);
  assert.throws(() => editor.captureLayout(() => {}), /disposed/);
});

test('dispose rejects all pending calls even when the frame stops responding', async () => {
  const {mountDocumentEditor} = await client;
  const host = page({vulgarEditor: {
    version: 1, async settle() {},
    captureLayout(capture) { return capture(); },
    isDirty() { return false; },
  }});
  const editor = await mountDocumentEditor(host.doc.body);
  assert.equal(editor.isDirty(), false);
  const failure = new Error('layout failed');
  await assert.rejects(editor.captureLayout(async () => { throw failure; }), error => error === failure);
  const pending = [1,2].map(() => editor.captureLayout(() => new Promise(() => {})));
  editor.dispose();
  await Promise.all(pending.map(call => assert.rejects(call, /disposed/)));
  assert.equal(host.frames.size, 0);
});

test('formula, print and SVG APIs use separate frames and resolve relative asset URLs', async t => {
  const {mountFormulaEditor, createPrintRenderer, createSvgRenderer} = await client;
  const host = page({
    vulgarEditor: {version: 1, async settle() {}, latex(source) { this.source = source; }, content() { return this.source; }},
    vulgarRenderer: {version: 1, async document(source, layout) { return [source, layout.widthPt]; }},
    vulgarSvgRenderer: {version: 1, async formula(request) { return request.latex; }},
  });
  const original = globalThis.document;
  globalThis.document = host.doc;
  t.after(() => { globalThis.document = original; });
  const formula = await mountFormulaEditor(host.doc.body);
  const print = await createPrintRenderer();
  const svg = await createSvgRenderer({baseUrl: new URL('https://host.example/v1/')});
  assert.equal(formula.frame.src, 'https://host.example/app/assets/formula.html');
  assert.equal(print.frame.src, 'https://host.example/app/assets/render.html');
  assert.equal(svg.frame.src, 'https://host.example/v1/render-svg.html');
  assert.equal(print.frame['aria-hidden'], 'true');
  const restricted = await mountFormulaEditor(host.doc.body, {
    locale: 'en', features: {equationNumbering: false}
  });
  assert.equal(new URL(restricted.frame.src).searchParams.get('equationNumbering'), '0');
  restricted.dispose();
  const configured = await createPrintRenderer({features: {citations: true, mermaid: false, excalidraw: true, mathFonts: 'default'}});
  const flags = new URL(configured.frame.src).searchParams;
  assert.deepEqual(Object.fromEntries(flags), {mathFonts: 'default'});
  configured.dispose();
  await assert.rejects(createPrintRenderer({features: {mathFonts: true}}), /mathFonts/);
  await assert.rejects(mountFormulaEditor(host.doc.body, {features: {equationNumbering: 'false'}}), /boolean/);
  formula.latex('x^2');
  assert.equal(formula.content(), 'x^2');
  assert.deepEqual(await print.document('snapshot', {widthPt: 120}), ['snapshot', 120]);
  assert.equal(await svg.formula({latex: 'x'}), 'x');
  for (const handle of [formula, print, svg]) handle.dispose();
  assert.equal(host.frames.size, 0);
});

test('failed initialization, wrong API, cancellations and timeouts release their frames', async () => {
  const {mountFormulaEditor} = await client;
  for (const child of [
    {},
    {vulgarEditor: {version: 2, latex() {}}},
    {vulgarEditor: {version: 1, captureLayout() {}}},
    {vulgarEditor: {version: 1, latex() {}, async settle() { throw Error('loading failed'); }}},
  ]) {
    const host = page(child);
    await assert.rejects(mountFormulaEditor(host.doc.body), /version 1|loading failed/);
    assert.equal(host.frames.size, 0);
  }
  const host = page({}, () => {});
  await assert.rejects(mountFormulaEditor(host.doc.body, {baseUrl: 'https://other.example/'}), /same origin/);
  await assert.rejects(mountFormulaEditor(host.doc.body, {timeoutMs: 5}), /timed out/);
  assert.equal(host.frames.size, 0);
  const controller = new AbortController();
  const mounting = mountFormulaEditor(host.doc.body, {signal: controller.signal});
  controller.abort();
  await assert.rejects(mounting, {name: 'AbortError'});
  assert.equal(host.frames.size, 0);
});
