// SPDX-License-Identifier: GPL-3.0-or-later
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {startDemoServer} = require('./demo.cjs');

const long = 'a+b+c+d+e+f+g+h+i+j+k+l+m+n+o+p+q+r';
const text = (text, marks) => ({text, ...marks});
const p = (...children) => ({type: 'p', children});
const equation = (id, texExpression, display = false, numbered = display) => ({
  type: 'inline_equation', id, texExpression, display, numbered, children: [text('')],
});
const row = (...args) => p(text(''), equation(...args), text(''));
const file = value => JSON.stringify({version: 1, value, typography: {
  bodyFont: 'Arial', bodyPt: 12, mathPt: null, mathFont: 'mathjax-dinish',
}});

function close(a, b, message, tolerance = .5) {
  assert.ok(Math.abs(a - b) <= tolerance, message + ' (' + a + ' vs ' + b + ')');
}

// Ignore the application's outer paper margins. Compare the text area,
// including blank lines, list indents and the positions of individual glyphs.
async function geometry(page) {
  return page.evaluate(() => {
    const output = document.querySelector('svg[data-vn-page]');
    const root = output || document.querySelector('[data-slate-editor], #textFlow, .document-zoom-surface');
    const paragraphs = [...root.querySelectorAll('.slate-p')];
    const formulas = [...root.querySelectorAll('.inline-formula')];
    function screenRect(el, recorded = false) {
      if (!output) return el.getBoundingClientRect();
      if (recorded || el.matches('svg.inline-formula')) {
        const [x, y, w, h] = recorded ? el.dataset.vnBox.split(' ').map(Number)
          : ['x','y','width','height'].map(attr => +el.getAttribute(attr));
        const m = el.parentElement.getScreenCTM();
        return new DOMRect(m.e+x*m.a,m.f+y*m.d,w*m.a,h*m.d);
      }
      return el.getBoundingClientRect();
    }
    const first = screenRect(paragraphs[0] || formulas[0],true);
    const x = paragraphs.length ? first.left : root.getBoundingClientRect().left;
    const box = (el, recorded) => {
      const r = screenRect(el,recorded);
      return [r.left-x,r.top-first.top,r.width,r.height];
    };
    const math = formulas.map(el => output ? el : el.querySelector('mjx-container > svg'));
    const paper = document.querySelector('#officePaperStage');
    return {
      boxes: [...paragraphs,...formulas].map(el => box(el,true)).concat(
        math.map(el => box(el)),math.flatMap(el => [...el.querySelectorAll('use,text:not(:empty),g[data-mml-node=mfrac]>rect')].map(glyph => box(glyph)))),
      rows: math.map(el => Array.from(el.querySelectorAll('[data-mjx-linebox]'), line => line.querySelectorAll('use').length)),
      heights: math.map(el => box(el)[3]),
      paragraphs: paragraphs.map(el => box(el,true)),
      heightPt: paper ? Math.round(paper.getBoundingClientRect().height * 3 / 4)
        : Number(document.querySelector('meta[name="vn-page-height-pt"]')?.content),
      color: output ? getComputedStyle(root.querySelector('text') || formulas[0]).fill : getComputedStyle(paragraphs[0] || formulas[0]).color,
    };
  });
}

async function outputGeometry(output, html, widthPt) {
  await output.setViewportSize({width: Math.ceil(widthPt * 4 / 3), height: 2400});
  await output.setContent(html);
  await output.evaluate(() => document.fonts.ready);
  return geometry(output);
}

async function printedPageCount(output) {
  const pdf = await output.pdf({preferCSSPageSize: true, printBackground: true});
  return pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length;
}

async function compare(page, output, widthPt, includeHtml = false) {
  const live = await geometry(page);
  const print = await page.evaluate(widthPt => window.vulgarEditor.print({widthPt}), widthPt);
  const samples = [['print', print]];
  if (includeHtml) samples.push(['HTML', await page.evaluate(async () => (await window.vulgarEditor.exportBlock()).html)]);
  for (const [kind, html] of samples) {
    const result = await outputGeometry(output, html, widthPt);
    if (live.heightPt) assert.equal(result.heightPt, live.heightPt, kind + ' changed the block height');
    if (kind === 'print' && live.heightPt) {
      // A correct CSS page size alone does not prevent a blank overflow page.
      assert.equal(await printedPageCount(output), 1, 'Extra page in auto-height block');
    }
    assert.deepEqual(result.rows, live.rows, kind + ' line breaks');
    assert.equal(result.boxes.length, live.boxes.length, kind + ' number of boxes');
    result.boxes.forEach((box, i) => box.forEach((v, j) => close(v, live.boxes[i][j], kind + ' box ' + i + ', coordinate ' + j)));
  }
  return live;
}

