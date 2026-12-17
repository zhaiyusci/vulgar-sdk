// SPDX-License-Identifier: GPL-3.0-or-later
const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const {mathjax} = require('@mathjax/src/cjs/mathjax.js');
const {TeX} = require('@mathjax/src/cjs/input/tex.js');
require('@mathjax/src/cjs/input/tex/textcomp/TextcompConfiguration.js');
const {SVG} = require('@mathjax/src/cjs/output/svg.js');
const {CHTML} = require('@mathjax/src/cjs/output/chtml.js');
const {liteAdaptor} = require('@mathjax/src/cjs/adaptors/liteAdaptor.js');
const {RegisterHTMLHandler} = require('@mathjax/src/cjs/handlers/html.js');
const {dinishComponent} = require('./scripts/dinish-font.cjs');
const {commands} = require('./src/mathjax-command-data.json');

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const symbols = commands.flatMap(({name, definitions}) => definitions
  .filter(d => d.configured && d.context === 'math' && d.package === 'textcomp')
  .map(d => ['\\' + name, d.args[0]]));

for (const [mode, Renderer] of [['chtml', CHTML], ['svg', SVG]]) {
  test('DINish renders textcomp symbols without a text fallback in ' + mode, () => {
    const output = {[mode]: {FontData: require('@mathjax/src/cjs/output/' + mode + '/FontData.js')}};
    vm.runInNewContext(dinishComponent(mode), {MathJax: {_: {output}}, structuredClone});
    const fontData = new output.fonts['mathjax-dinish'][mode + '_ts'].MathJaxDinishFont();
    const doc = mathjax.document('', {
      InputJax: new TeX({packages: ['base', 'textcomp']}),
      OutputJax: new Renderer({fontData, ...(mode === 'svg' ? {fontCache: 'none'} : {})}),
    });
    const supplied = new Set();
    for (const [tex, ch] of symbols) {
      const result = doc.convert(tex, {display: false});
      const vector = mode === 'svg';
      assert.equal(adaptor.tags(result, vector ? 'text' : 'mjx-utext').length, 0, tex);
      assert.equal(adaptor.tags(result, 'mjx-merror').length, 0, tex);
      const glyphs = adaptor.tags(result, vector ? 'path' : 'mjx-c');
      const code = ch.codePointAt(0);
      if (code === 0x200C) {
        assert.equal(fontData.getChar('normal', code)[2], 0, tex);
        if (vector) assert.ok(glyphs.every(p => !adaptor.getAttribute(p, 'd')), tex);
        continue;
      }
      assert.equal(glyphs.length, 1, tex);
      const node = glyphs[0];
      if (vector) {
        assert.ok(adaptor.getAttribute(node, 'd'), tex);
        assert.equal(parseInt(adaptor.getAttribute(node, 'data-c'), 16), code, tex);
      } else {
        assert.equal(adaptor.textContent(node), ch, tex);
        if (adaptor.getAttribute(node, 'class').includes('DINISH-DNT')) supplied.add(ch);
      }
    }
    if (mode === 'chtml') {
      assert.deepEqual(supplied, new Set('˝¦¤–¡ƒ½¼¹ªº¿¾³™²🄯℗₡⁒₫℮˵₲‽⸘₤⁅₦№‱₱℞※⁆℠˷₩⚮〈⚭〉฿'));
    }
  });
}
