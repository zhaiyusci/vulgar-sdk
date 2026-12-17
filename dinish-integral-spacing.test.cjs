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
function renderer(mode, Renderer, layout = 'mathjax-dinish') {
  const output = {[mode]: {FontData: require('@mathjax/src/cjs/output/' + mode + '/FontData.js')}};
  vm.runInNewContext(dinishComponent(mode), {MathJax: {_: {output}}, structuredClone});
  const fontData = new output.fonts['mathjax-dinish'][mode + '_ts'].MathJaxDinishFont();
  const doc = mathjax.document('', {
    InputJax: new TeX({packages: ['base', 'ams']}),
    OutputJax: new Renderer({fontData, ...(mode === 'svg' ? {fontCache: 'none'} : {})}),
  });
  wrappers.exports.installMathFontLayout(doc.outputJax, layout);
  return doc;
}
const html = renderer('chtml', CHTML), svg = renderer('svg', SVG);
const margin = node => adaptor.getStyle(node, 'margin-left');
const attr = (node, name) => adaptor.getAttribute(node, name);
const x = node => Number(attr(node, 'transform')?.match(/translate\(([-\d.]+)/)?.[1] || 0);
const group = (out, kind) => adaptor.tags(out, 'g').find(node => attr(node, 'data-mml-node') === kind);

test('DINish preserves the script scale and local center shift on SVG operators', () => {
  // An extra TeX group puts scaling and centering on different SVG nodes.
  // Both spellings must apply the same transforms in the same order.
  function operator(out) {
    const transform = [];
    const mo = group(out, 'mo');
    for (let node = mo; node && attr(node, 'data-mml-node'); node = adaptor.parent(node)) {
      if (attr(node, 'transform')) transform.unshift(attr(node, 'transform'));
    }
    return transform.join(' ');
  }
  for (const cmd of ['sum', 'prod', 'coprod', 'bigcap', 'bigcup', 'int', 'iint', 'oint', 'surd', 'bigotimes']) {
    for (const mark of ['overset', 'underset']) {
      for (const display of [false, true]) {
        const tex = '\\' + mark + '{\\' + cmd + '}{x}';
        const direct = svg.convert(tex, {display});
        const grouped = svg.convert('\\' + mark + '{{\\' + cmd + '}}{x}', {display});
        const transforms = operator(direct);
        assert.deepEqual(transforms.match(/scale\([^)]+\)/g), ['scale(0.707)'], tex);
        assert.equal(transforms, operator(grouped), tex);
        assert.equal(attr(adaptor.tags(direct, 'svg')[0], 'viewBox'),
          attr(adaptor.tags(grouped, 'svg')[0], 'viewBox'), tex);
      }
    }
  }
  for (const tex of ['x^{\\sum}', 'x_{\\int}']) {
    assert.deepEqual(operator(svg.convert(tex)).match(/scale\([^)]+\)/g), ['scale(0.707)'], tex);
  }
});

test('DINish gives integrands 1.5 mu after single, multiple, contour and dotted integrals', () => {
  for (const command of ['int', 'iint', 'iiint', 'iiiint', 'oint', 'oiint', 'oiiint', 'idotsint']) {
    for (const display of [true, false]) {
      for (const suffix of ['', '_D', '\\limits_0^1']) {
        const tex = '\\' + command + suffix + ' f';
        const out = html.convert(tex, {display});
        assert.equal(adaptor.tags(out, 'mjx-merror').length, 0, tex);
        assert.equal(margin(adaptor.tags(out, 'mjx-mi').at(-1)), '0.083em', tex);
      }
    }
  }
  const nested = html.convert('\\int_0^1\\int_0^1\\frac{a}{b}', {display: true});
  assert.equal(margin(adaptor.tags(nested, 'mjx-msubsup')[1]), '0.083em');
  assert.equal(margin(adaptor.tags(nested, 'mjx-mfrac')[0]), '0.083em');
});

test('DINish aligns the dots in idotsint with the pitch of iint in both sizes', () => {
  for (const display of [true, false]) {
    const pitch = 259;
    const variant = display ? '-largeop' : '-smallop';
    const [,, w, {ic}] = svg.outputJax.font.getChar(variant, 0x222B);
    const half = (w + ic) * 500;
    for (const tex of ['\\idotsint f', '\\idotsint_D f', '\\int\\cdots\\int_0^1 f']) {
      const vector = svg.convert(tex, {display});
      assert.equal(adaptor.tags(vector, 'svg').length, 1, tex);
      const [first, dots, last] = adaptor.childNodes(group(vector, 'math')).map(x);
      // The outer dot centers in the 830-unit ellipsis are at 111 and 719.
      assert.ok(Math.abs(dots + 111 - first - half - pitch) < 0.1, tex);
      assert.ok(Math.abs(last + half - dots - 719 - pitch) < 0.1, tex);
      const out = html.convert(tex, {display});
      assert.equal(adaptor.tags(out, 'mjx-break').length, 0, tex);
      const row = adaptor.childNodes(adaptor.tags(out, 'mjx-math')[0]);
      assert.equal(margin(row[1]), margin(row[2]), tex);
      assert.ok(Math.abs(parseFloat(margin(row[1])) * 1000 - (pitch - half - 111)) <= 0.51, tex);
    }
  }
});

test('DINish centers AMS idotsint limits over the visible dots', () => {
  for (const display of [true, false]) {
    const tex = '\\idotsint\\limits_D^E f';
    const vector = svg.convert(tex, {display});
    const [base, under, over] = adaptor.childNodes(group(vector, 'munderover'));
    const center = x(adaptor.childNodes(base)[3]) + 415;
    const out = html.convert(tex, {display});
    for (const [node, tag] of [[under, 'mjx-under'], [over, 'mjx-over']]) {
      const code = parseInt(attr(adaptor.tags(node, 'path')[0], 'data-c'), 16);
      const half = svg.outputJax.font.getChar('normal', code)[2] * Math.SQRT1_2 * 500;
      assert.ok(Math.abs(x(node) + half - center) < 0.1, tag);
      const padding = adaptor.getStyle(adaptor.tags(out, tag)[0], 'padding-left');
      assert.ok(Math.abs(parseFloat(padding) * 1000 - x(node)) < 0.6, tag);
    }
    const wide = '\\idotsint\\limits_{A_1\\times\\cdots\\times A_n} f';
    const limits = group(svg.convert(wide, {display}), 'munder');
    // The AMS \!\! before the operator must not push the lower limit
    // beyond the left edge of the exported SVG.
    assert.equal(x(limits) + x(adaptor.childNodes(limits)[1]), 0);
    const lower = adaptor.tags(html.convert(wide, {display}), 'mjx-under')[0];
    assert.equal(adaptor.getStyle(lower, 'padding-left'), '0.334em');
  }
});

test('DINish integral spacing is local and leaves other thin spaces and explicit kerns alone', () => {
  const original = renderer('chtml', CHTML, 'mathjax-noto');
  for (const tex of ['\\sin x', '\\sum_i x', 'a\\cdots b', '\\int\\, x', '\\int\\!x', 'x^{\\int f}']) {
    const content = doc => adaptor.innerHTML(doc.convert(tex, {display: true}));
    assert.equal(content(html), content(original), tex);
  }
  const reference = original.convert('\\idotsint_D f', {display: true});
  assert.equal(attr(adaptor.tags(reference, 'mjx-mo')[1], 'space'), '2');
  assert.equal(attr(adaptor.tags(reference, 'mjx-mi').at(-1), 'space'), '2');
});
