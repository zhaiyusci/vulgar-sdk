// SPDX-License-Identifier: GPL-3.0-or-later
// Input for build-dinish.py. Resolve the actual letterlike symbols and
// private calligraphic slots with the same adapters used by the SDK.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(name) {
  const output = {
    common: {FontData: require('@mathjax/src/cjs/output/common/FontData.js')},
    svg: {FontData: require('@mathjax/src/cjs/output/svg/FontData.js')},
  };
  const filename = path.join(__dirname, '../vendor', name.toLowerCase(), 'runtime/svg.js');
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {MathJax: {_: {output}}, structuredClone}, {filename});
  const Font = output.fonts['mathjax-' + name.toLowerCase()].svg_ts['MathJax' + name + 'Font'];
  return new Font();
}

const lete = load('Lete');
const noto = load('Noto');
const scripts = {}, greek = {};
for (const variant of ['-tex-calligraphic', '-tex-bold-calligraphic', 'script', 'bold-script']) {
  for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz') {
    const code = letter.charCodeAt(0);
    const source = lete.getChar(variant, code)[3].smp ?? code;
    const target = noto.getChar(variant, code)[3].smp;
    const glyph = lete.getChar(variant, source);
    if (!target || scripts[target] || !glyph[3].p || !noto.getChar('normal', target)) {
      throw Error('Check the Lete and Noto mappings for ' + variant + ' ' + letter);
    }
    scripts[target] = glyph;
  }
}
// Read the corrected Unicode slots directly. Lete's legacy variant copies
// can predate the overhang and accent corrections in the normal table.
for (const [key, glyph] of Object.entries(lete.constructor.defaultChars.normal)) {
  const code = Number(key);
  if ((code >= 0x391 && code <= 0x3F6) || (code >= 0x1D6A8 && code <= 0x1D7CB)
      || code === 0x2202 || code === 0x2207) {
    if (!glyph[3].p || !noto.getChar('normal', code)) throw Error('Check Greek glyph ' + key);
    greek[key] = glyph;
  }
}
// The AMS circled S is available in Lete at its original scale.
const circledS = lete.getChar('normal', 0x24C8);
if (!circledS?.[3]?.p) throw Error('Check the Lete circled S glyph');
const symbols = {};
for (const char of '≠⊕⊖⊗⊘⊙⊛⊚⊝∅⊞⊟⊠⊡∩∪∧∨∈∉∋∌⊂⊃⊆⊇⊄⊅⫅⫆∖⊈⊉⊊⊋⫋⫌⌣⌢') {
  symbols[char] = noto.getChar('normal', char.codePointAt(0))[3].p;
}
// Resolve the private size and extension slots from the same delimiter
// table the runtime uses, instead of depending on specific glyph IDs.
const bars = {};
for (const code of [0x7C, 0x2016]) {
  const {schar, stretch} = noto.getDelimiter(code);
  for (const slot of new Set([...schar, ...stretch])) {
    if (slot) bars[slot] = noto.getChar('normal', slot);
  }
}
// MathJax uses a Unicode slot inline and a font-specific slot in display
// style. Send both slot numbers and the original outlines to the builder.
const large = {};
for (const char of '∑∏∐⋀⋁⋂⋃⨃⨄⨅⨆⨀⨁⨂⨉∫∬∭⨌∮∯∰∱∲∳') {
  const code = char.codePointAt(0);
  const {schar} = noto.getDelimiter(code);
  if (schar.length !== 2 || schar[0] !== code) throw Error('Check operator sizes for ' + char);
  large[char] = schar.map(slot => [slot, noto.getChar('normal', slot)]);
}
const variantBases = {};
for (const char of 'ℏ⋅∣∥∤∦△▽⪇⪈≰≱≨≩∼≈∝') {
  const code = char.codePointAt(0);
  variantBases[code] = noto.getChar('normal', code);
}
process.stdout.write(JSON.stringify({scripts, greek, circledS, symbols, bars, large, variantBases, axis: noto.params.axis_height}));
