// SPDX-License-Identifier: GPL-3.0-or-later
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const {transformSync} = require('esbuild');
const formulas = require('./test/lete-formulas.cjs');
const {mathjax} = require('@mathjax/src/cjs/mathjax.js');
const {TeX} = require('@mathjax/src/cjs/input/tex.js');
require('@mathjax/src/cjs/input/tex/ams/AmsConfiguration.js');
require('@mathjax/src/cjs/input/tex/gensymb/GensymbConfiguration.js');
const {SVG} = require('@mathjax/src/cjs/output/svg.js');
const {CHTML} = require('@mathjax/src/cjs/output/chtml.js');
const {liteAdaptor} = require('@mathjax/src/cjs/adaptors/liteAdaptor.js');
const {RegisterHTMLHandler} = require('@mathjax/src/cjs/handlers/html.js');
const {dinishComponent} = require('./scripts/dinish-font.cjs');

function loadFont(mode, name = 'Dinish') {
  const output = {
    common: {FontData: require('@mathjax/src/cjs/output/common/FontData.js')},
    [mode]: {FontData: require('@mathjax/src/cjs/output/' + mode + '/FontData.js')},
  };
  const id = name.toLowerCase();
  const source = name === 'Dinish' ? dinishComponent(mode)
    : fs.readFileSync(path.join(__dirname, 'vendor', id, 'runtime', mode + '.js'), 'utf8');
  vm.runInNewContext(source, {MathJax: {_: {output}}, structuredClone});
  const Font = output.fonts['mathjax-' + id][mode + '_ts']['MathJax' + name + 'Font'];
  return new Font();
}

const svg = loadFont('svg');
const chtml = loadFont('chtml');
const noto = loadFont('svg', 'Noto');
const lete = loadFont('svg', 'Lete');
const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const vector = mathjax.document('', {
  InputJax: new TeX({packages: ['base', 'ams', 'gensymb']}),
  OutputJax: new SVG({fontData: svg, fontCache: 'none'}),
});
const preview = mathjax.document('', {
  InputJax: new TeX({packages: ['base', 'ams', 'gensymb']}),
  OutputJax: new CHTML({fontData: chtml}),
});
const wrappers = {};
const source = fs.readFileSync(path.join(__dirname, 'src/install-math-delimiters.ts'), 'utf8');
vm.runInNewContext(transformSync(source, {loader: 'ts', format: 'cjs'}).code, {module: wrappers});
for (const doc of [vector, preview]) wrappers.exports.installMathFontLayout(doc.outputJax, 'mathjax-dinish');

const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const digits = '0123456789';
const anchor = (width, {sk = 0, ic = 0}) => width / 2 + sk + 0.75 * ic;

function slot(font, variant, code) {
  return font.getChar(variant, code)[3].smp ?? code;
}

function checkGlyph(variant, code) {
  const label = variant + ' ' + String.fromCodePoint(code);
  const resolved = slot(svg, variant, code);
  assert.equal(slot(chtml, variant, code), resolved, label);
  const [h, d, w, {ic, sk, p}] = svg.getChar(variant, resolved);
  const [height, depth, width, options] = chtml.getChar(variant, resolved);
  assert.ok([h, d, w].every(Number.isFinite) && w > 0 && p, label);
  assert.deepEqual([height, depth, width, options.ic, options.sk], [h, d, w, ic, sk], label);
  return {resolved, family: options.f, outline: 'M' + p + 'Z', character: options.c ?? String.fromCodePoint(resolved)};
}

test('DINish narrows the Latin alphabet and digits relative to Noto Sans Math', () => {
  for (const [variant, text] of [['normal', digits], ['normal', letters], ['italic', letters]]) {
    const advance = font => [...text].reduce((sum, ch) =>
      sum + font.getChar(variant, slot(font, variant, ch.codePointAt(0)))[2], 0);
    assert.ok(advance(svg) < advance(noto), variant + ' ' + text);
  }
});

