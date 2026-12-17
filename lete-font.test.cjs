// SPDX-License-Identifier: GPL-3.0-or-later
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {transformSync} = require('esbuild');
const {mathjax} = require('@mathjax/src/cjs/mathjax.js');
const {TeX} = require('@mathjax/src/cjs/input/tex.js');
require('@mathjax/src/cjs/input/tex/ams/AmsConfiguration.js');
const {SVG} = require('@mathjax/src/cjs/output/svg.js');
const {CHTML} = require('@mathjax/src/cjs/output/chtml.js');
const {liteAdaptor} = require('@mathjax/src/cjs/adaptors/liteAdaptor.js');
const {RegisterHTMLHandler} = require('@mathjax/src/cjs/handlers/html.js');
const calligraphic = require('./vendor/lete/calligraphic.json');
const formulas = require('./test/lete-formulas.cjs');

// Load the shipped adapters with the same MathJax font classes as the builder.
function loadFont(mode) {
  const output = {
    common: {FontData: require('@mathjax/src/cjs/output/common/FontData.js')},
    [mode]: {FontData: require('@mathjax/src/cjs/output/' + mode + '/FontData.js')},
  };
  const filename = path.join(__dirname, 'vendor/lete/runtime', mode + '.js');
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {MathJax: {_: {output}}, structuredClone}, {filename});
  const {MathJaxLeteFont} = output.fonts['mathjax-lete'][mode + '_ts'];
  return new MathJaxLeteFont();
}

const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const svg = loadFont('svg');
const chtml = loadFont('chtml');
const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const document = mathjax.document('', {
  InputJax: new TeX({packages: ['base', 'ams']}),
  OutputJax: new SVG({fontData: svg, fontCache: 'none'}),
});
const preview = mathjax.document('', {
  InputJax: new TeX({packages: ['base', 'ams']}),
  OutputJax: new CHTML({fontData: chtml}),
});
const wrappers = {};
const source = fs.readFileSync(path.join(__dirname, 'src/install-math-delimiters.ts'), 'utf8');
vm.runInNewContext(transformSync(source, {loader: 'ts', format: 'cjs'}).code, {module: wrappers});
for (const doc of [document, preview]) wrappers.exports.installLeteLayout(doc.outputJax);

test('Lete calligraphic strokes are joined without closing the counters', () => {
  for (const variant of ['-tex-calligraphic', '-tex-bold-calligraphic']) {
    for (const [letter, contours] of [['m', 1], ['e', 2], ['q', 2]]) {
      const [, , , {p}] = svg.getChar(variant, letter.codePointAt(0));
      assert.equal(p.split('M').length, contours, variant + ' ' + letter);
    }
  }
});

test('Lete radicals keep the stem level with the bar and the hook below mid-height', () => {
  const tex = '\\sqrt{\\frac{1}{n}\\sum\\limits_{n=1}^{N}\\mathcal{m}\\mathscr{m}\\mathscr{H}kkk}';
  for (const display of [false, true]) {
    const html = preview.convert(tex, {display});
    const surd = adaptor.tags(html, 'mjx-surd')[0];
    const vector = document.convert(tex, {display});
    const path = adaptor.tags(vector, 'path')[0];
    const code = parseInt(adaptor.getAttribute(path, 'data-c'), 16);
    assert.equal(adaptor.textContent(surd), String.fromCodePoint(code));
    const variant = [...new Set(svg.getDelimiter(0x221A).variants)]
      .map(i => svg.getSizeVariant(0x221A, i))
      .find(v => 'M' + svg.getChar(v, code)?.[3]?.p + 'Z' === adaptor.getAttribute(path, 'd'));
    assert.ok(variant, 'Identify the actual size of the radical');
    const [h, d, w, {p}] = svg.getChar(variant, code);
    assert.deepEqual([...chtml.getChar(variant, code)].slice(0, 3), [h, d, w]);
    // The last point of each angled outline is the upper corner of the hook.
    const hook = Number(p.split(' ').at(-1)) + 1000 * d;
    assert.ok(hook > 0 && hook < 500 * (h + d));
    const bar = adaptor.tags(vector, 'rect').at(-1);
    const barTop = Number(adaptor.getAttribute(bar, 'y')) + Number(adaptor.getAttribute(bar, 'height'));
    const offset = adaptor.getAttribute(adaptor.parent(path), 'transform').match(/,([-\d.]+)\)/);
    assert.ok(Math.abs(Number(offset[1]) + 1000 * h - barTop) < 1);
  }
});

