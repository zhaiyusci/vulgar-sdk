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
require('@mathjax/src/cjs/input/tex/physics/PhysicsConfiguration.js');
require('@mathjax/src/cjs/input/tex/boldsymbol/BoldsymbolConfiguration.js');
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
    InputJax: new TeX({packages: ['base', 'ams', 'physics', 'boldsymbol']}),
    OutputJax: new Renderer({fontData, ...(mode === 'svg' ? {fontCache: 'none'} : {})}),
  });
  wrappers.exports.installMathFontLayout(doc.outputJax, 'mathjax-dinish');
  return doc;
}
const html = renderer('chtml', CHTML), svg = renderer('svg', SVG);
const attr = (node, name) => adaptor.getAttribute(node, name);

test('DINish raises only the script forms of primes, including explicit and bold primes', () => {
  function check(tex, ch, variant, family) {
    const code = ch.codePointAt(0);
    const [h, d, w, {p}] = svg.outputJax.font.getChar(variant, code);
    const glyph = html.outputJax.font.getChar(variant, code);
    assert.deepEqual(Array.from(glyph).slice(0, 3), [h, d, w], tex);
    const path = adaptor.tags(svg.convert(tex, {display: true}), 'path').at(-1);
    assert.equal(attr(path, 'd'), 'M' + p + 'Z', tex);
    const mark = adaptor.tags(html.convert(tex, {display: true}), 'mjx-c').at(-1);
    assert.ok(attr(mark, 'class').split(' ').includes('DINISH-' + family), tex);
    return [h, d];
  }
  for (const ch of '′″‴⁗‵‶‷') {
    const [h, d] = check('x' + ch, ch, 'normal', 'N');
    const [top, depth] = check('x^{' + ch + '}', ch, '-tex-variant', 'DNV');
    // TeX applies a 0.390 em rise and a 70.7% script scale. Match the
    // actual ink of the Unicode mark at both ends, not just its height.
    assert.ok(Math.abs(0.39 + 0.707 * top - h) < 0.004, ch);
    assert.ok(Math.abs(0.39 - 0.707 * depth + d) < 0.004, ch);
  }
  for (const tex of ["x'", 'x^\\prime', 'x^{\\prime}']) check(tex, '′', '-tex-variant', 'DNV');
  for (const tex of ['\\prime', 'x\\prime', 'x^{y′}', 'x_{\\prime}']) check(tex, '′', 'normal', 'N');
  check('\\boldsymbol{x\'}', '′', '-dinish-bold-variant', 'DNBV');
  check('x^{\\backprime}', '‵', '-tex-variant', 'DNV');
});

test('DINish retains prime spacing after editing, even in cramped formulas', () => {
  const render = tex => svg.convert(tex, {display: true});
  const viewBox = tex => attr(adaptor.tags(render(tex), 'svg')[0], 'viewBox');
  for (let n = 2; n <= 4; n++) {
    const raw = 'g' + "'".repeat(n) + '(t)';
    const edited = '{g}^{' + '\\prime '.repeat(n) + '}(t)';
    assert.equal(viewBox(edited), viewBox(raw), raw);
  }
  for (const [tex, shift] of [["\\sqrt{I'}", 390], ["\\sqrt{x_i'}", 390], ['\\sqrt{x^2}', 280]]) {
    const shifts = adaptor.tags(render(tex), 'g').map(node => attr(node, 'transform'));
    assert.ok(shifts.some(t => t?.includes(',' + shift + ') scale(0.707)')), tex);
  }
});

// Approved C proof. Each triple gives height, depth and advance in 1000 units/em.
const pairs = [
  ['∖', 'setminus', 'smallsetminus', [512, -44, 279], [389, -167, 296]],
  ['⊈', 'nsubseteq', 'nsubseteqq', [608, 32, 515], [620, 64, 515]],
  ['⊉', 'nsupseteq', 'nsupseteqq', [608, 32, 515], [620, 64, 515]],
  ['⊊', 'subsetneq', 'varsubsetneq', [528, 60, 515], [528, 77, 515]],
  ['⊋', 'supsetneq', 'varsupsetneq', [528, 60, 515], [528, 77, 515]],
  ['⫋', 'subsetneqq', 'varsubsetneqq', [556, 72, 515], [556, 87, 515]],
  ['⫌', 'supsetneqq', 'varsupsetneqq', [556, 72, 515], [556, 87, 515]],
  ['⌣', 'smile', 'smallsmile', [324, -172, 520], [340, -195, 386]],
  ['⌢', 'frown', 'smallfrown', [384, -232, 520], [362, -216, 386]],
];