test('DINish typesets Latin letters and digits with matching CHTML and SVG variants', () => {
  const forms = [];
  // Explicit mathit uses its own TeX variant, distinct from bare math variables.
  for (const [variant, command, text] of [
    ['normal', 'mathrm', letters + digits], ['italic', '', letters], ['-tex-mathit', 'mathit', letters + digits],
    ['bold', 'mathbf', letters + digits], ['bold-italic', 'mathbfit', letters + digits],
  ]) {
    const tex = command ? '\\' + command + '{' + text + '}' : text;
    const paths = adaptor.tags(vector.convert(tex, {display: false}), 'path');
    const glyphs = adaptor.tags(preview.convert(tex, {display: false}), 'mjx-c');
    assert.equal(paths.length, text.length, tex);
    assert.equal(glyphs.length, text.length, tex);
    const outlines = paths.map((node, i) => {
      const code = text.codePointAt(i);
      const {resolved, outline, character} = checkGlyph(variant, code);
      const label = variant + ' ' + text[i];
      assert.equal(parseInt(adaptor.getAttribute(node, 'data-c'), 16), resolved, label);
      assert.equal(adaptor.getAttribute(node, 'd'), outline, label);
      assert.equal(adaptor.textContent(glyphs[i]), character, label);
      assert.match(adaptor.getAttribute(glyphs[i], 'class'), /\bDINISH-DN(R|I|B|BI)\b/, label);
      const original = noto.getChar(variant, slot(noto, variant, code));
      assert.notEqual(outline, 'M' + original[3].p + 'Z', 'Unchanged Noto outline for ' + label);
      return outline;
    });
    if (variant !== '-tex-mathit') forms.push(outlines);
  }
  for (const [i, letter] of [...letters].entries()) {
    assert.equal(new Set(forms.map(form => form[i])).size, 4, 'Shared DINish styles for ' + letter);
  }
});

test('DINish distinguishes barred I from the curved l and flagged 1 in all four Latin faces', () => {
  for (const variant of ['normal', 'italic', 'bold', 'bold-italic']) {
    const [cap, lower, one] = [...'Il1'].map(ch => checkGlyph(variant, ch.codePointAt(0)));
    const [height, depth, width, options] = svg.getChar(variant, cap.resolved);
    assert.deepEqual([height, depth], [0.69, 0]);
    // Both horizontal strokes must be wide enough to read at small sizes.
    // The italic stem shifts the top bar and its accent together.
    const top = /(\d+)[V ]690H(\d+)/;
    const [, left, right] = cap.outline.match(top).map(Number);
    const [, end, start] = cap.outline.match(/(\d+)[V ]0H(\d+)/).map(Number);
    assert.ok(right - left >= 250 && right - left === end - start, variant);
    assert.ok(start > 0 && right < width * 1000, variant);
    assert.ok(Math.abs((left + right) / 2 - anchor(width, options) * 1000) <= 2, variant);
    for (const other of [lower, one]) {
      const [, x1, x2] = other.outline.match(top).map(Number);
      assert.ok(x2 - x1 < 150, variant);
    }
    assert.match(lower.outline, /Q/);
    assert.doesNotMatch(one.outline, /Q/);
  }
});

test('DINish maps sans-serif Unicode ranges to its Latin and digit outlines', () => {
  for (const [variant, first, text] of [
    ['normal', 0x1D5A0, letters], ['bold', 0x1D5D4, letters],
    ['italic', 0x1D608, letters], ['bold-italic', 0x1D63C, letters],
    ['normal', 0x1D7E2, digits], ['bold', 0x1D7EC, digits],
  ]) {
    for (const [i, ch] of [...text].entries()) {
      const code = slot(svg, variant, ch.codePointAt(0));
      const direct = checkGlyph('normal', first + i);
      assert.equal(direct.outline, 'M' + svg.getChar(variant, code)[3].p + 'Z', variant + ' ' + ch);
      assert.equal(chtml.getChar('normal', first + i)[3].f, chtml.getChar(variant, code)[3].f, ch);
    }
  }
});

