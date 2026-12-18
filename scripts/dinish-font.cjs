// SPDX-License-Identifier: GPL-3.0-or-later
// Keep the assembled DINish option self-contained when other fonts are absent.
const fs = require('node:fs');
const path = require('node:path');
const mathRuleStyles = require('./math-rule-styles.cjs');
const source = path.join(__dirname, '../vendor/dinish');
const alphabets = require('../vendor/dinish/latin.json');
const noto = path.join(__dirname, '../vendor/noto/runtime');
const lete = path.join(__dirname, '../vendor/lete');
const notice = '/*! DINish Math SemiCondensed. DINish, Lete, Playwrite, Noto, STIX Two and Lato outlines under SIL OFL 1.1. See SOURCE.md. */\n';

// Use the SDK's Noto adapter and its matching construction data. Give the
// clone independent loader paths, font families and SVG cache IDs.
function adapter(mode) {
  return fs.readFileSync(path.join(noto, mode + '.js'), 'utf8')
    .replaceAll('mathjax-noto', 'mathjax-dinish')
    .replaceAll('MathJaxNoto', 'MathJaxDinish')
    .replaceAll('NOTO', 'DINISH')
    .replace('See OFL.txt', 'See NOTO-OFL.txt');
}

// Emitted into both browser components.
function installAlphabets(Font, tables, gaps, families, ruleStyles) {
  Font.defaultVariants = [...Font.defaultVariants, ['-dinish-bold-variant', '-tex-variant']];
  for (const [variant, chars] of Object.entries(tables)) {
    Object.assign(Font.defaultChars[variant] ||= {}, chars);
  }
  // \textcompwordmark is a zero-width non-joiner, intentionally inkless.
  Font.defaultChars.normal[0x200C] = [0, 0, 0, ruleStyles ? {} : {p: ''}];
  // The SDK resolves italic Greek to Unicode before \boldsymbol selects
  // the bold variant. Point those characters to the matching bold italics
  // in DNS, keeping the inherited mappings for upright Greek and digamma.
  const bold = [...Font.VariantSmp.bold];
  bold[5] = {...bold[5]};
  for (let code = 0x1D6E2; code <= 0x1D71B; code++) {
    bold[5][code] = 0x1D71C + (code - 0x1D6E2);
  }
  // Pasted mathematical italic letters (including the legacy Planck h)
  // must follow the same bold mapping as letters typed in TeX.
  for (let i = 0; i < 52; i++) {
    const code = 0x1D434 + i;
    bold[5][code === 0x1D455 ? 0x210E : code] = 0x1D468 + i;
    bold[5][0x1D608 + i] = 0x1D63C + i;
  }
  Font.VariantSmp.bold = bold;
  Font.defaultParams = {...Font.defaultParams, x_height: tables.normal[0x78][0]};
  // Noto's display variants are copies, so replacing only the normal
  // table would leave display math using the old outlines and metrics.
  const large = Font.defaultChars['-largeop'];
  for (const code of Object.keys(large)) {
    const delimiter = Font.defaultDelimiters[code];
    const slot = delimiter?.schar?.[1];
    if (!tables.normal[code] || !tables.normal[slot]) continue;
    const [h, d, w, options] = tables.normal[slot];
    // CHTML keys padding by Unicode code and CSS class. Use a distinct
    // class for the display size even though the font file is shared.
    if (ruleStyles) options.f = 'DNLD';
    large[code] = [h, d, w, ruleStyles ? {...options, c: String.fromCodePoint(slot)} : {...options}];
    delimiter.sizes = delimiter.schar.map(key => {
      const [height, depth] = tables.normal[key];
      return Math.round((height + depth) * 1000) / 1000;
    });
  }
  // The assembly repeats the spacing glyph. Adjust the overlap and the
  // assembly box to match the new bearings, including the ASCII minus alias.
  for (const [key, ext] of Object.entries(gaps)) {
    const code = Number(key);
    const HDW = tables.normal[code].slice(0, 3);
    Font.defaultDelimiters[code] = {dir: 'h', stretch: [0, code, 0], HDW, ext};
  }
  Font.defaultDelimiters[0x2D] = {...Font.defaultDelimiters[0x2212], c: 0x2212};
  // Noto has only two sizes for the big solidus pair. Keep both as
  // operators and borrow taller slash outlines for \left and \right.
  for (const [code, slash] of [[0x29F8, 0x2F], [0x29F9, 0x5C]]) {
    const base = Font.defaultDelimiters[code], tall = Font.defaultDelimiters[slash];
    const start = tall.sizes.findIndex(size => size > base.sizes.at(-1));
    if (start >= 0) Font.defaultDelimiters[code] = {...base,
      sizes: [...base.sizes, ...tall.sizes.slice(start)],
      schar: [...base.schar, ...tall.schar.slice(start)],
    };
  }
  // The bar assemblies are wider than the base glyphs. The relation
  // aliases share these assemblies but keep their own unstretched ink.
  for (const code of [0x7C, 0x2016, 0x2223, 0x2225]) {
    const delimiter = Font.defaultDelimiters[code];
    const [h, d] = tables.normal[delimiter.c ?? code];
    const width = tables.normal[delimiter.stretch[1]][2];
    Font.defaultDelimiters[code] = {...delimiter, HDW: [h, d, width]};
  }
  if (!ruleStyles) return;
  ruleStyles(Font.defaultStyles, 'DINISH', Font.defaultParams);
  // MathJax's default CHTML padding assumes a 0.05em script space.
  Font.defaultStyles['mjx-math.DINISH-N mjx-script'] = {'padding-right': Font.defaultParams.scriptspace + 'em'};
  for (const suffix of families) {
    const name = 'MJX-DINISH-' + suffix;
    Font.defaultStyles['.DINISH-' + suffix] = {'font-family': 'MJX-DINISH-ZERO, ' + name};
    Font.defaultFonts['@font-face /* ' + name + ' */'] = {
      'font-family': name,
      src: 'url("%%URL%%/' + name.toLowerCase() + '.woff2") format("woff2")',
    };
  }
  Font.defaultStyles['.DINISH-DNLD'] = Font.defaultStyles['.DINISH-DNL'];
}

