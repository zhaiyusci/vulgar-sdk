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
    const root = document.querySelector('[data-slate-editor], #textFlow, .document-zoom-surface');
    const paragraphs = [...root.querySelectorAll('.slate-p')];
    const formulas = [...root.querySelectorAll('.inline-formula')];
    const first = (paragraphs[0] || formulas[0]).getBoundingClientRect();
    const x = paragraphs.length ? first.left : formulas[0].parentElement.getBoundingClientRect().left;
    const box = el => {
      const r = el.getBoundingClientRect();
      return [r.left - x, r.top - first.top, r.width, r.height];
    };
    const math = formulas.map(el => el.querySelector('mjx-math'));
    const paper = document.querySelector('#officePaperStage');
    return {
      boxes: [...paragraphs, ...formulas, ...math, ...root.querySelectorAll('mjx-math mjx-c, mjx-math mjx-utext')].map(box),
      rows: math.map(el => Array.from(el.querySelectorAll('mjx-linebox'), line => line.querySelectorAll('mjx-c').length)),
      heights: math.map(el => {
        const style = getComputedStyle(el);
        return box(el)[3] - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      }),
      paragraphs: paragraphs.map(box),
      heightPt: paper ? Math.round(paper.getBoundingClientRect().height * 3 / 4)
        : Number(document.querySelector('meta[name="vn-page-height-pt"]')?.content),
      color: getComputedStyle(paragraphs[0] || formulas[0]).color,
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
      .every(el => !!el.querySelector('mjx-linebox') === wrap), wrapped);
  };
  await resize(162, true);
  const live = await compare(page, output, 162, true);
  assert.ok(live.rows.every(rows => rows.length >= 2));
  await checkVector(page, live, 162);
  assert.equal(await page.evaluate(() => window.vulgarEditor.saveBlock().document), saved, 'Reflow edited the document');
  for (const [i, lines] of live.rows.entries()) {
    const formula = page.locator('#plateMount .inline-formula').nth(i);
    const line = formula.locator('mjx-linebox').nth(1);
    const area = await formula.boundingBox(), r = await line.boundingBox();
    await page.mouse.click(area.x + 1, r.y + r.height / 2);
    assert.equal(await page.locator('#mathInput').evaluate(input => input.selectionStart), lines[0],
      'Clicking the left edge of row two moved to the start of the formula');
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
    await open('document');
    await page.evaluate(async doc => {
      window.vulgarEditor.setWidth(236);
      window.vulgarEditor.load(doc);
      await window.vulgarEditor.settle();
    }, file([p(text('Before')), p(text('', {fontSize: '24pt'})), p(text('After')), row('display', long, true, false)]));
    const doc = await compare(page, output, 236);
    assert.ok(doc.paragraphs[1][3] > doc.paragraphs[0][3], 'Blank line lost its type size');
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