test('DINish keeps Lete calligraphic and script letters distinct at 89% width in both renderers', () => {
  const outlines = new Set();
  for (const [variant, command] of [
    ['-tex-calligraphic', 'mathcal'], ['-tex-bold-calligraphic', 'mathbfcal'],
    ['script', 'mathscr'], ['bold-script', 'mathbfscr'],
  ]) {
    const tex = '\\' + command + '{' + letters + '}';
    const paths = adaptor.tags(vector.convert(tex, {display: false}), 'path');
    const glyphs = adaptor.tags(preview.convert(tex, {display: false}), 'mjx-c');
    assert.equal(paths.length, letters.length, tex);
    assert.equal(glyphs.length, letters.length, tex);
    const codes = [...letters].map((letter, i) => {
      const code = letter.codePointAt(0), label = command + ' ' + letter;
      const {resolved, outline} = checkGlyph(variant, code);
      assert.equal(resolved, slot(noto, variant, code), label);
      assert.equal(adaptor.getAttribute(paths[i], 'd'), outline, label);
      assert.equal(adaptor.textContent(glyphs[i]), String.fromCodePoint(resolved), label);
      assert.match(adaptor.getAttribute(glyphs[i], 'class'), /\bDINISH-DNS\b/, label);
      assert.ok(!outlines.has(outline), label);
      outlines.add(outline);
      const [h, d, w, original] = lete.getChar(variant, slot(lete, variant, code));
      const [height, depth, width, options] = svg.getChar(variant, resolved);
      assert.deepEqual([height, depth], [h, d], label);
      assert.ok(Math.abs(width - 0.89 * w) <= 0.00051, label);
      assert.ok(Math.abs(anchor(width, options) - 0.89 * anchor(w, original)) < 0.000001, label);
      return resolved;
    });
    if (variant.endsWith('script')) {
      const direct = vector.convert(String.fromCodePoint(...codes), {display: false});
      const data = node => adaptor.getAttribute(node, 'd');
      assert.deepEqual(adaptor.tags(direct, 'path').map(data), paths.map(data), command);
    }
  }
});

test('DINish preserves the joined Lete strokes, counters and calligraphic accent anchors', () => {
  for (const variant of ['-tex-calligraphic', '-tex-bold-calligraphic']) {
    for (const [letter, contours] of [['m', 1], ['e', 2], ['q', 2]]) {
      const {outline} = checkGlyph(variant, letter.codePointAt(0));
      assert.equal(outline.match(/M/g).length, contours, variant + ' ' + letter);
    }
  }
  for (const font of [svg, chtml]) {
    const variant = '-tex-calligraphic';
    const [, , w, options] = font.getChar(variant, slot(font, variant, 70));
    assert.ok(Math.abs(anchor(w, options) - 0.530 * 0.89) < 0.000001, 'calligraphic F');
  }
});

test('DINish keeps Lete Greek outlines at full scale and reserves their overhangs', () => {
  // Extra bearings in 1000 units/em, measured from the rounded outlines.
  const left = {χ:1, 𝚨:6, 𝚲:6, 𝛘:1, 𝝖:6, 𝝠:6, 𝞆:1};
  const right = {Κ:2, ζ:18, ι:1, λ:1, ξ:2, χ:10, 𝚨:6, 𝚲:6, 𝛌:1, 𝛍:1, 𝛏:5,
    𝛘:8, 𝝖:6, 𝝠:6, 𝝺:1, 𝝻:1, 𝝽:5, 𝞆:8};
  const greek = 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩαβγδεζηθικλμνξοπρςστυφχψωϴϵϕϰϱϖϑϜϝ϶∂∇';
  const codes = [...greek].map(ch => ch.codePointAt(0));
  for (let code = 0x1D6A8; code <= 0x1D7CB; code++) codes.push(code);
  for (const code of codes) {
    const label = String.fromCodePoint(code);
    const {family, outline} = checkGlyph('normal', code);
    assert.equal(family, 'DNS', label);
    const [h, d, w, original] = lete.getChar('normal', code);
    const [height, depth, width, options] = svg.getChar('normal', code);
    const shift = left[label] || 0;
    assert.deepEqual([height, depth], [h, d], label);
    assert.equal(Math.round(1000 * (width - w)), shift + (right[label] || 0), label);
    assert.notEqual(outline, 'M' + noto.getChar('normal', code)[3].p + 'Z', label);
    assert.ok(Math.abs(anchor(width, options) - anchor(w, original) - shift / 1000) < 0.000001, label);
  }
  for (const variant of ['italic', 'bold', 'bold-italic']) {
    for (const letter of greek) {
      const code = letter.codePointAt(0);
      const {resolved, family} = checkGlyph(variant, code);
      assert.equal(resolved, slot(noto, variant, code), variant + ' ' + letter);
      assert.equal(family, 'DNS', variant + ' ' + letter);
    }
  }
});