async function loadBlock(page, value, layoutWidthPt, mathFont = 'mathjax-dinish') {
  await page.evaluate(async input => {
    window.vulgarEditor.loadBlock(input);
    await window.vulgarEditor.settle();
  }, {document: file(value), layoutWidthPt, mathFont, fontSize: 18, bodyFont: 'Arial', lineSpacing: 1.4, color: '#14435a'});
}

async function checkParagraphs(page, output) {
  const list = s => ({...p(text(s)), listStyleType: 'decimal', indent: 1});
  await loadBlock(page, [p(text('First')), p(text('Second')), list('One'), list('Two'),
    row('sum', '\\sum_{i=1}^n x_i=\\frac{n(n+1)}{2}', true), p(text('End'))], 360);
  const live = await compare(page, output, 360, true);
  assert.ok(live.paragraphs[2][0] > 0, 'List marker needs a gutter');
  close(live.paragraphs[1][1], 24 * 1.4, 'Block paragraph spacing');
  const override = await page.evaluate(() => window.vulgarEditor.print(
    {widthPt: 360}, {lineSpacing: 2, paragraphSpacing: 'document', textColor: '#991100'}));
  const result = await outputGeometry(output, override, 360);
  assert.equal(result.color, 'rgb(153, 17, 0)');
  assert.ok(result.paragraphs[1][1] > 48, 'Explicit paragraph spacing was lost');
  const paged = await page.evaluate(() => window.vulgarEditor.print({widthPt: 360, heightPt: 120}));
  await outputGeometry(output, paged, 360);
  assert.ok(await printedPageCount(output) > 1, 'Fixed-height printing must still paginate');
}

async function checkVector(page, live, widthPt) {
  const {items, heightPt} = await page.evaluate(async () => {
    const {vectorScene} = await window.vulgarEditor.exportVectorBlock();
    const items = vectorScene.items.filter(i => i.kind === 'svg').map(item => {
      const svg = new DOMParser().parseFromString(item.svg, 'image/svg+xml');
      return {height: item.height * 4 / 3, right: item.x + item.width,
        rows: Array.from(svg.querySelectorAll('[data-mjx-linebox]'), line => line.querySelectorAll('use').length)};
    });
    return {items, heightPt: vectorScene.heightPt};
  });
  assert.equal(heightPt, live.heightPt, 'Vector and print height differ');
  assert.deepEqual(items.map(i => i.rows), live.rows, 'SVG glyph count per line');
  items.forEach((item, i) => {
    assert.ok(item.right <= widthPt + 1, 'SVG overflowed the page');
    close(item.height, live.heights[i], 'SVG height ' + i, 1);
  });
}

