// SPDX-License-Identifier: GPL-3.0-or-later
const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const {dinishComponent} = require('./scripts/dinish-font.cjs');

const output = {svg: {FontData: require('@mathjax/src/cjs/output/svg/FontData.js')}};
vm.runInNewContext(dinishComponent('svg'), {MathJax: {_: {output}}, structuredClone});
const font = new output.fonts['mathjax-dinish'].svg_ts.MathJaxDinishFont();
const glyph = (ch, variant = 'normal') => font.getChar(variant, ch.codePointAt(0));

test('DINish gives the circled asterisk, ring and dash the same frame as the circled dot', () => {
  const frame = ch => glyph(ch)[3].p.split('ZM').slice(0, 2);
  for (const ch of '⊚⊛⊝') {
    assert.deepEqual([...glyph(ch)].slice(0, 3), [0.543, -0.013, 0.594], ch);
    assert.deepEqual(frame(ch), frame('⊙'), ch);
  }
  // The innermost contour has quadratic segments. Keep an opening of at
  // least 0.100 em in both directions so ⊚ stays distinct from ⊙.
  const circles = glyph('⊚')[3].p.split('ZM');
  assert.equal(circles.length, 4);
  const points = [...circles[3].matchAll(/(\d+) (\d+)/g)];
  for (const coord of [1, 2]) {
    const values = points.map(p => Number(p[coord]));
    assert.ok(Math.max(...values) - Math.min(...values) >= 100);
  }
});

test('DINish matches each set relation to the corresponding compact form', () => {
  for (const [chars, h, d] of [
    ['⊂⊃', 0.480, -0.076], ['⊄⊅', 0.562, 0.006], ['⊆⊇', 0.528, -0.028], ['⫅⫆', 0.556, 0],
  ]) {
    for (const ch of chars) assert.deepEqual([...glyph(ch)].slice(0, 3), [h, d, 0.515], ch);
  }
  for (const [positive, negated] of [['⊆', '⊈'], ['⊇', '⊉'], ['⫅', '⫋'], ['⫆', '⫌']]) {
    const [h, d, w] = glyph(positive);
    const [top, bottom, width] = glyph(negated);
    assert.equal(w, width);
    assert.ok(top >= h && bottom > d);
  }
});

test('DINish keeps directed integrals upright and retains both arrow directions', () => {
  for (const variant of ['normal', '-largeop']) {
    const display = variant === '-largeop';
    for (const ch of '∱∲∳') {
      const [h, d, w, {ic, p}] = glyph(ch, variant);
      assert.deepEqual([h, d, ic], display ? [1.475, 0.830, 0.090] : [0.885, 0.240, 0.090], ch);
      assert.equal(p.split('ZM').length, ch === '∱' ? 1 : 3, ch);
      // The two stem edges are vertical up to the hooks of Noto ss02.
      assert.match(p, display ? /V1291(?!\d)/ : /V701(?!\d)/);
      assert.match(p, display ? /V-646(?!\d)/ : /V-56(?!\d)/);
      // The arrow extends farther right than the loop. Its outer corner
      // lies near mid-height only for the counterclockwise version.
      const lines = [...p.matchAll(/L(\d+) (\d+)/g)].map(m => [+m[1], +m[2]]);
      const [x, y] = lines.sort((a, b) => b[0] - a[0])[0];
      assert.ok(Math.abs((w + ic) * 1000 - x - 40) <= 1);
      assert.equal(y < 360, ch === '∳');
    }
  }
});

test('DINish matches the large cross to the circled product while preserving the diagonal stroke', () => {
  for (const variant of ['normal', '-largeop']) {
    const [h, d, w, {p}] = glyph('⨉', variant);
    assert.deepEqual([h, d, w], [...glyph('⨂', variant)].slice(0, 3));
    const [x1, y1, x2, y2] = p.split(' ').slice(0, 4).map(parseFloat);
    const stroke = variant === 'normal' ? 50 : 70;
    assert.deepEqual([x1 - x2, y2 - y1], [stroke, stroke]);
  }
});