test('DINish renders unit symbols and circled S as glyphs for both TeX and literal input', () => {
  for (const [macro, ch, family] of [
    ['micro', 'µ', 'DNR'], ['perthousand', '‰', 'DNR'], ['celsius', '℃', 'DNR'], ['circledS', 'Ⓢ', 'DNS'],
  ]) {
    const code = ch.codePointAt(0);
    const glyph = checkGlyph('normal', code);
    assert.equal(glyph.family, family, ch);
    assert.equal(glyph.character, ch);
    if (ch === 'Ⓢ') {
      assert.deepEqual([...svg.getChar('normal', code).slice(0, 3)], [...lete.getChar('normal', code).slice(0, 3)]);
      assert.equal(contourBoxes(ch).length, 3);
    }
    for (const display of [false, true]) {
      for (const tex of [ch, '\\' + macro]) {
        const svgResult = vector.convert(tex, {display}), htmlResult = preview.convert(tex, {display});
        assert.equal(adaptor.tags(svgResult, 'text').length, 0, tex);
        assert.equal(adaptor.tags(htmlResult, 'mjx-utext').length, 0, tex);
        assert.deepEqual(adaptor.tags(svgResult, 'path').map(p => adaptor.getAttribute(p, 'd')), [glyph.outline], tex);
        assert.deepEqual(adaptor.tags(htmlResult, 'mjx-c').map(c => adaptor.textContent(c)), [ch], tex);
      }
    }
  }
});

test('DINish uses its own eight basic operators and aligns the stretched rules with their ink', () => {
  for (const ch of '+−×÷=±<>') {
    const code = ch.codePointAt(0);
    const {family, outline} = checkGlyph('normal', code);
    assert.equal(family, 'DNR', ch);
    assert.equal(svg.getChar('normal', code)[2], 0.497, ch);
    assert.notEqual(outline, 'M' + noto.getChar('normal', code)[3].p + 'Z', ch);
  }
  for (const ch of '−=-') {
    const code = ch.codePointAt(0), shaft = ch === '-' ? 0x2212 : code;
    const [h, d, w] = svg.getChar('normal', shaft);
    const delimiter = svg.getDelimiter(code);
    assert.deepEqual([...delimiter.stretch], [0, shaft, 0], ch);
    assert.deepEqual([...delimiter.HDW], [h, d, w], ch);
    // The two side bearings are 51 units each for equals, 54 for minus.
    assert.equal(delimiter.ext, ch === '=' ? 0.102 : 0.108, ch);
    assert.deepEqual(structuredClone(chtml.getDelimiter(code)), structuredClone(delimiter), ch);
  }
  assert.equal(svg.getDelimiter(0x2D).c, 0x2212);
});

test('DINish TeX operators and set relations use the compact outlines in both renderers', () => {
  for (const [tex, symbols, width] of [
    ['\\mp\\ne\\le\\ge', '∓≠≤≥', 0.497],
    ['\\oplus\\ominus\\otimes\\oslash\\odot', '⊕⊖⊗⊘⊙', 0.594],
    ['\\emptyset', '∅', 0.596],
    ['\\boxplus\\boxminus\\boxtimes\\boxdot', '⊞⊟⊠⊡', 0.564],
    ['\\cap\\cup\\wedge\\vee', '∩∪∧∨', 0.600],
    ['\\in\\notin\\ni\\not\\ni', '∈∉∋∌', 0.600],
    ['\\subset\\supset\\subseteq\\supseteq', '⊂⊃⊆⊇', 0.515],
  ]) {
    const paths = adaptor.tags(vector.convert(tex, {display: true}), 'path');
    const glyphs = adaptor.tags(preview.convert(tex, {display: true}), 'mjx-c');
    assert.equal(paths.length, symbols.length, tex);
    assert.equal(glyphs.map(node => adaptor.textContent(node)).join(''), symbols, tex);
    for (const [i, ch] of [...symbols].entries()) {
      const code = ch.codePointAt(0);
      const {outline} = checkGlyph('normal', code);
      assert.equal(svg.getChar('normal', code)[2], width, ch);
      assert.notEqual(outline, 'M' + noto.getChar('normal', code)[3].p + 'Z', ch);
      assert.equal(adaptor.getAttribute(paths[i], 'd'), outline, ch);
      assert.match(adaptor.getAttribute(glyphs[i], 'class'), /\bDINISH-DNO\b/, ch);
    }
  }
});

