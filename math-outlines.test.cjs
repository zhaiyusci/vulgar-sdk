// SPDX-License-Identifier: GPL-3.0-or-later
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {buildSync} = require('esbuild');
const {mathjax} = require('@mathjax/src/cjs/mathjax.js');
const {TeX} = require('@mathjax/src/cjs/input/tex.js');
const {MathML} = require('@mathjax/src/cjs/input/mathml.js');
const {SVG} = require('@mathjax/src/cjs/output/svg.js');
const {liteAdaptor} = require('@mathjax/src/cjs/adaptors/liteAdaptor.js');
const {RegisterHTMLHandler} = require('@mathjax/src/cjs/handlers/html.js');
const {loadFont} = require('./scripts/math-outlines.cjs');
const outlines = require('./dist/math-outlines.json');

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const mod = {};
const bundle = buildSync({entryPoints:['src/mathjax-layout.ts'], bundle:true, format:'cjs', write:false});
vm.runInNewContext(bundle.outputFiles[0].text, {module:mod});
const attr = (node, name) => adaptor.getAttribute(node, name);

for (const [id, data] of Object.entries(outlines)) {
  const font = loadFont(id.slice(8));
  function documentFor(input) {
    const output = new SVG({fontData:font, fontCache:'none'});
    const doc = mathjax.document('', {InputJax:input, OutputJax:output});
    mod.exports.installMathLayout(output, id);
    return doc;
  }

  test(id + ' radicals keep one closed contour and a constant weight at every join', () => {
    const doc = documentFor(new TeX());
    const sizes = font.getDelimiter(0x221A).sizes;
    assert.equal(data.sizes.length, sizes.length);
    for (const size of [...new Set(sizes), 10]) {
      // A strut just under the size limit, allowing for the radical clearance.
      const height = (size - 0.32).toFixed(3);
      const root = doc.convert('\\sqrt{\\rule{1em}{' + height + 'em}}', {display:true});
      const paths = adaptor.tags(root, 'path');
      assert.equal(paths.length, 1);
      const d = attr(paths[0], 'd');
      assert.match(d, /^M[^MmZz]+Z$/);
      const expected = data.sizes[sizes.indexOf(size)] || data.tall;
      assert.ok(d.endsWith(expected.hook + 'Z'), 'wrong hook at ' + size);
      const [left,,end,weight,inner,x,y] = d.match(/-?[\d.]+/g).map(Number);
      const slope = (inner - x) / (y - weight);
      const normal = (inner - left + slope * weight) / Math.hypot(1, slope);
      assert.ok(end > inner && y > weight && weight > 0 && Math.abs(normal - weight) < 0.01, d);
    }
  });

  test(id + ' tall delimiters trace the original caps without separate extenders', () => {
    const doc = documentFor(new MathML());
    for (const [char, {contours}] of Object.entries(data.fences)) {
      const root = doc.convert('<math><mrow><mo stretchy="true">' + char +
        '</mo><mspace height="9em" width="1em"/></mrow></math>');
      const paths = adaptor.tags(root, 'path');
      assert.equal(paths.length, 1, char);
      const d = attr(paths[0], 'd');
      assert.equal(attr(paths[0], 'fill-rule'), 'evenodd', char);
      assert.equal(d.match(/M/g).length, contours.length, char);
      assert.equal(d.match(/Z/g).length, contours.length, char);
      assert.doesNotMatch(d, /NaN|Infinity|undefined/);
      assert.equal(adaptor.tags(root, 'svg').length, 1, char);
    }
  });

  test(id + ' floor and ceiling select the same size class as square brackets', () => {
    const doc = documentFor(new TeX());
    for (const operand of ['x', 'x_{x_{x_2}}', '\\frac{a}{b}', '\\sqrt{\\frac{a}{b}}',
      '\\frac{a}{\\frac{b}{c}}', '\\frac{\\frac{b}{c}}{a}', '\\rule{0pt}{4.1em}x',
      '\\rule[-4em]{0pt}{4em}x', '\\frac{\\rule{0pt}{6em}a}{b}']) {
      const bounds = [['[',']'], ['\\lfloor','\\rfloor'], ['\\lceil','\\rceil']].map(([l,r]) => {
        const root = doc.convert('\\left' + l + ' ' + operand + '\\right' + r, {display:true});
        const [,top,,height] = attr(adaptor.tags(root, 'svg')[0], 'viewBox').split(' ').map(Number);
        return [top, top + height];
      });
      // Native signs can be slightly shorter because they have only one foot.
      const tolerance = /-(dinish|lete)$/.test(id) ? 1 : 32;
      for (const [top,bottom] of bounds.slice(1)) {
        assert.ok(Math.abs(top - bounds[0][0]) <= tolerance && Math.abs(bottom - bounds[0][1]) <= tolerance,
          operand + ' ' + JSON.stringify(bounds));
      }
    }
  });
}
