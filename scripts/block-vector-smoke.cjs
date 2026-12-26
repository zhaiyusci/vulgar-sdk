// SPDX-License-Identifier: GPL-3.0-or-later
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {startDemoServer} = require('./demo.cjs');

const paragraph = 'Wrapped paragraph contains repeated runs with live line breaks and enough prose for several measured lines.';
const fixture = {
  layoutWidthPt: 202, paddingPt: 10, fontSize: 18, bodyFont: 'Arial',
  mathFont: 'mathjax-newcm', color: '#203040', equationNumberOffset: 3,
  document: JSON.stringify({version: 1, value: [
    {type: 'p', children: [
      {text: 'Start '},
      {type: 'inline_equation', id: 'inline', texExpression: '\\textcolor{red}{\\frac{x}{2}}', children: [{text: ''}]},
      {text: ' tail'},
    ]},
    {type: 'p', children: [
      {text: '彩色 bold', bold: true, italic: true, underline: true, fontSize: '24pt', color: '#145678', backgroundColor: '#ffff44'},
    ]},
    {type: 'p', children: [{text: paragraph}]},
    {type: 'equation', id: 'first', texExpression: 'a=b', numbered: true, children: [{text: ''}]},
    {type: 'equation', id: 'second', texExpression: 'x+y=z', numbered: true, children: [{text: ''}]},
  ]}),
};

// The local MathJax SVG cache may allocate different IDs at every export.
// Inspect the actual label glyphs and path data instead of comparing XML.
async function inspectVectors(page, scene) {
  return page.evaluate(items => items.filter(item => item.kind === 'svg').map(item => {
    const doc = new DOMParser().parseFromString(item.svg, 'image/svg+xml');
    if (doc.querySelector('parsererror')) throw Error('Invalid formula SVG.');
    // mtext inherits the prose family. MathJax emits SVG text for these labels
    // and glyph references for labels typeset with an explicit math style.
    const label = Array.from(doc.querySelectorAll('svg[data-labels] text, svg[data-labels] [data-c]'),
      node => node.localName === 'text' ? node.textContent : String.fromCodePoint(parseInt(node.dataset.c, 16))).join('');
    const paths = Array.from(doc.querySelectorAll('path'), path => path.getAttribute('d'));
    return {label, paths};
  }), scene.items);
}

function checkGeometry(actual, expected) {
  assert.equal(actual.widthPt, expected.widthPt);
  assert.equal(actual.heightPt, expected.heightPt);
  assert.equal(actual.items.length, expected.items.length);
  actual.items.forEach((item, i) => {
    const other = expected.items[i];
    for (const key of ['kind', 'text', 'color']) assert.equal(item[key], other[key]);
    for (const key of ['x', 'y', 'width', 'height']) {
      assert.ok(Math.abs(item[key] - other[key]) < 0.35,
        'Item ' + i + ' changed ' + key + ' from ' + other[key] + ' to ' + item[key]);
    }
  });
}