// The generated paths use absolute coordinates. For rings and frames the
// extrema lie on the contours, so the control boxes give their ink bounds.
function contourBoxes(ch, variant = 'normal') {
  const {outline} = checkGlyph(variant, ch.codePointAt(0));
  return outline.split('M').slice(1).map(contour => {
    const xs = [], ys = [];
    for (const [, op, args] of ('M' + contour).matchAll(/([MLHVQC])([-\d. ]+)/g)) {
      const values = args.trim().split(/ +/).map(Number);
      for (let i = 0; i < values.length;) {
        if (op !== 'V') xs.push(values[i++]);
        if (op !== 'H') ys.push(values[i++]);
      }
    }
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }).sort((a, b) => (b[2] - b[0]) - (a[2] - a[0]));
}

test('DINish keeps the rings round and the boxes square on the math axis', () => {
  const axis = svg.params.axis_height * 1000;
  for (const [symbols, size] of [['⊕⊖⊗⊘⊙', 530], ['⊞⊟⊠⊡', 500]]) {
    for (const ch of symbols) {
      const [h, d] = svg.getChar('normal', ch.codePointAt(0));
      const [outer, inner] = contourBoxes(ch);
      assert.deepEqual(outer, [32, axis - size / 2, 32 + size, axis + size / 2], ch);
      assert.deepEqual([h, d], [outer[3] / 1000, -outer[1] / 1000], ch);
      // A uniform scale would also shrink the stroke. Inspect both counters.
      if (ch === '⊙' || ch === '⊡') {
        const stroke = ch === '⊙' ? 72 : 71;
        assert.deepEqual(inner, outer.map((v, i) => v + (i < 2 ? stroke : -stroke)), ch);
      }
    }
  }
  // The empty set sits at capital mid-height. The slash may extend 1 unit.
  const [left, bottom, right, top] = contourBoxes('∅')[0];
  assert.deepEqual([left + right, bottom + top], [596, 690]);
  for (const span of [right - left, top - bottom]) assert.ok(span >= 530 && span <= 532);
});

const compactLarge = '∑∏∐⋀⋁⋂⋃⨀⨁⨂⨉⨄⨆⨅⨃∫∬∭⨌∮∯∰∱∲∳';

test('DINish maps both sizes of large operators to the same CHTML and SVG glyphs as the delimiter table', () => {
  for (const ch of compactLarge) {
    const code = ch.codePointAt(0);
    const delimiter = svg.getDelimiter(code);
    assert.deepEqual(structuredClone(chtml.getDelimiter(code)), structuredClone(delimiter), ch);
    assert.deepEqual([...delimiter.schar], [...noto.getDelimiter(code).schar], ch);
    for (const [i, variant] of ['normal', '-largeop'].entries()) {
      const slot = delimiter.schar[i];
      const glyph = checkGlyph(variant, code);
      const [h, d, w, {ic = 0}] = svg.getChar(variant, code);
      assert.equal(glyph.family, i ? 'DNLD' : 'DNL', ch);
      assert.equal(glyph.character, String.fromCodePoint(slot), ch);
      if (i) {
        // MathJax can also request the display size via its private code point.
        assert.deepEqual(checkGlyph('normal', slot), {...glyph, resolved: slot}, ch);
        const [height, depth, advance, options] = svg.getChar('normal', slot);
        assert.deepEqual([height, depth, advance, options.ic ?? 0], [h, d, w, ic], ch);
      }
      const [height, depth, width, original] = noto.getChar(variant, code);
      assert.ok(Math.abs(delimiter.sizes[i] - h - d) < 1e-6, ch);
      assert.ok(w + ic < width + (original.ic ?? 0), ch);
      if ('⨀⨁⨂⨉'.includes(ch)) {
        const [left, bottom, right, top] = contourBoxes(ch, variant)[0];
        const size = i ? 1020 : 730;
        assert.deepEqual([right - left, top - bottom], [size, size], ch);
        assert.equal((top + bottom) / 2000, svg.params.axis_height, ch);
      } else if ('∫∬∭⨌∮∯∰∱∲∳'.includes(ch)) {
        assert.deepEqual([h, d], i ? [1.475, 0.830] : [0.885, 0.240], ch);
        assert.equal(ic, 0.090, ch);
      } else {
        assert.deepEqual([h, d], [height, depth], ch);
        if ('∑∏∐⋀⋁⋂⋃'.includes(ch)) {
          const ratio = '⋂⋃'.includes(ch) ? 0.80 : 0.76;
          assert.ok(Math.abs(w - width * ratio) <= 0.00051, ch);
        }
      }
    }
  }
});