test('Lete roots leave a single clearance above a sum with limits', () => {
  for (const index of ['', '[3]']) {
    const tex = '\\sqrt' + index + '{\\sum_{i=1}^4 x_i^2}';
    const node = preview.convert(tex, {display: true});
    const box = adaptor.tags(node, 'mjx-box')[0];
    assert.equal(adaptor.getStyle(box, 'padding-top'), '0.142em');
    const vector = document.convert(tex, {display: true});
    const bar = adaptor.tags(vector, 'rect').at(-1);
    const four = adaptor.tags(vector, 'path').find(p => adaptor.getAttribute(p, 'data-c') === '34');
    const transform = adaptor.getAttribute(adaptor.parent(four), 'transform');
    const [, y, scale] = transform.match(/translate\([\d.]+,([\d.]+)\) scale\(([\d.]+)\)/);
    const gap = Number(adaptor.getAttribute(bar, 'y')) - Number(y) - 1000 * scale * svg.getChar('normal', 52)[0];
    assert.ok(Math.abs(gap - 242) < 1, '0.142 em plus 0.1 em outer limit padding');
  }
});

test('Lete tall roots fit both ends and leave space for a root index', () => {
  for (const font of [svg, chtml]) {
    const {stretch, sizes, schar} = font.getDelimiter(0x221A);
    assert.equal(stretch.length, 3);
    const [top, , bottom] = stretch.map(code => font.getChar('normal', code));
    assert.ok(top[0] + bottom[0] <= sizes.at(-1));
    for (const [i, code] of schar.entries()) {
      const [h, d] = font.getChar(font.getSizeVariant(0x221A, i), code);
      assert.equal(Math.round((h + d) * 1000), sizes[i] * 1000);
    }
  }
  const tex = '\\sqrt[3]{\\rule{1em}{6em}}';
  const vector = document.convert(tex);
  const foot = adaptor.tags(preview.convert(tex), 'mjx-end')[0];
  const code = adaptor.textContent(foot).codePointAt(0);
  const path = adaptor.tags(vector, 'path').find(p => parseInt(adaptor.getAttribute(p, 'data-c'), 16) === code);
  assert.ok(path);
  assert.ok(Number(adaptor.getAttribute(path, 'd').match(/L\d+ (\d+)Z$/)[1]) < 1900);
});

