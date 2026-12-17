// SPDX-License-Identifier: GPL-3.0-or-later
// Serialized into the SVG adapter and run before building the CHTML fonts.
module.exports = function applyVertical(Font, data) {
  const normal = Font.defaultChars.normal;
  let next = 0xF4000;
  for (const [symbol, {sizes, cap}] of Object.entries(data)) {
    const code = symbol.codePointAt(0);
    const delimiter = Font.defaultDelimiters[code];
    if (sizes) {
      // Retain the converted size variants. Put the rest in private slots in
      // the normal face so both output modes can use the same glyph codes.
      delimiter.variants = delimiter.sizes.map((_, i) => i);
      delimiter.schar = delimiter.sizes.map(() => code);
      for (const glyph of sizes) {
        if (next > 0xF4FFF || normal[next]) throw Error('Lete vertical delimiter slot conflict.');
        normal[next] = glyph;
        delimiter.sizes.push(Math.round((glyph[0] + glyph[1]) * 1000) / 1000);
        delimiter.variants.push(0);
        delimiter.schar.push(next++);
      }
    }
    if (cap) {
      // The converter pads a two-piece assembly [a,b] to [a,b,b,0].
      // MathJax expects [top,extender,bottom]. Never repeat an arrowhead.
      const [a, b] = delimiter.stretch;
      delimiter.stretch = cap === 'top' ? [a, b, 0] : [0, a, b];
      // An exact stretch has no TeX shortfall. Still fit the single cap.
      const [height, depth] = normal[cap === 'top' ? a : b];
      delimiter.min = height + depth;
    }
  }
  // Bars have no shaped end. A 6 em end piece pushes the bottom of the
  // CHTML stack out of position and can also exceed the SVG viewBox.
  // Repeat the short, full-width shaft at both ends for a flat cut.
  for (const code of [0x7C, 0x2016]) {
    const delimiter = Font.defaultDelimiters[code];
    const shaft = delimiter.stretch[1];
    delimiter.stretch = [shaft, shaft, shaft];
  }
  // The triple-arrow shafts have the same x coordinates as their heads
  // but a 20-unit wider advance. Centering each part introduces a step.
  for (const code of [0x290A, 0x290B]) {
    const {stretch: [top, ext, bottom], HDW} = Font.defaultDelimiters[code];
    HDW[2] = normal[ext][2] = normal[top || bottom][2];
  }
  // SVG splits the shaft at a middle piece whenever a fourth slot exists,
  // even if the slot is zero. Only braces have a real middle piece.
  for (const delimiter of Object.values(Font.defaultDelimiters)) {
    const parts = delimiter.stretch;
    if (delimiter.dir === 'v' && parts?.length === 4 && !parts[3]) {
      delimiter.stretch = parts.slice(0, 3);
    }
  }
};