test('DINish uses straight Noto ss02 stems, the circular contour and unclipped multiple loops', () => {
  for (const variant of ['normal', '-largeop']) {
    const display = variant === '-largeop';
    for (const [i, ch] of [...'∫∬∭⨌'].entries()) {
      const [, , w, {ic, p}] = svg.getChar(variant, ch.codePointAt(0));
      assert.equal(Math.round((w + ic) * 1000), 472 + i * 259, ch);
      // Both edges of each long vertical stroke are straight in ss02.
      const edges = display ? /V(?:1297|-652)(?!\d)/g : /V(?:707|-62)(?!\d)/g;
      assert.equal(p.match(edges)?.length, 2 * (i + 1), ch);
    }
    for (const [ch, advance] of [['∮', display ? 650 : 472], ['∯', 731], ['∰', 1008]]) {
      const [, , w, {ic}] = svg.getChar(variant, ch.codePointAt(0));
      assert.equal(Math.round((w + ic) * 1000), advance, ch);
      const [[left, , right], ...counters] = contourBoxes(ch, variant);
      assert.ok(left >= 0 && right <= advance, ch);
      assert.equal(counters.length, '∮∯∰'.indexOf(ch) + 2, ch);
      if (ch === '∮') {
        assert.equal(right - left, display ? 570 : 382);
        assert.equal(Math.min(...counters.map(box => box[0])) - left, display ? 98 : 66);
      }
    }
  }
});

test('DINish renders compact operators with limits in inline and display formulas', () => {
  for (const [ch, tex] of [
    ['∑', '\\sum_{i=1}^n a_i'], ['∏', '\\prod_{k=1}^n b_k'], ['⋂', '\\bigcap_i A_i'],
    ['⨂', '\\bigotimes_i V_i'], ['∫', '\\int_0^1 f(x)\\,dx'], ['∭', '\\iiint_V g\\,dV'], ['∮', '\\oint_C f\\,dz'],
  ]) {
    for (const display of [false, true]) {
      const {outline, character} = checkGlyph(display ? '-largeop' : 'normal', ch.codePointAt(0));
      const paths = adaptor.tags(vector.convert(tex, {display}), 'path');
      const chars = adaptor.tags(preview.convert(tex, {display}), 'mjx-c');
      assert.equal(adaptor.getAttribute(paths[0], 'd'), outline, tex);
      const op = chars.find(n => adaptor.textContent(n) === character);
      assert.ok(op && adaptor.getAttribute(op, 'class').split(' ').includes(display ? 'DINISH-DNLD' : 'DINISH-DNL'), tex);
    }
  }
});