function dinishComponent(mode) {
  const tables = {}, gaps = {};
  for (const [family, records] of Object.entries(alphabets)) {
    for (const [slots, [h, d, w, {p, gap, ...metrics}]] of records) {
      for (const [variant, code] of slots) {
        const options = mode === 'chtml' ? {...metrics, f: family} : {...metrics, p};
        (tables[variant] ||= {})[code] = [h, d, w, options];
        if (gap != null) gaps[code] = gap;
      }
    }
  }
  const font = "MathJax._.output.fonts['mathjax-dinish']." + mode + '_ts.MathJaxDinishFont';
  const styles = mode === 'chtml' ? mathRuleStyles.toString() : 'null';
  return notice + adapter(mode) + '\n;(' + installAlphabets.toString() + ')(' +
    [font, JSON.stringify(tables), JSON.stringify(gaps), JSON.stringify(Object.keys(alphabets)), styles].join(',') + ');\n';
}

function copyDinishFont(out) {
  const target = path.join(out, 'vendor/mathjax-dinish');
  const web = path.join(target, 'chtml/woff2');
  fs.cpSync(path.join(noto, 'chtml/woff2'), web, {recursive: true});
  for (const mode of ['chtml', 'svg']) {
    fs.writeFileSync(path.join(target, mode + '.js'), dinishComponent(mode));
  }
  for (const family of Object.keys(alphabets)) {
    const name = 'mjx-dinish-' + family.toLowerCase() + '.woff2';
    fs.copyFileSync(path.join(source, name), path.join(web, name), fs.constants.COPYFILE_EXCL);
  }
  for (const name of ['OFL.txt', 'SOURCE.md']) {
    fs.copyFileSync(path.join(source, name), path.join(target, name));
    fs.copyFileSync(path.join(noto, name), path.join(target, 'NOTO-' + name));
    fs.copyFileSync(path.join(lete, name), path.join(target, 'LETE-' + name));
  }
  for (const name of ['PLAYWRITE-OFL.txt', 'UPSTREAM-LICENSE.txt', 'UPSTREAM-NOTICE.txt']) {
    fs.copyFileSync(path.join(lete, name), path.join(target, name));
  }
  for (const name of ['STIX-OFL.txt', 'LATO-OFL.txt', 'NOTO-SANS-OFL.txt']) {
    fs.copyFileSync(path.join(source, name), path.join(target, name));
  }
  fs.cpSync(path.join(source, 'SOURCE.md'), path.join(out, 'vendor/dinish/SOURCE.md'));
}

module.exports = {copyDinishFont, dinishComponent};
