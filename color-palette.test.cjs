// SPDX-License-Identifier: GPL-3.0-or-later
const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const {buildSync} = require('esbuild');

const bundle = buildSync({
  entryPoints: ['src/color-palette.ts'], bundle: true, write: false, format: 'cjs',
});
const mod = {};
vm.runInNewContext(bundle.outputFiles[0].text, {
  module: mod, location: {search: '?locale=en'}, URLSearchParams,
});
const {paletteRows, initialColors} = mod.exports;
const presets = new Map(paletteRows.flat().map(({name, color}) => [name, color]));

// WCAG relative luminance uses linearized sRGB channels.
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map(i => {
    const value = parseInt(hex.slice(i, i + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function checkContrast(ink, fill) {
  const a = luminance(ink), b = luminance(fill);
  const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  assert.ok(ratio >= 4.5, `${ink} on ${fill} has contrast ${ratio}:1`);
}

test('xcolor base colors are available directly, with a single grayscale row', () => {
  assert.deepEqual(Array.from(paletteRows, row => row.length), [7, 7, 7, 7, 7, 7, 5]);
  assert.equal(presets.size, 47);
  assert.equal([...presets.keys()].filter(name => !name.includes('!')).length, 19);
  assert.deepEqual(Array.from(paletteRows.at(-1), item => item.name),
    ['black', 'darkgray', 'gray', 'lightgray', 'white']);
  assert.equal(initialColors.text, presets.get('blue'));
  assert.equal(initialColors.background, presets.get('yellow!25'));
  for (const hex of presets.values()) assert.match(hex, /^#[0-9A-F]{6}$/);
});

test('each hue has its !75!black shade and !25 tint below the base color', () => {
  for (const row of [0, 3]) {
    for (const [column, base] of paletteRows[row].entries()) {
      const dark = paletteRows[row + 1][column];
      const light = paletteRows[row + 2][column];
      assert.equal(dark.name, base.name + '!75!black');
      assert.equal(light.name, base.name + '!25');
      for (const offset of [1, 3, 5]) {
        const baseChannel = parseInt(base.color.slice(offset, offset + 2), 16);
        const shadeChannel = parseInt(dark.color.slice(offset, offset + 2), 16);
        const tintChannel = parseInt(light.color.slice(offset, offset + 2), 16);
        assert.equal(shadeChannel, Math.round(3 * baseChannel / 4), dark.name);
        assert.equal(tintChannel, Math.round((baseChannel + 765) / 4), light.name);
      }
      assert.ok(luminance(dark.color) < luminance(base.color), dark.name);
      assert.ok(luminance(base.color) < luminance(light.color), light.name);
      checkContrast('#202124', light.color);
    }
  }
  assert.equal(presets.get('red!75!black'), '#BF0000');
  assert.equal(presets.get('blue!75!black'), '#0000BF');
  assert.equal(presets.get('teal!75!black'), '#006060');
  assert.equal(presets.get('red!25'), '#FFBFBF');
  assert.equal(presets.get('red!25'), presets.get('pink'));
  assert.equal(presets.get('blue!25'), '#BFBFFF');
  assert.equal(presets.get('yellow!25'), '#FFFFBF');
  assert.equal(new Set(presets.values()).size, 46);
});

test('the main palette contains exact RGB primaries and secondaries for matching figures', () => {
  for (const [name, hex] of Object.entries({
    red: '#FF0000', green: '#00FF00', blue: '#0000FF',
    cyan: '#00FFFF', magenta: '#FF00FF', yellow: '#FFFF00',
  })) {
    assert.equal(presets.get(name), hex);
  }
});