test('DINish keeps other Noto symbols, axis and delimiter assemblies with its own x-height', () => {
  for (const font of [svg, chtml]) {
    assert.equal(font.params.x_height, font.getChar('normal', 0x78)[0]);
    for (const key of ['axis_height', 'rule_thickness', 'surd_height']) {
      assert.equal(font.params[key], noto.params[key], key);
    }
  }
  const compare = (variant, code) => {
    const {outline} = checkGlyph(variant, code);
    const [h, d, w, {p}] = noto.getChar(variant, code);
    assert.equal(outline, 'M' + p + 'Z', String.fromCodePoint(code));
    assert.deepEqual([...svg.getChar(variant, code)].slice(0, 3), [h, d, w]);
  };
  for (const ch of '→∞√≈∘⋅∗⋆∣∥') compare('normal', ch.codePointAt(0));
  for (const code of Object.keys(noto.constructor.defaultChars['-largeop'])) {
    if (!compactLarge.includes(String.fromCodePoint(+code))) compare('-largeop', +code);
  }
  for (const [code, delimiter] of Object.entries(noto.constructor.defaultDelimiters)) {
    if ('−=-|‖∣∥'.includes(String.fromCodePoint(+code))) continue;
    if (compactLarge.includes(String.fromCodePoint(+code))) {
      for (const part of delimiter.stretch || []) if (part) compare('normal', part);
      continue;
    }
    for (const font of [svg, chtml]) {
      const actual = structuredClone(font.getDelimiter(+code));
      if (+code === 0x29F8 || +code === 0x29F9) {
        const slash = font.getDelimiter(+code === 0x29F8 ? 0x2F : 0x5C);
        assert.equal(actual.sizes.at(-1), slash.sizes.at(-1));
        assert.equal(actual.schar.at(-1), slash.schar.at(-1));
        assert.ok(actual.sizes.every((size, i) => !i || size > actual.sizes[i - 1]));
        actual.sizes.length = actual.schar.length = delimiter.sizes.length;
      }
      assert.deepEqual(actual, structuredClone(delimiter), code);
    }
    for (const part of [...delimiter.schar || [], ...delimiter.stretch || []]) {
      if (part) compare('normal', part);
    }
  }
});

const bars = [[0x7C, 0x2223, 0.253, 0.272], [0x2016, 0x2225, 0.473, 0.492]];

test('DINish keeps 90-unit side bearings on each bar size and its extension', () => {
  for (const [code, alias, width, assemblyWidth] of bars) {
    const {schar, sizes, stretch} = svg.getDelimiter(code);
    assert.equal(schar.length, 13);
    assert.deepEqual([...svg.getChar('normal', code)].slice(0, 3), [0.749, 0.193, width]);
    for (const face of [svg, chtml]) {
      for (const key of [code, alias]) {
        assert.deepEqual([...face.getDelimiter(key).HDW], [0.749, 0.193, assemblyWidth]);
      }
    }
    for (const slot of new Set([...schar, ...stretch.filter(Boolean)])) {
      const [h, d, w, {p}] = svg.getChar('normal', slot);
      const [height, depth, advance, {f}] = chtml.getChar('normal', slot);
      assert.deepEqual([height, depth, advance, f], [h, d, w, 'DNO']);
      const index = schar.indexOf(slot);
      if (index >= 0) assert.ok(Math.abs(h + d - sizes[index]) < 1e-6);
      else assert.deepEqual([h, d, w], [1.069, 0, assemblyWidth]);
      const stems = p.split('ZM');
      assert.equal(stems.length, code === 0x7C ? 1 : 2);
      assert.ok(stems[0].startsWith('90 '));
      assert.ok(stems.at(-1).includes('H' + (Math.round(1000 * w) - 90) + 'V'));
    }
  }
});

test('DINish aligns both ends of absolute values and norms before a relation', () => {
  for (const tex of ['|x|=y', '\\|v\\|=1']) {
    const output = vector.convert(tex, {display: true});
    const groups = adaptor.tags(output, 'g').filter(g => adaptor.getAttribute(g, 'data-mml-node') === 'mo');
    const operators = adaptor.tags(preview.convert(tex, {display: true}), 'mjx-mo');
    for (const i of [0, 1]) {
      assert.match(adaptor.getAttribute(groups[i], 'transform') || '', /^(?:translate\([\d.]+,0\))?$/, tex);
      assert.equal(adaptor.getStyle(operators[i], 'vertical-align'), '', tex);
    }
  }
});

