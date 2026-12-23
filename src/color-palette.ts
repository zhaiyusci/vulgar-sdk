// SPDX-License-Identifier: GPL-3.0-or-later
import {palette, type MathPaletteColor} from './math-color-palette';

const byName = new Map(palette.map(item => [item.name, item]));
function row(...names: (typeof palette)[number]['name'][]) {
  return names.map(name => byName.get(name)!);
}

// Resolve the two xcolor mixes to opaque RGB for editing and export.
function mix({name, color}: MathPaletteColor, suffix: '!75!black' | '!25'): MathPaletteColor {
  const rgb = [1, 3, 5].map(offset => {
    const channel = parseInt(color.slice(offset, offset + 2), 16);
    const value = suffix === '!75!black' ? 0.75 * channel : 0.25 * channel + 0.75 * 255;
    return Math.round(value).toString(16).padStart(2, '0');
  });
  return {name: name + suffix, color: '#' + rgb.join('').toUpperCase()};
}

function shades(base: MathPaletteColor[]) {
  return [base, base.map(color => mix(color, '!75!black')), base.map(color => mix(color, '!25'))];
}

export const paletteRows = [
  ...shades(row('red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'magenta')),
  ...shades(row('brown', 'olive', 'lime', 'teal', 'violet', 'purple', 'pink')),
  row('black', 'darkgray', 'gray', 'lightgray', 'white'),
];

export const initialColors = {text: byName.get('blue')!.color, background: mix(byName.get('yellow')!, '!25').color};
export type PaletteTarget = keyof typeof initialColors;