for (const [ch, base, alt, normal, variant] of pairs) {
  test('DINish renders compact \\' + base + ' and \\' + alt + ' independently in SVG and CHTML', () => {
    const tex = 'a\\' + base + ' b\\' + alt + ' c';
    const paths = adaptor.tags(svg.convert(tex, {display: true}), 'path');
    const math = adaptor.tags(html.convert(tex, {display: true}), 'mjx-math')[0];
    const chars = adaptor.tags(math, 'mjx-c');
    assert.equal(paths.length, 5, tex);
    assert.equal(chars.length, 5, tex);
    assert.notEqual(attr(paths[1], 'd'), attr(paths[3], 'd'), tex);
    // Equal advances can still need different CHTML height and depth rules.
    assert.notEqual(attr(chars[1], 'class'), attr(chars[3], 'class'), tex);
    const code = ch.codePointAt(0);
    for (const [i, style, hdw] of [[1, 'normal', normal], [3, '-tex-variant', variant]]) {
      const [h, d, w, {p}] = svg.outputJax.font.getChar(style, code);
      const [height, depth, width, {c, f}] = html.outputJax.font.getChar(style, code);
      assert.deepEqual([h, d, w], hdw.map(v => v / 1000), style);
      assert.deepEqual([height, depth, width], [h, d, w], style);
      assert.equal(attr(paths[i], 'd'), 'M' + p + 'Z', style);
      assert.equal(adaptor.textContent(chars[i]), c ?? ch, style);
      assert.ok(attr(chars[i], 'class').split(' ').includes('DINISH-' + f), style);
    }

    // Set difference is binary. All other pairs are relations.
    const mu = ch === '∖' ? 1.5 : 2.5;
    const gap = (mu / 18).toFixed(3) + 'em';
    const margins = adaptor.childNodes(math).map(node => adaptor.getStyle(node, 'margin-left'));
    assert.deepEqual(margins, ['', gap, gap, gap, gap], tex);
    const x = paths.map(p => Number(attr(adaptor.parent(p), 'transform')?.match(/translate\(([^,]+)/)?.[1] ?? 0));
    for (const [i, advance] of [[1, normal[2]], [3, variant[2]]]) {
      assert.ok(Math.abs(x[i + 1] - x[i] - advance - mu * 1000 / 18) < 0.11, tex);
    }
  });
}

// The same scalar may also be used for ordinary punctuation, a binary
// operator or a relation. Only the named variant should select DNV.
const variants = [
  ['ℏ', 'hbar', 'hslash'],
  ['⋅', 'centerdot', 'cdot', 'cdotp', 'dotproduct', 'vdot'],
  ['∣', 'shortmid', 'mid'], ['∥', 'shortparallel', 'parallel'],
  ['∤', 'nshortmid', 'nmid'], ['∦', 'nshortparallel', 'nparallel'],
  ['△', 'vartriangle', 'bigtriangleup', 'triangle'], ['▽', 'triangledown', 'bigtriangledown'],
  ['∼', 'thicksim', 'sim'], ['≈', 'thickapprox', 'approx'],
  ['⪇', 'nleqslant', 'lneq'], ['⪈', 'ngeqslant', 'gneq'],
  ['≰', 'nleqq', 'nleq'], ['≱', 'ngeqq', 'ngeq'],
  ['≨', 'lvertneqq', 'lneqq'], ['≩', 'gvertneqq', 'gneqq'],
  ['∝', 'varpropto', 'propto'], ['∅', 'varnothing', 'emptyset'],
];

test('DINish renders the remaining TeX variants separately from all their normal aliases', () => {
  for (const [ch, alt, ...aliases] of variants) {
    const code = ch.codePointAt(0);
    const normal = svg.outputJax.font.getChar('normal', code);
    const variant = svg.outputJax.font.getChar('-tex-variant', code);
    assert.notEqual(variant[3].p, normal[3].p, alt);
    const [h, d, w, {f}] = html.outputJax.font.getChar('-tex-variant', code);
    assert.deepEqual([h, d, w], Array.from(variant).slice(0, 3), alt);
    assert.equal(f, 'DNV', alt);
    for (const name of [alt, ...aliases]) {
      const tex = '\\' + name;
      const paths = adaptor.tags(svg.convert(tex, {display: false}), 'path');
      const chars = adaptor.tags(html.convert(tex, {display: false}), 'mjx-c');
      assert.equal(paths.length, 1, tex);
      assert.equal(chars.length, 1, tex);
      // Physics requests a bold dot for both dot product commands.
      const base = ['dotproduct', 'vdot'].includes(name) ? svg.outputJax.font.getChar('bold', code) : normal;
      assert.equal(attr(paths[0], 'd'), 'M' + (name === alt ? variant : base)[3].p + 'Z', tex);
      assert.equal(adaptor.textContent(chars[0]), ch, tex);
      assert.equal(attr(chars[0], 'class').split(' ').includes('DINISH-DNV'), name === alt, tex);
    }
  }
});

test('DINish keeps aligned vertical negations, shorter bars and an independent round empty set', () => {
  const metrics = (ch, style = '-tex-variant') =>
    Array.from(svg.outputJax.font.getChar(style, ch.codePointAt(0))).slice(0, 3);
  for (const ch of '≨≩') assert.deepEqual(metrics(ch), metrics(ch, 'normal'), ch);
  for (const ch of '∣∥∤∦') {
    const [h, d] = metrics(ch);
    assert.ok(Math.abs(h + d - 0.460) <= 0.002, ch);
    assert.ok(Math.abs((h - d) / 2 - svg.outputJax.font.params.axis_height) < 0.001, ch);
  }
  assert.deepEqual(metrics('∅', 'normal'), [0.611, -0.079, 0.596]);
  assert.deepEqual(metrics('∅'), [0.710, 0.020, 0.469]);
});

test('DINish keeps all 27 alternate forms distinct under boldsymbol', () => {
  const commands = [...pairs.map(([ch, base, alt]) => [ch, alt, base]), ...variants];
  assert.equal(commands.length, 27);
  for (const [ch, alt, base] of commands) {
    const tex = '\\boldsymbol{\\' + base + ' a\\' + alt + '}';
    const paths = adaptor.tags(svg.convert(tex, {display: false}), 'path');
    const chars = adaptor.tags(html.convert(tex, {display: false}), 'mjx-c');
    for (const [i, weight, family] of [[0, 'bold', 'DNBO'], [2, '-dinish-bold-variant', 'DNBV']]) {
      const [h, d, w, {p}] = svg.outputJax.font.getChar(weight, ch.codePointAt(0));
      const slot = html.outputJax.font.getChar(weight, ch.codePointAt(0));
      assert.deepEqual(Array.from(slot).slice(0, 3), [h, d, w], tex);
      assert.equal(attr(paths[i], 'd'), 'M' + p + 'Z', tex);
      assert.ok(attr(chars[i], 'class').split(' ').includes('DINISH-' + family), tex);
    }
    assert.notEqual(attr(paths[0], 'd'), attr(paths[2], 'd'), tex);
  }
});

test('DINish uses native negations or centers the slash without increasing the advance', () => {
  const render = tex => adaptor.tags(svg.convert(tex, {display: true}), 'path');
  for (const [name, alt] of [['leqslant','nleqslant'], ['geqslant','ngeqslant'],
    ['leqq','nleqq'], ['geqq','ngeqq'], ['subseteqq','nsubseteqq'], ['supseteqq','nsupseteqq']]) {
    const actual = render('\\not\\' + name);
    assert.equal(actual.length, 1, name);
    assert.equal(attr(actual[0], 'd'), attr(render('\\' + alt)[0], 'd'), name);
  }
  for (const name of ['longrightarrow', 'perp', 'll', 'preceq']) {
    const tex = '\\not\\' + name;
    const [base, mark] = render(tex);
    const width = p => svg.outputJax.font.getChar('normal', parseInt(attr(p, 'data-c'), 16))[2];
    assert.equal(attr(mark, 'data-c'), '338', tex);
    const translate = el => Number(attr(el, 'transform')?.match(/translate\(([^,]+)/)?.[1] || 0);
    const x = translate(mark) + translate(adaptor.parent(mark));
    assert.ok(Math.abs(x / 1000 - (width(base) - width(mark)) / 2) < 0.0001, tex);
    const [, slash] = adaptor.tags(html.convert(tex, {display: true}), 'mjx-c');
    const left = parseFloat(adaptor.getStyle(slash, 'margin-left'));
    const right = parseFloat(adaptor.getStyle(slash, 'margin-right'));
    assert.ok(Math.abs(left + right + width(mark)) < 0.0001, tex);
    assert.ok(Math.abs(right - x / 1000) < 0.0001, tex);
  }
});
