// SPDX-License-Identifier: GPL-3.0-or-later
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const {transformSync} = require('esbuild');
const {mathjax} = require('@mathjax/src/cjs/mathjax.js');
const {TeX} = require('@mathjax/src/cjs/input/tex.js');
require('@mathjax/src/cjs/input/tex/ams/AmsConfiguration.js');
const {SVG} = require('@mathjax/src/cjs/output/svg.js');
const {CHTML} = require('@mathjax/src/cjs/output/chtml.js');
const {liteAdaptor} = require('@mathjax/src/cjs/adaptors/liteAdaptor.js');
const {RegisterHTMLHandler} = require('@mathjax/src/cjs/handlers/html.js');
const {dinishComponent} = require('./scripts/dinish-font.cjs');
const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const wrappers = {};
const source = fs.readFileSync(path.join(__dirname, 'src/install-math-delimiters.ts'), 'utf8');
vm.runInNewContext(transformSync(source, {loader: 'ts', format: 'cjs'}).code, {module: wrappers});

function renderer(mode, Renderer) {
  const output = {[mode]: {FontData: require('@mathjax/src/cjs/output/' + mode + '/FontData.js')}};
  vm.runInNewContext(dinishComponent(mode), {MathJax: {_: {output}}, structuredClone});
  const fontData = new output.fonts['mathjax-dinish'][mode + '_ts'].MathJaxDinishFont();
  const doc = mathjax.document('', {
    InputJax: new TeX({packages: ['base', 'ams']}),
    OutputJax: new Renderer({fontData, ...(mode === 'svg' ? {fontCache: 'none'} : {})}),
  });
  wrappers.exports.installMathFontLayout(doc.outputJax, 'mathjax-dinish');
  return doc;
}
const html = renderer('chtml', CHTML), svg = renderer('svg', SVG);

const css = (node, prop) => parseFloat(adaptor.getStyle(node, prop)) || 0;
const attr = (node, prop) => adaptor.getAttribute(node, prop);

test('DINish aligns the baseline of short, labelled and assembled lower accents with SVG', () => {
  for (const command of ['underbrace', 'underparen']) {
    for (const base of ['x', 'x+y', '\\smile', '\\mathcal{F}', 'ABCDEFGHIJKLMNO']) {
      for (const display of [false, true]) {
        const tex = '\\' + command + '{' + base + '}_{k}';
        html.convert(base, {display});
        const depth = html.outputJax.getBBox(html.outputJax.math, html).d;
        const out = html.convert(tex, {display});
        const [under] = adaptor.tags(out, 'mjx-under');
        const block = adaptor.firstChild(under);
        assert.equal(adaptor.kind(block), 'mjx-block', tex);
        const offset = css(under, 'padding-top') + css(block, 'margin-top') + Math.max(0, depth);
        const groups = adaptor.tags(svg.convert(tex, {display}), 'g');
        const target = groups.filter(g => attr(g, 'data-mml-node') === 'munder').at(-1);
        const transform = attr(adaptor.childNodes(target)[1], 'transform');
        const y = Number(transform.match(/translate\([^,]+,([-\d.]+)\)/)[1]);
        assert.ok(Math.abs(offset * 1000 + y) < 0.6, tex + ' ' + offset + ' ' + y);
      }
    }
  }
});

test('DINish corrects both nested lower accents even when the outer row has no padding', () => {
  const out = html.convert('\\underparen{\\underbrace{x}}', {display: false});
  const rows = adaptor.tags(out, 'mjx-under');
  assert.equal(rows.length, 2);
  assert.equal(css(rows[1], 'padding-top'), 0);
  for (const row of rows) assert.equal(css(adaptor.firstChild(row), 'margin-top'), -0.06);
});

test('DINish leaves unrelated arrow, line and operator limits alone', () => {
  for (const tex of ['\\underleftarrow{x}', '\\underline{abc}', '\\sum_{k}^n', '\\underset{\\smile}{x}']) {
    const [under] = adaptor.tags(html.convert(tex, {display: true}), 'mjx-under');
    assert.equal(css(adaptor.firstChild(under), 'margin-top'), 0, tex);
  }
});
