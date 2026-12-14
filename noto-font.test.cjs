// SPDX-License-Identifier: GPL-3.0-or-later
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const {mathjax} = require('@mathjax/src/cjs/mathjax.js');
const {TeX} = require('@mathjax/src/cjs/input/tex.js');
const {SVG} = require('@mathjax/src/cjs/output/svg.js');
const {CHTML} = require('@mathjax/src/cjs/output/chtml.js');
const {liteAdaptor} = require('@mathjax/src/cjs/adaptors/liteAdaptor.js');
const {RegisterHTMLHandler} = require('@mathjax/src/cjs/handlers/html.js');

function loadFont(mode) {
  const output = {[mode]: {FontData: require('@mathjax/src/cjs/output/' + mode + '/FontData.js')}};
  const filename = path.join(__dirname, 'vendor/noto/runtime', mode + '.js');
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {MathJax: {_: {output}}}, {filename});
  const {MathJaxNotoFont} = output.fonts['mathjax-noto'][mode + '_ts'];
  return new MathJaxNotoFont();
}

const svg = loadFont('svg');
const chtml = loadFont('chtml');

test('Noto uses the same metrics for CHTML and SVG, including all delimiter parts', () => {
  for (const variant of ['normal', '-largeop']) {
    const chars = svg.constructor.defaultChars[variant];
    for (const code of Object.keys(chars)) {
      const [h, d, w, {ic, sk, p}] = svg.getChar(variant, +code);
      const [height, depth, width, options] = chtml.getChar(variant, +code);
      assert.equal(typeof p, 'string');
      assert.deepEqual([height, depth, width, options.ic, options.sk], [h, d, w, ic, sk]);
      if (variant === '-largeop') {
        const display = options.c.codePointAt(0);
        assert.equal(svg.getChar('normal', display)[3].p, p);
      }
    }
  }
  for (const [code, delim] of Object.entries(svg.constructor.defaultDelimiters)) {
    for (const part of [...delim.schar || [], ...delim.stretch || []]) {
      if (part) assert.ok(svg.getChar('normal', part)?.[3]?.p, 'Missing part for ' + code);
    }
  }
  for (const arrow of '←→↔⇐⇒⇔↩↪↦↼↽⇀⇁⇋⇌⇄↞↠⟵⟶⟸⟹') {
    assert.ok(chtml.getDelimiter(arrow.codePointAt(0))?.stretch?.[1], arrow);
  }
});

test('Noto respects its math axis, accent anchors, integral advance and script overhang', () => {
  for (const font of [svg, chtml]) {
    assert.equal(font.params.x_height, font.getChar('normal', 0x78)[0]);
    assert.equal(font.params.axis_height, 0.278);
    const [, , w, {ic, sk}] = font.getChar('normal', 0x1D453); // italic f
    assert.ok(Math.abs(w / 2 + sk + font.skewIcFactor * ic - 0.481) < 0.0001);
    const integral = font.getChar('-largeop', 0x222B);
    assert.equal(integral[2] + integral[3].ic, 1.052);
    assert.equal(font.getChar('normal', 0x1D4BF)[2], 0.600); // script j including its tail
  }
});

const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const vector = mathjax.document('', {InputJax: new TeX(), OutputJax: new SVG({fontData: svg, fontCache: 'none'})});
const preview = mathjax.document('', {InputJax: new TeX(), OutputJax: new CHTML({fontData: chtml})});

function alphabet(tex, variant) {
  const paths = adaptor.tags(vector.convert(tex, {display: false}), 'path');
  const glyphs = adaptor.tags(preview.convert(tex, {display: false}), 'mjx-c');
  assert.equal(paths.length, letters.length, tex);
  assert.equal(glyphs.length, letters.length, tex);
  const input = [...(variant === 'normal' ? tex : letters)];
  return paths.map((node, i) => {
    const label = variant + ' ' + letters[i];
    const code = input[i].codePointAt(0);
    const slot = svg.getChar(variant, code)[3].smp ?? code;
    assert.equal(chtml.getChar(variant, code)[3].smp ?? code, slot, label);
    assert.equal(parseInt(adaptor.getAttribute(node, 'data-c'), 16), slot, label);
    assert.equal(adaptor.textContent(glyphs[i]), String.fromCodePoint(slot), label);
    const [h, d, w, {ic, sk, p}] = svg.getChar(variant, slot);
    const [height, depth, width, options] = chtml.getChar(variant, slot);
    assert.ok(w > 0 && p, label);
    assert.deepEqual([height, depth, width, options.ic, options.sk], [h, d, w, ic, sk], label);
    const outline = adaptor.getAttribute(node, 'd');
    assert.equal(outline, 'M' + p + 'Z', label);
    return {slot, outline};
  });
}

