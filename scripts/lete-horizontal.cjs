// SPDX-License-Identifier: GPL-3.0-or-later
// Serialized into the SVG adapter. CHTML and WOFF2 use the same glyphs.
module.exports = function applyHorizontal(Font) {
  const chars = Font.defaultChars.normal;
  const delimiters = Font.defaultDelimiters;
  let next = 0xF6000;
  function add(glyph) {
    const code = next++;
    if (chars[code]) throw Error('Lete horizontal glyph collision');
    chars[code] = glyph;
    return code;
  }

  // The converted outlines use absolute moveto, lineto and cubic commands.
  function reshape([h, d, , {p}], width, mapX) {
    if (/[^MLC\d. -]/.test(p)) throw Error('Unexpected Lete horizontal outline');
    let i = 0;
    p = p.replace(/-?\d+(?:\.\d+)?/g, n => i++ % 2 ? n : String(Math.round(mapX(+n))));
    return [h, d, width / 1000, {p}];
  }
  function trim(code, left, right) {
    return add(reshape(chars[code], right - left, x => Math.min(right, Math.max(left, x)) - left));
  }

  // TeX's over/underline uses U+2015. The normal dash has side bearings
  // and no OpenType assembly. Reuse Lete's continuous arrow shafts.
  for (const code of [0x2015, 0x23AF, 0x2212, 0x3D]) {
    const shaft = code === 0x3D ? 0xE4F2 : 0x23AF;
    delimiters[code] = {dir: 'h', stretch: [0, shaft, 0], HDW: chars[shaft].slice(0, 3)};
  }

  // extpfeil's two-headed and opposing arrows do not have MATH assemblies.
  // Cut the straight shafts only. Each opposing arrow uses two parallel
  // rules at the original y positions, separated by 310 units.
  const paired = add([0.468, -0.092, 0.4, {p: '0 92L400 92L400 158L0 158M0 402L400 402L400 468L0 468'}]);
  for (const [code, stretch] of [
    [0x219E, [trim(0x219E, 127, 720), 0x23AF, 0]],
    [0x21A0, [0, 0x23AF, trim(0x21A0, 370, 963)]],
    [0x21C4, [trim(0x21C4, 127, 530), paired, trim(0x21C4, 530, 933)]],
  ]) {
    delimiters[code] = {dir: 'h', stretch, HDW: chars[code].slice(0, 3)};
  }

  // Long OpenType connectors overlap the cusp on medium-length braces.
  // Preserve the original ends and central curves and shorten the shafts.
  for (const code of [0x23DE, 0x23DF]) {
    const delim = delimiters[code];
    const [left, ext, right, mid] = delim.stretch;
    delim.stretch = [trim(left, 0, 400), ext, trim(right, 1000, 1400), trim(mid, 550, 1450)];
  }
  for (const code of [0x23B4, 0x23B5, 0x23DC, 0x23DD]) {
    const delim = delimiters[code];
    const [left, ext, right] = delim.stretch;
    // The arc's curves span both halves, so retain all their control points.
    const end = (part, start) => code < 0x23DC
      ? trim(part, start, start + 400)
      : add(reshape(chars[part], 950, x => x * 950 / 2400));
    delim.stretch = [end(left, 0), ext, end(right, 2000)];
  }

  // For one-sided combining arrows the source lists a head twice, or a
  // shaft twice. MathJax needs the shaft in the middle and the open end 0.
  for (const code of [0x20D1, 0x20D7, 0x20EC, 0x20EF]) {
    const [shaft, head] = delimiters[code].stretch;
    delimiters[code].stretch = [0, shaft, trim(head, 1400, 1800)];
  }
  for (const code of [0x20D0, 0x20D6, 0x20ED, 0x20EE]) {
    const [head, shaft] = delimiters[code].stretch;
    delimiters[code].stretch = [trim(head, 0, 400), shaft, 0];
  }
  for (const code of [0x34D, 0x20E1]) {
    const [left, shaft, right] = delimiters[code].stretch;
    delimiters[code].stretch = [trim(left, 0, 400), shaft, trim(right, 700, 1100)];
  }
  for (const code of [0x305, 0x332]) {
    delimiters[code].stretch = [0, delimiters[code].stretch[1], 0];
  }
  delimiters[0x20E9].min = 0.6; // Two 0.3 em corners and no fixed size.

  // OpenType positions combining marks relative to the preceding glyph's
  // right edge. MathJax centers underbraces and similar decorations as
  // independent boxes. Give their smallest sizes a real origin and width.
  for (const code of [0x305, 0x330, 0x332, 0x34D, 0x20D0, 0x20D1, 0x20D6, 0x20D7,
    0x20E1, 0x20EC, 0x20ED, 0x20EE, 0x20EF, 0x23DC, 0x23DD, 0x23DE, 0x23DF]) {
    const delim = delimiters[code];
    const width = Math.round(delim.sizes[0] * 1000);
    const small = chars[code][2] ? code : add(reshape(chars[code], width, x => x + width));
    delim.variants = delim.sizes.map((_, i) => i < 2 ? 0 : i);
    delim.schar = delim.sizes.map((_, i) => i < 2 ? small : code);
  }

  for (const [key, delim] of Object.entries(delimiters)) {
    if (delim.dir !== 'h' || !delim.stretch) continue;
    const code = +key;
    // A trailing zero makes MathJax SVG reserve half of the shaft for a
    // nonexistent middle piece. Only a real cusp needs a fourth entry.
    if (delim.stretch[3] === 0) delim.stretch.pop();
    // Enable MathJax's small CHTML overlap to avoid hairline gaps at
    // fractional pixel boundaries between successive shaft glyphs.
    delim.ext = 0.001;
    if ((code >= 0x2190 && code <= 0x21DB) || code === 0x2B45 || code === 0x2B46) {
      const [left, ext, right] = delim.stretch;
      const shorten = (part, end) => {
        if (!part || chars[part][2] <= 0.41 || part >= 0xF6000) return part;
        const width = Math.round(chars[part][2] * 1000);
        return end ? trim(part, width - 410, width) : trim(part, 0, 410);
      };
      delim.stretch = [shorten(left, false), ext, shorten(right, true)];
      // Short labels and single-letter accents must fit both arrowheads.
      delim.sizes = [chars[code][2]];
    }
    const parts = delim.stretch.filter(Boolean).map(n => chars[n]);
    delim.HDW = [Math.max(...parts.map(p => p[0])), Math.max(...parts.map(p => p[1])), delim.HDW[2]];
  }
  for (let code = 0x27F5; code <= 0x27FA; code++) {
    const short = [0x2190, 0x2192, 0x2194, 0x21D0, 0x21D2, 0x21D4][code - 0x27F5];
    delimiters[code] = {...delimiters[short], sizes: [chars[code][2]]};
  }

  // The first two sizes of widehat/widetilde are ASCII punctuation and
  // zero-advance combining marks. Use the corresponding spacing accents.
  // Beyond the largest 2 em outline, extend its span without changing its
  // height, so a wide accent can still cover a multi-letter expression.
  for (const [accent, alias, combining] of [[0x2C6, 0x5E, 0x302], [0x2DC, 0x7E, 0x303]]) {
    const delim = delimiters[accent];
    const sizes = [...delim.sizes];
    const variants = sizes.map((_, i) => i === 1 ? 0 : i);
    const schar = sizes.map(() => accent);
    const largest = Font.defaultChars['-size6'][accent];
    for (let width = 2400; width <= 6400; width += 400) {
      sizes.push(width / 1000);
      variants.push(0);
      schar.push(add(reshape(largest, width, x => x * width / 2000)));
    }
    for (const code of [accent, alias, combining]) {
      delimiters[code] = {...delim, sizes, variants, schar};
    }
  }
};
