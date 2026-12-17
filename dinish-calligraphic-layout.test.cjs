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
const attr = (node, key) => adaptor.getAttribute(node, key);
const advance = w => Math.round(w * 1000);
const run = (cmd, letters) => '\\' + cmd + '{' + letters + '}';
const separate = (cmd, letters) => '{' + [...letters].map(c => run(cmd, c)).join('') + '}';

function measure(doc, tex) {
  const out = doc.convert(tex, {display: false});
  assert.equal(adaptor.tags(out, 'mjx-merror').length, 0, tex);
  const bbox = doc.outputJax.getBBox(doc.outputJax.math, doc);
  return {out, box: [bbox.w, bbox.h, bbox.d].map(advance)};
}

test('DINish advances every Chancery letter by its CHTML width in a single SVG identifier', () => {
  for (const cmd of ['mathcal', 'mathbfcal']) {
    const tex = run(cmd, 'XYZABC');
    const {out, box} = measure(svg, tex);
    const paths = adaptor.tags(out, 'path');
    assert.equal(paths.length, 6);
    let position = 0;
    for (const path of paths) {
      const x = Number(attr(path, 'transform')?.match(/translate\(([\d.]+)/)?.[1] ?? 0);
      assert.equal(x, position, tex);
      const code = parseInt(attr(path, 'data-c'), 16);
      const [,, width, {ic = 0}] = html.outputJax.font.getChar('normal', code);
      position += advance(width + ic);
    }
    assert.equal(position, cmd === 'mathcal' ? 4160 : 4319);
    assert.equal(box[0], position, tex);
    assert.equal(measure(html, tex).box[0], position, tex);
  }
});

test('DINish keeps the same Chancery layout in grouped TeX and editable per-letter input', () => {
  for (const cmd of ['mathcal', 'mathbfcal']) {
    for (const format of [s => s, s => s + '^2', s => s + '_n', s => s + '_n^2',
      s => '\\widehat{' + s + '}', s => '\\overline{' + s + '}']) {
      const tex = format(run(cmd, 'XYZ')), editable = format(separate(cmd, 'XYZ'));
      const reference = measure(html, editable).box;
      for (const doc of [html, svg]) assert.deepEqual(measure(doc, tex).box, reference, tex);
    }
  }
  // A single F still needs its own top accent position after laying out a string.
  measure(svg, '\\mathcal{FFF}');
  const {out} = measure(svg, '\\hat{\\mathcal{F}}');
  const accent = adaptor.tags(out, 'path').at(-1);
  assert.match(attr(adaptor.parent(accent), 'transform'), /translate\(471\.7,/);
});