for (const [weight, prefix, unicode] of [
  ['regular', 'math', '𝒜ℬ𝒞𝒟ℰℱ𝒢ℋℐ𝒥𝒦ℒℳ𝒩𝒪𝒫𝒬ℛ𝒮𝒯𝒰𝒱𝒲𝒳𝒴𝒵𝒶𝒷𝒸𝒹ℯ𝒻ℊ𝒽𝒾𝒿𝓀𝓁𝓂𝓃ℴ𝓅𝓆𝓇𝓈𝓉𝓊𝓋𝓌𝓍𝓎𝓏'],
  ['bold', 'mathbf', '𝓐𝓑𝓒𝓓𝓔𝓕𝓖𝓗𝓘𝓙𝓚𝓛𝓜𝓝𝓞𝓟𝓠𝓡𝓢𝓣𝓤𝓥𝓦𝓧𝓨𝓩𝓪𝓫𝓬𝓭𝓮𝓯𝓰𝓱𝓲𝓳𝓴𝓵𝓶𝓷𝓸𝓹𝓺𝓻𝓼𝓽𝓾𝓿𝔀𝔁𝔂𝔃'],
]) {
  test('Noto ' + weight + ' separates calligraphic and Unicode Script letters in CHTML and SVG', () => {
    const bold = weight === 'bold' ? 'bold-' : '';
    const calligraphic = '-tex-' + bold + 'calligraphic', script = bold + 'script';
    const cal = alphabet('\\' + prefix + 'cal{' + letters + '}', calligraphic);
    const scr = alphabet('\\' + prefix + 'scr{' + letters + '}', script);
    const alias = prefix.replace('math', 'sym');
    assert.deepEqual(alphabet('\\' + alias + 'cal{' + letters + '}', calligraphic), cal);
    assert.deepEqual(alphabet('\\' + alias + 'scr{' + letters + '}', script), scr);
    const direct = alphabet(unicode, 'normal');
    for (const [i, letter] of [...letters].entries()) {
      assert.deepEqual(scr[i], direct[i], 'Unicode Script mismatch for ' + letter);
      assert.match(String.fromCodePoint(cal[i].slot), /\p{Private_Use}/u, 'Calligraphic fallback for ' + letter);
      assert.notEqual(cal[i].outline, scr[i].outline, 'Shared outline for ' + letter);
    }
  });
}

test('Noto regular and bold use different outlines for each calligraphic and script letter', () => {
  for (const [regular, bold] of [['-tex-calligraphic', '-tex-bold-calligraphic'], ['script', 'bold-script']]) {
    for (const letter of letters) {
      const outline = variant => {
        const slot = svg.getChar(variant, letter.codePointAt(0))[3].smp;
        return svg.getChar(variant, slot)[3].p;
      };
      assert.notEqual(outline(regular), outline(bold), 'Shared weights for ' + regular + ' ' + letter);
    }
  }
});

test('Noto calligraphic weights share the same expansion and retain lowercase accent anchors', () => {
  for (const letter of letters) {
    const [regular, bold] = ['-tex-calligraphic', '-tex-bold-calligraphic'].map(variant =>
      svg.getChar(variant, svg.getChar(variant, letter.codePointAt(0))[3].smp));
    // Each edge grows by 12 units. Rounded curve extrema can vary slightly.
    const [height, depth, advance] = [0, 1, 2].map(i => Math.round(1000 * (bold[i] - regular[i])));
    assert.equal(advance, 24, letter);
    assert.ok(Math.abs(height - 12) <= 3 && Math.abs(depth - 12) <= 3, letter);
    if (!'ijf'.includes(letter)) continue;
    for (const [, , w, {sk, ic = 0}] of [regular, bold]) {
      const anchor = w / 2 + sk + svg.skewIcFactor * ic;
      assert.ok(Number.isFinite(sk) && anchor > 0 && anchor < w + ic, 'Invalid accent anchor for ' + letter);
    }
  }
});