async function checkWrapping(page, output) {
  const value = [row('inline', long), row('numbered', long, true)];
  await loadBlock(page, value, 570);
  const saved = await page.evaluate(() => window.vulgarEditor.saveBlock().document);
  const resize = async (width, wrapped) => {
    await page.evaluate(w => window.vulgarEditor.setWidth(w), width);
    // No settle() here. Width-only changes must update the visible editor.
    await page.waitForFunction(wrap => [...document.querySelectorAll('#plateMount .inline-formula')]
      .every(el => !!el.querySelector('[data-mjx-linebox]') === wrap), wrapped);
  };
  await resize(162, true);
  const live = await compare(page, output, 162, true);
  assert.ok(live.rows.every(rows => rows.length >= 2));
  await checkVector(page, live, 162);
  assert.equal(await page.evaluate(() => window.vulgarEditor.saveBlock().document), saved, 'Reflow edited the document');
  for (const [i, lines] of live.rows.entries()) {
    const formula = page.locator('#plateMount .inline-formula').nth(i);
    const first = formula.locator('[data-mjx-linebox]').first();
    const last = await first.locator('.math-item').last().boundingBox();
    await page.mouse.click(last.x + last.width * .8, last.y + last.height / 2);
    const end = await formula.locator('.math-caret').boundingBox();
    assert.equal(await page.locator('#mathInput').evaluate(input => input.selectionStart), lines[0]);
    close(end.x, last.x + last.width, 'Clicking the end of row one jumped to row two');
    assert.ok(end.y >= last.y && end.y <= last.y + last.height + .5);
    const line = formula.locator('[data-mjx-linebox]').nth(1);
    const area = await formula.boundingBox(), r = await line.boundingBox();
    await page.mouse.click(area.x + 1, r.y + r.height / 2);
    assert.equal(await page.locator('#mathInput').evaluate(input => input.selectionStart), lines[0],
      'Clicking the left edge of row two moved to the start of the formula');
    const start = await formula.locator('.math-caret').boundingBox();
    assert.ok(start.y >= r.y && start.y <= r.y + r.height, 'Same offset must also be reachable on row two');
    const glyph = await line.locator('.math-item').nth(2).boundingBox();
    await page.mouse.click(glyph.x + glyph.width / 4, glyph.y + glyph.height / 2);
    const index = lines[0] + 2;
    await page.waitForFunction(n => document.querySelector('#mathInput').selectionStart === n, index);
    const caret = await formula.locator('.math-caret').boundingBox();
    assert.ok(caret.y >= r.y && caret.y <= r.y + r.height, 'Caret must follow the clicked line');
    await page.keyboard.insertText('v');
    assert.equal(await page.locator('#mathInput').inputValue(), long.slice(0, index) + 'v' + long.slice(index));
    await page.keyboard.press('Control+z');
    await page.evaluate(() => window.vulgarEditor.settle());
    assert.equal(await page.locator('#mathInput').inputValue(), long);
  }
  await resize(570, false);
  // Editing legacy TeX-only nodes can add a native editor snapshot.
  const restored = await page.evaluate(() => JSON.parse(window.vulgarEditor.saveBlock().document));
  assert.deepEqual(restored.value.map(p => p.children[1].texExpression), [long, long]);
  await loadBlock(page, [...value, row('space', 'A\\cap B=\\emptyset,\\quad D=\\mathcal{F}(x)+\\mathscr{F}(x)')], 162, 'mathjax-asana');
  await checkVector(page, await compare(page, output, 162), 162);
  await loadBlock(page, [row('short', 'A+B'), row('sum', '\\sum_{k=1}^{n}k=\\frac{n(n+1)}{2}', true)], 162, 'mathjax-newcm');
  await checkVector(page, await compare(page, output, 162), 162);
  await loadBlock(page, value, 267, 'mathjax-stix2');
  await checkVector(page, await compare(page, output, 267), 267);
}

async function checkLongBlock(page, output) {
  // Plate starts another chunk after 32 paragraphs. Measuring an off-screen
  // chunk as empty used to clip the PDF after its first 32 paragraphs.
  const value = Array.from({length: 65}, (_, i) => p(text('Row ' + (i + 1))));
  value[32] = row('middle', 'a^2+b^2=c^2');
  await loadBlock(page, value, 315);
  const live = await compare(page, output, 315, true);
  assert.equal(live.paragraphs.length, 65);
  const [, y, , height] = live.paragraphs.at(-1);
  close(live.heightPt, (y + height) * .75 + 1, 'Page height must include the last paragraph', 1);
  const vector = await page.evaluate(async () => {
    const {vectorScene: scene} = await window.vulgarEditor.exportVectorBlock();
    return {height: scene.heightPt, last: scene.items.filter(item => item.kind === 'text').at(-1)};
  });
  assert.equal(vector.height, live.heightPt);
  assert.equal(vector.last.text, 'Row 65');
  assert.ok(vector.last.y >= y * .75 && vector.last.y < vector.height);
}

