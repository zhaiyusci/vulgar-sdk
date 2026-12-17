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
require('@mathjax/src/cjs/input/tex/mhchem/MhchemConfiguration.js');
const {liteAdaptor} = require('@mathjax/src/cjs/adaptors/liteAdaptor.js');
const {RegisterHTMLHandler} = require('@mathjax/src/cjs/handlers/html.js');
const {dinishComponent} = require('./scripts/dinish-font.cjs');
const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const helper = {};
const source = fs.readFileSync(path.join(__dirname, 'src/mathjax-mhchem-arrows.ts'), 'utf8');
vm.runInNewContext(transformSync(source, {loader: 'ts', format: 'cjs'}).code, {module: helper});

for (const mode of ['chtml', 'svg']) {
  test('mhchem arrows keep their pieces after switching from NewCM to DINish and Noto in ' + mode, () => {
    const {MathJaxNewcmFont} = require('@mathjax/mathjax-newcm-font/js/' + mode + '.js');
    const {MathJaxMhchemFontExtension: extension} = require('@mathjax/mathjax-mhchem-font-extension/js/' + mode + '.js');
    const Renderer = require('@mathjax/src/cjs/output/' + mode + '.js')[mode.toUpperCase()];
    // Match the browser's first installation followed by reuse of the
    // same extension data for a different output in the same frame.
    MathJaxNewcmFont.addExtension(extension);
    const original = new MathJaxNewcmFont();
    helper.exports.bindMhchemArrows(original);
    const check = font => {
      for (const code of Object.keys(extension.delimiters)) {
        const {stretch, min} = font.getDelimiter(+code);
        const parts = font.getStretchVariants(+code);
        const width = n => n ? font.getChar('-mhchem', n)[2] : 0;
        assert.ok(min >= width(stretch[0]) + width(stretch[2]), code);
        for (const [i, part] of stretch.entries()) {
          assert.equal(parts[i], part ? '-mhchem' : 'normal', code);
          if (part) assert.ok(font.getChar(parts[i], part), code);
        }
      }
    };
    check(original);
    for (const name of ['dinish', 'noto']) {
      const output = {[mode]: {FontData: require('@mathjax/src/cjs/output/' + mode + '/FontData.js')}};
      const code = name === 'dinish' ? dinishComponent(mode)
        : fs.readFileSync(path.join(__dirname, 'vendor/noto/runtime', mode + '.js'), 'utf8');
      vm.runInNewContext(code, {MathJax: {_: {output}}, structuredClone});
      const Font = output.fonts['mathjax-' + name][mode + '_ts'][name === 'dinish' ? 'MathJaxDinishFont' : 'MathJaxNotoFont'];
      const font = new Font();
      const ordinary = structuredClone(font.getDelimiter(0x2192));
      Font.addExtension(extension);
      font.addExtension(extension);
      helper.exports.bindMhchemArrows(font);
      check(font);
      check(original);
      assert.deepEqual(structuredClone(font.getDelimiter(0x2192)), ordinary);
      const doc = mathjax.document('', {
        InputJax: new TeX({packages: ['base', 'ams', 'mhchem']}),
        OutputJax: new Renderer({fontData: font, ...(mode === 'svg' ? {fontCache: 'none'} : {})}),
      });
      for (const arrow of ['->', '<-', '<->', '<=>', '<=>>', '<<=>']) {
        for (const labels of ['', '[i]', '[cat.]', '[heat][cool]']) {
          const latex = '\\ce{A ' + arrow + labels + ' B}';
          const html = adaptor.outerHTML(doc.convert(latex, {display: false}));
          assert.doesNotMatch(html, /merror|mjx-utext|<text\b/, latex);
          assert.match(html, mode === 'svg' ? /data-c="E4/ : /mjx-cE4/, latex);
        }
      }
      for (const arrow of ['leftarrow', 'rightarrow', 'leftrightarrow', 'longleftarrow',
        'longrightarrow', 'longleftrightarrow', 'longleftrightarrows', 'longrightleftharpoons',
        'longLeftrightharpoons', 'longRightleftharpoons']) {
        for (const label of ['i', 'ABCDEFGHIJ']) {
          const latex = '\\overset{\\mhchem' + arrow + '}{' + label + '}';
          const html = adaptor.outerHTML(doc.convert(latex, {display: false}));
          assert.doesNotMatch(html, /merror|mjx-utext|<text\b/, latex);
          assert.match(html, mode === 'svg' ? /data-c="E4/ : /mjx-stretchy-h/, latex);
        }
      }
    }
  });
}
