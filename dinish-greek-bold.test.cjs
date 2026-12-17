// SPDX-License-Identifier: GPL-3.0-or-later
const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const {mathjax} = require('@mathjax/src/cjs/mathjax.js');
const {TeX} = require('@mathjax/src/cjs/input/tex.js');
require('@mathjax/src/cjs/input/tex/boldsymbol/BoldsymbolConfiguration.js');
const {CHTML} = require('@mathjax/src/cjs/output/chtml.js');
const {SVG} = require('@mathjax/src/cjs/output/svg.js');
const {liteAdaptor} = require('@mathjax/src/cjs/adaptors/liteAdaptor.js');
const {RegisterHTMLHandler} = require('@mathjax/src/cjs/handlers/html.js');
const {dinishComponent} = require('./scripts/dinish-font.cjs');

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);

for (const [mode, Renderer] of [['chtml', CHTML], ['svg', SVG]]) {
  test('DINish boldsymbol resolves pre-encoded italic Greek in ' + mode, () => {
    const output = {[mode]: {FontData: require('@mathjax/src/cjs/output/' + mode + '/FontData.js')}};
    vm.runInNewContext(dinishComponent(mode), {MathJax: {_: {output}}, structuredClone});
    const fontData = new output.fonts['mathjax-dinish'][mode + '_ts'].MathJaxDinishFont();
    const doc = mathjax.document('', {
      InputJax: new TeX({packages: ['base', 'boldsymbol']}),
      OutputJax: new Renderer({fontData, ...(mode === 'svg' ? {fontCache: 'none'} : {})}),
    });
    // The SDK resolves Greek to these math italic scalars before
    // boldsymbol applies its mathvariant. Include nabla, partial and variants.
    const range = first => Array.from({length: 58}, (_, i) => first + i);
    const italic = range(0x1D6E2), bold = range(0x1D71C);
    const letters = String.fromCodePoint(...italic);
    const formula = letters + '\\boldsymbol{' + letters + '}';
    const result = doc.convert(formula, {display: true});
    const glyphs = adaptor.tags(result, mode === 'svg' ? 'path' : 'mjx-c');
    assert.equal(glyphs.length, 2 * italic.length);
    for (const [i, code] of [...italic, ...bold].entries()) {
      const node = glyphs[i];
      if (mode === 'svg') {
        assert.equal(parseInt(adaptor.getAttribute(node, 'data-c'), 16), code);
        assert.equal(adaptor.getAttribute(node, 'd'), 'M' + fontData.getChar('normal', code)[3].p + 'Z');
      } else {
        assert.equal(adaptor.textContent(node), String.fromCodePoint(code));
        assert.match(adaptor.getAttribute(node, 'class'), /\bDINISH-DNS\b/);
      }
    }
    assert.equal(fontData.getChar('bold', 0x393)[3].smp, 0x1D6AA);
    assert.equal(fontData.getChar('bold', 0x3DC)[3].smp, 0x1D7CA);
  });
}
