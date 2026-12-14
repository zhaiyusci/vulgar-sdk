// SPDX-License-Identifier: GPL-3.0-or-later
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {mathjax} = require('@mathjax/src/cjs/mathjax.js');
const {TeX} = require('@mathjax/src/cjs/input/tex.js');
const {SVG} = require('@mathjax/src/cjs/output/svg.js');
const {liteAdaptor} = require('@mathjax/src/cjs/adaptors/liteAdaptor.js');
const {RegisterHTMLHandler} = require('@mathjax/src/cjs/handlers/html.js');
const calligraphic = require('./vendor/lete/calligraphic.json');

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
  InputJax: new TeX(),
  OutputJax: new SVG({fontData: svg, fontCache: 'none'}),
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