test('Lete integral limits follow the slant without widening the integral', () => {
  const tex = '\\int_0^\\infty';
  for (const [display, variant, advance, correction] of [
    [false, '-smallop', 590, 200], [true, '-largeop', 978, 400],
  ]) {
    for (const font of [svg, chtml]) {
      const [, , w, {ic}] = font.getChar(variant, 0x222B);
      assert.equal(Math.round((w + ic) * 1000), advance);
      assert.equal(ic * 1000, correction);
    }
    const script = adaptor.tags(preview.convert(tex, {display}), 'mjx-script')[0];
    assert.equal(adaptor.getStyle(script, 'margin-left'), -correction / 1000 + 'em');
    const [, upper, lower] = adaptor.tags(document.convert(tex, {display}), 'path');
    const x = p => Number(adaptor.getAttribute(adaptor.parent(p), 'transform').match(/translate\((\d+),/)[1]);
    assert.ok(x(lower) < advance && x(upper) > advance);
    assert.ok(x(upper) - x(lower) >= correction);
  }
});

test('Lete single and double bars stay centered on three- and four-row matrices', () => {
  for (const [delim, symbol] of [['|', 0x7C], ['\\Vert', 0x2016]]) {
    for (const [rows, height] of [[3, 3615], [4, 4927]]) {
      const matrix = '\\begin{matrix}' + Array(rows).fill('x').join('\\\\') + '\\end{matrix}';
      const tex = '\\left' + delim + matrix + '\\right' + delim;
      for (const pt of [9, 12, 16, 20, 24, 32, 42, 60, 72]) {
        const em = pt * 4 / 3;
        const metrics = {em, ex: em * 0.506, display: true};
        const node = preview.convert(tex, metrics);
        const chars = Array.from(adaptor.textContent(node), c => c.codePointAt(0));
        const paths = adaptor.tags(document.convert(tex, metrics), 'path');
        const codes = paths.map(p => parseInt(adaptor.getAttribute(p, 'data-c'), 16));
        const code = chars[0];
        assert.deepEqual([chars.at(-1), codes[0], codes.at(-1)], [code, code, code]);
        for (const font of [svg, chtml]) {
          assert.ok(font.getDelimiter(symbol).schar.includes(code));
          const [h, d] = font.getChar('normal', code);
          assert.equal(Math.round((h + d) * 1000), height);
          assert.ok(Math.abs((h - d) / 2 - font.params.axis_height) < 0.001);
        }
      }
    }
  }
});

test('Lete tall bars use short identical shafts without a phantom center part', () => {
  for (const [delim, symbol] of [['\\vert', 0x7C], ['\\Vert', 0x2016]]) {
    const tex = '\\left' + delim + '\\rule{1em}{8em}\\right' + delim;
    const bars = adaptor.tags(preview.convert(tex), 'mjx-stretchy-v');
    assert.equal(bars.length, 2);
    const [, shaft] = svg.getDelimiter(symbol).stretch;
    for (const font of [svg, chtml]) {
      const {stretch, HDW} = font.getDelimiter(symbol);
      assert.deepEqual([...stretch], [shaft, shaft, shaft]);
      const [h, d, w] = font.getChar('normal', shaft);
      assert.ok(h + d < 1);
      assert.equal(w, HDW[2]);
    }
    for (const bar of bars) {
      const pieces = Array.from(adaptor.textContent(bar).replace(/\s/g, ''));
      assert.ok(pieces.length > 2 && pieces.every(c => c.codePointAt(0) === shaft));
    }
    const parts = adaptor.tags(document.convert(tex), 'path');
    assert.equal(parts.length, 6);
    assert.ok(parts.every(p => parseInt(adaptor.getAttribute(p, 'data-c'), 16) === shaft));
  }
});

test('Lete floor and ceiling signs center on the whole nested fraction', () => {
  const bounds = (tex, display) => {
    const root = adaptor.tags(document.convert(tex, {display}), 'svg')[0];
    const [, top, , height] = adaptor.getAttribute(root, 'viewBox').split(' ').map(Number);
    return {top, bottom: top + height};
  };
  for (const frac of ['\\frac{a}{\\frac{b}{c}}', '\\frac{\\frac{b}{c}}{a}']) {
    for (const display of [true, false]) {
      const base = bounds(frac, display);
      for (const sign of ['floor', 'ceil']) {
        const tex = '\\left\\l' + sign + frac + '\\right\\r' + sign;
        const pair = bounds(tex, display);
        const top = base.top - pair.top, bottom = pair.bottom - base.bottom;
        assert.ok(top > 0 && bottom > 0 && Math.abs(top - bottom) < 1, tex);
        const offsets = adaptor.tags(preview.convert(tex, {display}), 'mjx-mo')
          .map(mo => parseFloat(adaptor.getStyle(mo, 'vertical-align')));
        const offset = -(base.top + base.bottom) / 2000 - chtml.params.axis_height;
        assert.equal(offsets.length, 2);
        assert.ok(offsets.every(value => Math.abs(value - offset) < 0.002), tex);
      }
    }
  }
});

test('Lete arrows, rules and braces only reserve space for real parts', () => {
  for (const font of [svg, chtml]) {
    assert.equal(font.getDelimiter(0x2191).stretch[2], 0);
    assert.equal(font.getDelimiter(0x2193).stretch[0], 0);
    assert.equal(font.getDelimiter(0x2192).stretch.length, 3);
    assert.ok(font.getDelimiter(0x23DE).stretch[3]);
    assert.ok(font.getDelimiter(0x2C6).sizes.at(-1) >= 6);
  }
  for (const tex of ['\\overline{a+b+c}', '\\overrightarrow{ABC}']) {
    assert.equal(adaptor.tags(preview.convert(tex), 'mjx-stretchy-h').length, 1);
    const parts = adaptor.tags(document.convert(tex), 'path');
    assert.equal(parts.filter(p => adaptor.getAttribute(p, 'data-c') === '23AF').length, 1);
  }
  const brace = adaptor.tags(document.convert('\\underbrace{x}'), 'path').at(-1);
  const code = parseInt(adaptor.getAttribute(brace, 'data-c'), 16);
  assert.ok(svg.getChar('normal', code)[2] > 0);
});

test('Lete keeps the calligraphic F accent centered and uses italic dotless letters', () => {
  for (const font of [svg, chtml]) {
    const [, , w, {ic, sk}] = font.getChar('-tex-calligraphic', 70);
    assert.equal(Math.round((w / 2 + sk + 0.75 * ic) * 1000), 530);
  }
  for (const [letter, code] of [[0x131, 0x1D6A4], [0x237, 0x1D6A5]]) {
    assert.equal(svg.getChar('italic', letter)[3].p, svg.getChar('normal', code)[3].p);
  }
});

test('Lete formula corpus renders inline and in display mode without fallback', () => {
  for (const [title, , tex] of [...formulas, ['AMS diagonals', '', '\\diagup\\diagdown']]) {
    for (const display of [false, true]) {
      const node = preview.convert(tex, {display});
      assert.equal(adaptor.tags(node, 'mjx-utext').length, 0, title);
      assert.equal(adaptor.tags(node, 'mjx-merror').length, 0, title);
      const vector = document.convert(tex, {display});
      assert.equal(adaptor.tags(vector, 'text').length, 0, title);
      assert.ok(adaptor.tags(vector, 'path').length, title);
    }
  }
});

function outlines(tex) {
  const node = document.convert(tex, {display: false});
  const paths = adaptor.tags(node, 'path').map(p => adaptor.getAttribute(p, 'd'));
  assert.equal(paths.length, letters.length, tex);
  assert.ok(paths.every(Boolean), tex);
  return paths;
}

for (const [weight, prefix, unicode] of [
  ['regular', 'math', '𝒜ℬ𝒞𝒟ℰℱ𝒢ℋℐ𝒥𝒦ℒℳ𝒩𝒪𝒫𝒬ℛ𝒮𝒯𝒰𝒱𝒲𝒳𝒴𝒵𝒶𝒷𝒸𝒹ℯ𝒻ℊ𝒽𝒾𝒿𝓀𝓁𝓂𝓃ℴ𝓅𝓆𝓇𝓈𝓉𝓊𝓋𝓌𝓍𝓎𝓏'],
  ['bold', 'mathbf', '𝓐𝓑𝓒𝓓𝓔𝓕𝓖𝓗𝓘𝓙𝓚𝓛𝓜𝓝𝓞𝓟𝓠𝓡𝓢𝓣𝓤𝓥𝓦𝓧𝓨𝓩𝓪𝓫𝓬𝓭𝓮𝓯𝓰𝓱𝓲𝓳𝓴𝓵𝓶𝓷𝓸𝓹𝓺𝓻𝓼𝓽𝓾𝓿𝔀𝔁𝔂𝔃'],
]) {
  test('Lete ' + weight + ' uses distinct calligraphic and script outlines, with Unicode matching script', () => {
    const cal = outlines('\\' + prefix + 'cal{' + letters + '}');
    const scr = outlines('\\' + prefix + 'scr{' + letters + '}');
    const direct = outlines(unicode);
    const alias = prefix.replace('math', 'sym');
    assert.deepEqual(outlines('\\' + alias + 'cal{' + letters + '}'), cal);
    assert.deepEqual(outlines('\\' + alias + 'scr{' + letters + '}'), scr);
    for (const [i, letter] of [...letters].entries()) {
      assert.equal(cal[i], 'M' + calligraphic[weight][letter][3].p + 'Z', 'Wrong Chancery outline for ' + letter);
      assert.equal(scr[i], direct[i], 'Unicode Script mismatch for ' + letter);
      assert.notEqual(cal[i], scr[i], 'Shared outline for ' + letter);
    }
  });
}

test('Lete CHTML and SVG agree on calligraphic and script metrics', () => {
  for (const variant of ['-tex-calligraphic', '-tex-bold-calligraphic', 'script', 'bold-script']) {
    for (const letter of letters) {
      const code = letter.codePointAt(0);
      // MathJax looks up the remapped Script code point in the same variant.
      const resolved = svg.getChar(variant, code)[3].smp ?? code;
      if (variant.startsWith('-tex-')) assert.equal(resolved, code, 'Unexpected italic fallback for ' + letter);
      assert.equal(chtml.getChar(variant, code)[3].smp ?? code, resolved, variant + ' ' + letter);
      const [h, d, w, {ic, sk}] = svg.getChar(variant, resolved);
      const [height, depth, width, options] = chtml.getChar(variant, resolved);
      assert.deepEqual([height, depth, width, options.ic, options.sk], [h, d, w, ic, sk], variant + ' ' + letter);
    }
  }
});