async function checkEditor(page) {
  const saved = await page.evaluate(async source => {
    const editor = window.vulgarEditor;
    editor.loadBlock(source);
    await editor.settle();
    return editor.exportVectorBlock();
  }, fixture);
  const scene = saved.vectorScene;
  assert.equal(scene.widthPt, fixture.layoutWidthPt - 2 * fixture.paddingPt);
  assert.equal(scene.heightPt, saved.contentHeightPt);
  assert.equal(saved.heightPt, scene.heightPt + 2 * fixture.paddingPt);
  assert.equal(saved.equationNumberCount, 2);
  assert.equal(saved.html, undefined);
  const {items} = scene;
  const first = items.findIndex(item => item.kind === 'svg');
  assert.equal(items[first - 1].text, 'Start ');
  assert.equal(items[first + 1].text, ' tail');
  assert.equal(items[first - 1].color, fixture.color);
  assert.match(items[first].svg, /(?:red|#ff0000|rgb\(255,\s*0,\s*0\))/i);
  const vectors = await inspectVectors(page, scene);
  assert.deepEqual(vectors.map(v => v.label), ['', '(4)', '(5)']);
  assert.ok(vectors.every(v => v.paths.length > 0));
  const rich = items.find(item => item.text === '彩色 bold');
  assert.equal(rich.fontSize, 24);
  assert.ok(rich.fontWeight >= 600);
  assert.equal(rich.fontStyle, 'italic');
  assert.equal(rich.color, '#145678');
  const highlight = items.findIndex(item => item.kind === 'rect' && item.color === '#ffff44');
  assert.ok(highlight >= 0 && highlight < items.indexOf(rich), 'Highlight must paint before text.');
  assert.ok(items.some(item => item.kind === 'rect' && item.color === rich.color && item.y > rich.y && item.height < 3));

  // Compare line breaks with the actual browser layout, independent of the exporter.
  const live = await page.evaluate(text => {
    const root = document.querySelector('#plateMount');
    const leaf = Array.from(root.querySelectorAll('[data-slate-string]')).find(el => el.textContent === text);
    const range = document.createRange();
    range.selectNodeContents(leaf);
    return Array.from(range.getClientRects(), rect => ({width: rect.width * 0.75, y: rect.top * 0.75}));
  }, paragraph);
  const lines = items.filter(item => item.kind === 'text' && paragraph.includes(item.text));
  assert.ok(live.length >= 3);
  assert.equal(lines.length, live.length);
  assert.equal(lines.map(line => line.text.trim()).join(' '), paragraph);
  lines.forEach((line, i) => {
    assert.ok(Math.abs(line.width - live[i].width) < 0.35);
    assert.ok(Math.abs((line.y - lines[0].y) - (live[i].y - live[0].y)) < 0.35);
  });

  const zoom = page.locator('#documentZoomDock select');
  const paper = page.locator('#preview');
  const originalWidth = (await paper.boundingBox()).width;
  for (const percent of [175, 1500]) {
    await zoom.selectOption(String(percent));
    await page.waitForFunction(width => Math.abs(document.getElementById('preview').getBoundingClientRect().width - width) < 1,
      originalWidth * percent / 100);
    const zoomed = await page.evaluate(() => window.vulgarEditor.exportVectorBlock());
    assert.equal(zoomed.document, saved.document);
    checkGeometry(zoomed.vectorScene, scene);
  }
  await zoom.selectOption('100');

  const switchFont = font => page.evaluate(async mathFont => {
    window.vulgarEditor.setStyle({mathFont});
    await window.vulgarEditor.settle();
    return (await window.vulgarEditor.exportVectorBlock()).vectorScene;
  }, font);
  const alternate = await inspectVectors(page, await switchFont('mathjax-stix2'));
  assert.ok(alternate[0].paths.length > 0);
  assert.notDeepEqual(alternate[0].paths, vectors[0].paths);
  const restored = await inspectVectors(page, await switchFont(fixture.mathFont));
  assert.deepEqual(restored, vectors);
  return saved;
}

async function checkRenderer(page, saved) {
  const [same, wide] = await page.evaluate(async () => {
    const {createBlockRenderer} = await import('/client/index.js');
    const renderer = await createBlockRenderer({baseUrl: '/assets/', locale: 'en'});
    try {
      const source = window.vulgarEditor.saveBlock();
      // Queue two independent jobs on the same background editor.
      return await Promise.all([
        renderer.renderVector(source),
        renderer.renderVector({...source, layoutWidthPt: 440, equationNumberOffset: 8}),
      ]);
    } finally {
      renderer.dispose();
      if (renderer.frame.isConnected) throw Error('Renderer frame survived disposal.');
    }
  });
  checkGeometry(same.vectorScene, saved.vectorScene);
  assert.equal(wide.vectorScene.widthPt, 440 - 2 * fixture.paddingPt);
  assert.ok(wide.contentHeightPt < same.contentHeightPt);
  assert.equal(wide.equationNumberCount, 2);
  const labels = async result => (await inspectVectors(page, result.vectorScene)).map(v => v.label);
  assert.deepEqual(await labels(same), ['', '(4)', '(5)']);
  assert.deepEqual(await labels(wide), ['', '(9)', '(10)']);
}

async function checkJustifiedText(page) {
  const {scene, words, underline, gap} = await page.evaluate(async () => {
    const editor = window.vulgarEditor;
    const formula = texExpression => ({type: 'inline_equation', id: texExpression, texExpression, children: [{text: ''}]});
    editor.loadBlock({layoutWidthPt: 240, paddingPt: 0, fontSize: 18, bodyFont: 'Arial',
      document: JSON.stringify({version: 1, value: [{type: 'p', align: 'justify', children: [
        {text: 'We choose ', underline: true}, formula('r'), {text: ', so '}, formula('U(r)'),
        {text: ' consequently becomes small at large separations.'},
      ]}]})});
    await editor.settle();
    const root = document.getElementById('plateMount');
    const origin = root.getBoundingClientRect();
    const range = document.createRange();
    function measure(node, start, end) {
      range.setStart(node, start);
      range.setEnd(node, end);
      const rect = range.getBoundingClientRect();
      return {x: (rect.left - origin.left) * 0.75, top: (rect.top - origin.top) * 0.75, width: rect.width * 0.75};
    }
    const leaves = Array.from(root.querySelectorAll('[data-slate-string]'), leaf => leaf.firstChild);
    const words = leaves.flatMap(node => Array.from(node.data.matchAll(/\S+/g), match =>
      ({text: match[0], ...measure(node, match.index, match.index + match[0].length)})));
    const underline = measure(leaves[0], 0, leaves[0].length);
    const gap = measure(leaves[0], 2, 3).width;
    return {scene: (await editor.exportVectorBlock()).vectorScene, words, underline, gap};
  });
  assert.ok(gap > 8, 'Fixture must expand the space after We');
  assert.ok(words.at(-1).top > words[0].top, 'Expected a wrapped paragraph');
  const text = scene.items.filter(item => item.kind === 'text');
  assert.deepEqual(text.map(item => item.text), words.map(word => word.text));
  words.forEach((word, i) => {
    assert.ok(Math.abs(text[i].x - word.x) < 0.03, word.text + ' position');
    assert.ok(Math.abs(text[i].width - word.width) < 0.03, word.text + ' advance');
    assert.ok(Math.abs(text[i].y - text[0].y - (word.top - words[0].top)) < 0.03, word.text + ' line');
  });
  assert.ok(scene.items.some(item => item.kind === 'rect' && item.y > text[0].y &&
    Math.abs(item.x - underline.x) < 0.03 && Math.abs(item.width - underline.width) < 0.03),
    'Underline must span the expanded spaces');
  await page.locator('#documentZoomDock select').selectOption('90');
  const zoomed = await page.evaluate(() => window.vulgarEditor.exportVectorBlock());
  checkGeometry(zoomed.vectorScene, scene);
  const rendered = await page.evaluate(async () => {
    const {createBlockRenderer} = await import('/client/index.js');
    const renderer = await createBlockRenderer({baseUrl: '/assets/', locale: 'en'});
    try {
      return await renderer.renderVector(window.vulgarEditor.saveBlock());
    } finally {
      renderer.dispose();
    }
  });
  checkGeometry(rendered.vectorScene, scene);
  await page.locator('#documentZoomDock select').selectOption('100');
}

async function checkIdeographSpacing(page) {
  const {items, natural, step} = await page.evaluate(async () => {
    const editor = window.vulgarEditor;
    const paragraph = {type: 'p', align: 'justify', children: [{text: '中ABC文字，文字之间的距离'}]};
    editor.loadBlock({layoutWidthPt: 122.25, paddingPt: 0, fontSize: 18, bodyFont: 'Arial, SimSun',
      document: JSON.stringify({version: 1, value: [paragraph]})});
    await editor.settle();
    const leaf = document.querySelector('#plateMount [data-slate-string]');
    const range = document.createRange();
    range.setStart(leaf.firstChild, 0);
    range.setEnd(leaf.firstChild, 1);
    const step = range.getBoundingClientRect().width * 0.75;
    const canvas = document.createElement('canvas').getContext('2d');
    canvas.font = '24px ' + getComputedStyle(leaf).fontFamily;
    const {vectorScene} = await editor.exportVectorBlock();
    const items = vectorScene.items.filter(item => item.kind === 'text');
    return {items, natural: items.map(item => canvas.measureText(item.text).width * 0.75), step};
  });
  assert.deepEqual(items.slice(0, 4).map(item => item.text), ['中', 'ABC', '文', '字']);
  const gap = step - natural[0];
  assert.ok(gap > 0.1, 'Fixture must expand ideographic spacing');
  assert.ok(Math.abs(items[1].x - step) < 0.03);
  assert.ok(Math.abs(items[2].x - (items[1].x + items[1].width + gap)) < 0.05);
  items.forEach((item, i) => assert.ok(Math.abs(item.width - natural[i]) < 0.03, item.text + ' natural width'));
}

async function checkInlineBaselines(page) {
  const results = await page.evaluate(async () => {
    const editor = window.vulgarEditor;
    const formula = (id, texExpression) => ({type: 'inline_equation', id, texExpression, children: [{text: ''}]});
    const documentJson = JSON.stringify({version: 1, value: [{type: 'p', children: [
      {text: 'If '}, formula('long', "C_1=NP(2\\pi\\tau m)^{D/2} C_1'"),
      {text: ', and '}, formula('short', "C_1'"), {text: ' or '}, formula('prime', "C'"), {text: '.'},
    ]}]});
    const rows = [];
    for (const mathFont of ['mathjax-dinish', 'mathjax-noto']) {
      editor.loadBlock({layoutWidthPt: 720, paddingPt: 10, fontSize: 18, mathFontSize: 24,
        bodyFont: 'Arial', mathFont, document: documentJson});
      await editor.settle();
      const {vectorScene: {items}} = await editor.exportVectorBlock();
      const text = items.find(item => item.text?.includes('and'));
      const live = document.querySelectorAll('#plateMount .inline-formula mjx-container > svg');
      const metrics = items.filter(item => item.kind === 'svg').map((item, i) => {
        const svg = new DOMParser().parseFromString(item.svg, 'image/svg+xml').documentElement;
        const {y, width, height} = svg.viewBox.baseVal;
        const em = parseFloat(getComputedStyle(live[i]).fontSize) * 0.75;
        return {baseline: item.y - y * item.height / height, em,
          expectedWidth: width * em / 1000, expectedHeight: height * em / 1000, height: item.height,
          aspect: svg.getAttribute('preserveAspectRatio'),
          advance: live[i].getBoundingClientRect().width * 0.75, width: item.width,
          prime: live[i].querySelector('[data-c="2032"]')?.getBoundingClientRect().top};
      });
      rows.push({mathFont, baseline: text.y, metrics});
    }
    return rows;
  });
  for (const {mathFont, baseline, metrics} of results) {
    assert.equal(metrics.length, 3);
    for (const item of metrics) {
      assert.ok(Math.abs(item.baseline - baseline) < 0.03, mathFont + ' inline baseline');
      // Chromium reserves space in 1/64 CSS pixel steps. Check the actual
      // viewport against the em and the uniform scaling policy separately.
      assert.ok(Math.abs(item.width - item.expectedWidth) < 0.013, mathFont + ' horizontal scale');
      assert.ok(Math.abs(item.height - item.expectedHeight) < 0.013, mathFont + ' vertical scale');
      assert.equal(item.aspect, 'xMidYMid meet');
    }
    if (mathFont === 'mathjax-dinish') {
      const [, stacked, single] = metrics;
      assert.ok(Math.abs(stacked.prime - single.prime) < 0.1, 'A subscript must not lift the prime');
      assert.ok(Math.abs(stacked.advance - stacked.width) < 0.05, 'DINish script advance');
    }
  }
}

async function main() {
  const server = await startDemoServer();
  let browser;
  try {
    const origin = 'http://127.0.0.1:' + server.address().port;
    browser = await chromium.launch({headless: true, channel: process.env.BROWSER_CHANNEL || undefined});
    const page = await browser.newPage({viewport: {width: 1280, height: 900}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = route.request().url();
      if (url.startsWith(origin + '/') || url.startsWith('data:')) return route.continue();
      errors.push('External request: ' + url);
      return route.abort();
    });
    await page.goto(origin + '/assets/block.html?locale=en');
    await page.waitForFunction(() => window.vulgarEditor?.exportVectorBlock);
    const saved = await checkEditor(page);
    await checkRenderer(page, saved);
    await checkJustifiedText(page);
    await checkIdeographSpacing(page);
    await checkInlineBaselines(page);
    assert.deepEqual(errors, []);
    console.log('Passed block vector checks for mixed layout, justification, colors, numbering, zoom, fonts and off-screen rendering.');
  } finally {
    try { await browser?.close(); } finally { server.close(); }
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