async function checkMathTokens(page, output) {
  // Removing block padding must not clip ink above MathJax's text box.
  const ink = [row('ink', '\\text{汉字测试 jQéĀ}', true)];
  await loadBlock(page, ink, 360);
  const initial = await compare(page, output, 360, true);
  // Changing the active font and returning must not alter the advance
  // of a space in a prose run when MathJax's helper font is now cached.
  await loadBlock(page, ink, 360, 'mathjax-newcm');
  await compare(page, output, 360);
  await loadBlock(page, ink, 360);
  assert.deepEqual((await compare(page, output, 360, true)).boxes, initial.boxes);
  const display = '#plateMount .inline-formula.display-formula';
  for (const target of [page, output]) {
    assert.equal(await target.locator(display).evaluate(el => getComputedStyle(el).overflowY), 'visible');
  }
  await loadBlock(page, [row('wide', '\\text{ABCDEFGHIJKLMNOPQRSTUVWXYZ}', true)], 137.5);
  assert.ok(await page.locator(display).evaluate(el => {
    el.scrollLeft = el.scrollWidth;
    return getComputedStyle(el).overflowX === 'auto' && el.scrollLeft > 0;
  }), 'An indivisible wide term must remain scrollable');
  await loadBlock(page, [
    row('parens', '\\left(a+b+c+d+e+f+g+h+i+j+k+l\\right)^2'),
    row('integral', '\\int_0^T x(t)\\mathrm{d}t=\\idotsint_F x\\mathrm{d}x', true),
    row('limits', 'a+b+c+d+e+f+g=\\idotsint\\limits_D f', true),
  ], 137.5);
  await compare(page, output, 137.5, true);
  for (const target of [page, output]) {
    const dots = target.locator('#plateMount use[data-c="22EF"]');
    assert.deepEqual(await dots.evaluateAll(nodes => nodes.map(dot =>
      (dot.closest('[data-mjx-linebox]') || dot.closest('[data-mml-node=math]')).querySelectorAll('use[data-c="222B"]').length)), [2, 2]);
  }
  await loadBlock(page, [row('decimal', '123.45'), row('digits', '1+2+3+4+5+6+7+8+9+10+11+12+13+14+15', true)], 162);
  await checkVector(page, await compare(page, output, 162), 162);
  const number = page.locator('#plateMount .inline-formula').first();
  assert.equal(await number.locator('[data-mml-node=mn]').count(), 1);
  assert.equal(await number.locator('.math-item').count(), 6);
  const dot = await number.locator('.math-item').nth(3).boundingBox();
  await page.mouse.click(dot.x + dot.width / 4, dot.y + dot.height / 2);
  const input = page.locator('#mathInput');
  assert.equal(await input.evaluate(el => el.selectionStart), 3);
  await page.keyboard.insertText('8');
  assert.equal(await input.inputValue(), '1238.45');
  await page.keyboard.press('Control+z');
  await page.evaluate(() => window.vulgarEditor.settle());
  assert.equal(await input.inputValue(), '123.45');
  // A two-digit label leaves just enough space for a break inside the
  // fenced power. Editing marks must not make it an extra level deeper.
  await loadBlock(page, [row('variance', '\\sum_{i=1}^n\\left(x_i-\\bar x\\right)^2=\\sum_{i=1}^n x_i^2-n\\bar x^2', true)], 162);
  await page.evaluate(async () => {
    window.vulgarEditor.setEquationNumberOffset(18);
    await window.vulgarEditor.settle();
  });
  await checkVector(page, await compare(page, output, 162), 162);
  await loadBlock(page, [row('fractions', '\\frac{a+b+c+d}{e+f+h}+\\frac{b}{d}+x+\\sqrt{a^2+b^2+c^2}', true)], 162, 'mathjax-noto');
  await compare(page, output, 162);
}

