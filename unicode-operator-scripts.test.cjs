// SPDX-License-Identifier: GPL-3.0-or-later
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {buildSync} = require('esbuild');
const {TextEncoder} = require('node:util');

const {outputFiles} = buildSync({
  stdin: {contents: [
    "export {structureTex} from './src/editor-model';",
    "export {convertMath} from './src/tex-convert';",
    "export {importMath} from './src/tex-import';",
    "export {encodeFormulaFile,decodeFormulaFile} from './src/math-editor-file';",
  ].join('\n'), resolveDir: process.cwd()},
  bundle: true, write: false, platform: 'node', format: 'cjs',
});
const api = {exports: {}};
vm.runInNewContext(outputFiles[0].text, {module: api, exports: api.exports, TextEncoder});
const {structureTex, convertMath, importMath, encodeFormulaFile, decodeFormulaFile} = api.exports;

test('decimal bases group the same digits in typed, strict and mixed-source input', () => {
  const typed=importMath('');
  typed.replaceInput(0,0,'13.25^2');
  for(const model of [typed,importMath('13.25^2'),convertMath('13.25^2+\\unknownMacro')]){
    const power=model.root.items[0];
    assert.equal(power.type,'power');
    assert.equal(power.regions[0].items.join(''),'13.25');
    assert.equal(power.regions[1].items.join(''),'2');
  }
  // Unbraced arguments and explicit user groups still bind a single token.
  assert.equal(importMath('x^23').exportLatex(),'{x}^{2}3');
  assert.equal(importMath('1{3}^2').exportLatex(),'1{3}^{2}');
  assert.equal(importMath('\\frac12').exportLatex(),'\\frac{1}{2}');
});

test('literal Unicode operators retain their own script placement through import, preview and save', () => {
  for (const op of '⨉⨝⨞') {
    for (const suffix of ['_{i}', '^{n}', '_{i=1}^{n}']) {
      const source = op + suffix;
      const model = importMath(source);
      const node = model.root.items[0];
      assert.equal(model.exportLatex(), source);
      const preview = structureTex(node, region => region === node.regions[0]
        ? '\\class{item}{' + op + '}' : region.items.join(''));
      assert.equal(preview, '\\class{item}{' + op + '}' + suffix);
      const file = encodeFormulaFile(model, {mathFont: 'mathjax-dinish', display: true, numbered: false});
      assert.equal(decodeFormulaFile(file).model.exportLatex(), source);
    }
  }
});

test('explicit operator groups stay distinct in both TeX import paths', () => {
  // \mathcal forces the full converter instead of its strict fast path.
  assert.equal(importMath('\\mathcal{X}+⨉_i'), null);
  for (const prefix of ['', '\\mathcal{X}+']) {
    for (const op of '⨉⨝⨞') {
      for (const base of [op, '{' + op + '}', '{{' + op + '}}', '{x+' + op + '}']) {
        const source = prefix + base + '_{i}^{n}';
        const model = convertMath(source);
        assert.equal(model.root.items.at(-1).type, 'sup', source);
        assert.equal(model.exportLatex(), source);
        assert.equal(convertMath(model.exportLatex()).exportLatex(), source);
      }
    }
  }
});

test('typing a script on an operator keeps the base editable and other bases unchanged', () => {
  for (const ch of '⨉⨝⨞x∑⨂∫') {
    const model = convertMath(ch);
    model.setCursor(model.root.id, 1);
    model.enterScript('_');
    model.insert('i');
    const base = model.root.items[0].regions[0];
    assert.equal(base.items[0], ch);
    assert.equal(model.exportLatex(), ('⨉⨝⨞'.includes(ch) ? ch : '{' + ch + '}') + '_{i}');
    model.setCursor(base.id, 1);
    model.insert('x');
    assert.equal(model.exportLatex(), '{' + ch + 'x}_{i}');
  }
});