test('DINish assembles tall fences without replacing the divisibility and parallel signs', () => {
  for (const [i, bar] of ['|', '\\|'].entries()) {
    const tex = '\\left' + bar + '\\rule{0.2em}{6em}\\right' + bar;
    const output = vector.convert(tex, {display: true});
    const shafts = adaptor.tags(output, 'svg').slice(1);
    assert.equal(shafts.length, 2);
    for (const shaft of shafts) assert.equal(Number(adaptor.getAttribute(shaft, 'width')), 1000 * bars[i][3]);
    const parts = adaptor.tags(preview.convert(tex, {display: true}), 'mjx-ext');
    assert.equal(parts.length, 2);
    for (const part of parts) assert.equal(adaptor.getAttribute(part, 'class'), 'DINISH-DNO');
  }
  const tex = 'a\\mid b\\parallel c';
  const operators = adaptor.tags(preview.convert(tex, {display: true}), 'mjx-mo');
  assert.deepEqual(operators.map(n => adaptor.textContent(n)), ['∣', '∥']);
  for (const face of [svg, chtml]) {
    assert.equal(face.getChar('normal', 0x2223)[2], 0.173);
    assert.equal(face.getChar('normal', 0x2225)[2], 0.360);
  }
});

test('DINish spaces binary operators by 1.5 mu and relations by 2.5 mu on each side', () => {
  for (const tex of ['A\\otimes B=C', 'A\\cap B=\\emptyset', 'A+B\\ne C']) {
    const math = adaptor.tags(preview.convert(tex, {display: true}), 'mjx-math')[0];
    const margins = adaptor.childNodes(math).map(node => adaptor.getStyle(node, 'margin-left'));
    assert.deepEqual(margins, ['', '0.083em', '0.083em', '0.139em', '0.139em'], tex);
    // SVG positions include both the previous glyph's advance and the gap.
    const paths = adaptor.tags(vector.convert(tex, {display: true}), 'path');
    const x = paths.map(p => Number(adaptor.getAttribute(adaptor.parent(p), 'transform')?.match(/translate\(([^,]+)/)?.[1] ?? 0));
    assert.equal(x.length, 5);
    for (const [i, mu] of [1.5, 1.5, 2.5, 2.5].entries()) {
      const code = parseInt(adaptor.getAttribute(paths[i], 'data-c'), 16);
      const gap = (x[i + 1] - x[i]) / 1000 - svg.getChar('normal', code)[2];
      assert.ok(Math.abs(gap - mu / 18) < 0.00011, tex);
    }
  }
  const inline = preview.convert('A+B=C^2', {display: false});
  const breaks = adaptor.tags(inline, 'mjx-break').map(node => adaptor.getStyle(node, 'letter-spacing'));
  assert.deepEqual(breaks, ['-0.917em', '-0.861em']);
  assert.equal(adaptor.getStyle(adaptor.tags(inline, 'mjx-msup')[0], 'margin-left'), '0.139em');
});

test('DINish leaves explicit spaces, unary signs, scripts and other outputs alone', () => {
  const explicit = preview.convert('A\\,B\\:C\\;D', {display: true});
  const spaces = adaptor.tags(explicit, 'mjx-mspace').map(n => adaptor.getStyle(n, 'width'));
  assert.deepEqual(spaces, ['0.167em', '0.222em', '0.278em']);
  for (const tex of ['-B', 'x^{A+B=C}']) {
    const math = preview.convert(tex, {display: true});
    for (const tag of ['mjx-mi', 'mjx-mo']) {
      for (const n of adaptor.tags(math, tag)) assert.equal(adaptor.getStyle(n, 'margin-left'), '', tex);
    }
  }
  const reference = mathjax.document('', {InputJax: new TeX(), OutputJax: new CHTML({fontData: loadFont('chtml', 'Noto')})});
  wrappers.exports.installMathFontLayout(reference.outputJax, 'mathjax-noto');
  const normal = reference.convert('A+B=C', {display: true});
  assert.deepEqual(adaptor.tags(normal, 'mjx-mo').map(n => adaptor.getAttribute(n, 'space')), ['3', '4']);
});

test('DINish renders the formula corpus inline and in display mode without fallback', () => {
  for (const [title, , tex] of formulas) {
    for (const display of [false, true]) {
      const node = preview.convert(tex, {display});
      assert.equal(adaptor.tags(node, 'mjx-utext').length, 0, title);
      assert.equal(adaptor.tags(node, 'mjx-merror').length, 0, title);
      const output = vector.convert(tex, {display});
      assert.equal(adaptor.tags(output, 'text').length, 0, title);
      assert.ok(adaptor.tags(output, 'path').length, title);
    }
  }
});