async function checkTable(page, output) {
  const cell = child => ({type: 'td', children: [child]});
  const table = {type: 'table', colSizes: [237, 290], children: [
    {type: 'tr', children: [cell(p(text('Key'))), cell(row('cell', long))]},
  ]};
  await page.evaluate(async doc => {
    window.vulgarEditor.setWidth(510);
    window.vulgarEditor.load(doc);
    await window.vulgarEditor.settle();
  }, file([p(text('Before')), table, p(text('After')), row('aligned', '\\begin{aligned}a+b&=c+d\\\\x&=y\\end{aligned}', true)]));
  await compare(page, output, 510);
  const saved = await page.evaluate(() => window.vulgarEditor.save());
  const narrow = await page.evaluate(() => window.vulgarEditor.print({widthPt: 260}));
  await outputGeometry(output, narrow, 260);
  const metrics = await output.evaluate(() => {
    const root = document.querySelector('svg[data-vn-page]').viewBox.baseVal;
    const table = document.querySelector('g[role=table]');
    const [left,,width] = table.dataset.vnBox.split(' ').map(Number);
    const cells = Array.from(table.querySelectorAll('[role=cell]'), cell => +cell.dataset.vnBox.split(' ')[2]);
    return {width: root.width, right: left+width,ratio: cells[0]/cells[1],
      lines: table.querySelectorAll('[data-mjx-linebox]').length};
  });
  close(metrics.right, metrics.width, 'Resized table must fit on the page');
  close(metrics.ratio, 237 / 290, 'Printed column ratio', .001);
  assert.ok(metrics.lines > 1);
  assert.equal(await page.evaluate(() => window.vulgarEditor.save()), saved);
  await page.evaluate(async () => {
    window.vulgarEditor.setWidth(260);
    await window.vulgarEditor.settle();
  });
  await compare(page, output, 260);
  assert.equal(await page.evaluate(() => window.vulgarEditor.save()), saved, 'Page fit changed the saved widths');

  const zoom = page.locator('#documentZoomDock select');
  await zoom.selectOption('125');
  await page.locator('#plateMount .slate-p').first().click();
  const cellNode = page.locator('#plateMount td[data-table-cell-id]').first();
  const resize = async (handle, dx, dy) => {
    await page.evaluate(() => window.vulgarEditor.settle());
    const start = await handle.boundingBox();
    // The outermost handle straddles the edge of the scroll container.
    const x = start.x + start.width / 4, y = start.y + start.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, {steps: 4});
    await page.mouse.up();
    await page.evaluate(() => window.vulgarEditor.settle());
    const end = await handle.boundingBox();
    if (dx) close(end.x - start.x, dx, 'Column handle must follow the pointer', 1.5);
    if (dy) close(end.y - start.y, dy, 'Row handle must follow the pointer', 1.5);
  };
  const right = page.locator('#plateMount td[data-table-cell-id]').last().locator('.cursor-col-resize').first();
  const divider = cellNode.locator('.cursor-col-resize').first();
  const original = await divider.boundingBox();
  await resize(right, -40, 0);
  close((await divider.boundingBox()).x, original.x, 'Dragging the outside edge moved another divider');
  await page.keyboard.press('Control+z');
  await page.evaluate(() => window.vulgarEditor.settle());
  assert.equal(await page.evaluate(() => window.vulgarEditor.save()), saved, 'Undo must restore all columns');
  await resize(divider, 40, 0);
  await resize(cellNode.locator('.cursor-row-resize').first(), 0, 40);
  await zoom.selectOption('100');
  await page.evaluate(() => window.vulgarEditor.settle());
  await compare(page, output, 260);
  const resized = await page.evaluate(() => window.vulgarEditor.save());
  await page.evaluate(async doc => {
    window.vulgarEditor.load(doc);
    await window.vulgarEditor.settle();
  }, resized);
  assert.equal(await page.evaluate(() => window.vulgarEditor.save()), resized, 'Resized table changed on reopen');
  await compare(page, output, 260);
}

async function main() {
  const server = await startDemoServer();
  let browser;
  try {
    browser = await chromium.launch({channel: process.env.BROWSER_CHANNEL || undefined, headless: true});
    const page = await browser.newPage({viewport: {width: 1400, height: 980}});
    const output = await browser.newPage();
    const errors = [];
    for (const p of [page, output]) p.on('pageerror', err => errors.push(err.message));
    const open = async mode => {
      await page.goto('http://127.0.0.1:' + server.address().port + '/assets/' + mode + '.html?locale=en');
      await page.waitForFunction(() => window.vulgarEditor?.version === 1);
    };
    await open('block');
    await checkParagraphs(page, output);
    await checkWrapping(page, output);
    await checkLongBlock(page, output);
    await checkMathTokens(page, output);
    await open('document');
    await page.evaluate(async doc => {
      window.vulgarEditor.setWidth(236);
      window.vulgarEditor.load(doc);
      await window.vulgarEditor.settle();
    }, file([p(text('Before')), p(text('', {fontSize: '24pt'})), p(text('After')), row('display', long, true, false)]));
    const doc = await compare(page, output, 236);
    assert.ok(doc.paragraphs[1][3] > doc.paragraphs[0][3], 'Blank line lost its type size');
    await checkTable(page, output);
    await open('formula');
    for (const display of [true, false]) {
      await page.evaluate(async ({long, display}) => {
        const editor = window.vulgarEditor;
        editor.setWidth(162);
        editor.latex(long, {display, numbered: false});
        editor.setMathFont('mathjax-dinish');
        await editor.settle();
      }, {long, display});
      const formula = await compare(page, output, 162);
      assert.ok(formula.rows[0].length > 1);
    }
    assert.deepEqual(errors, []);
    console.log('Passed WYSIWYG layout, line breaks, editing, HTML, print and SVG checks.');
  } finally {
    try { await browser?.close(); } finally { server.close(); }
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
