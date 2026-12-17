"""Build both MathJax adapters from Noto Sans Math and Playwrite CU."""
# SPDX-License-Identifier: GPL-3.0-or-later
import hashlib
import json
import shutil
import unicodedata
from math import radians, tan
from pathlib import Path
from string import ascii_lowercase, ascii_uppercase

import pathops
from fontTools import subset
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.ttGlyphPen import TTGlyphPen, TTGlyphPointPen
from fontTools.ttLib import TTFont

from noto_chancery import lowercase

ROOT = Path(__file__).resolve().parents[1] / 'vendor' / 'noto'
SOURCE = ROOT / 'NotoSansMath-Regular.ttf'
PLAYWRITE = ROOT / 'PlaywriteCU-Regular.ttf'
OUT = ROOT / 'runtime'
WEB = OUT / 'chtml' / 'woff2'
SHA256 = '3f495fe933c06786e4d5f6d86b8ee70b6753a68ee3b9d87528726de0f6e2c47d'
PLAYWRITE_SHA256 = '82231b3bedef542e98004950e67878a91581578f326583d576c4d60c813976c6'

# The regular alphabet includes letterlike symbols outside the math block.
# In particular, script l is U+1D4C1, distinct from \ell (U+2113).
SCRIPT = '𝒜ℬ𝒞𝒟ℰℱ𝒢ℋℐ𝒥𝒦ℒℳ𝒩𝒪𝒫𝒬ℛ𝒮𝒯𝒰𝒱𝒲𝒳𝒴𝒵𝒶𝒷𝒸𝒹ℯ𝒻ℊ𝒽𝒾𝒿𝓀𝓁𝓂𝓃ℴ𝓅𝓆𝓇𝓈𝓉𝓊𝓋𝓌𝓍𝓎𝓏'
BOLD_RADIUS = 12


def parameters(font):
    math = font['MATH'].table.MathConstants
    # MathJax expresses TeX dimensions in em. This font uses 1000 units/em.
    return {
        'x_height': font['glyf'][font.getBestCmap()[ord('x')]].yMax / 1000,
        'axis_height': math.AxisHeight.Value / 1000,
        'rule_thickness': math.FractionRuleThickness.Value / 1000,
        'surd_height': math.RadicalRuleThickness.Value / 1000,
        'num1': math.FractionNumeratorDisplayStyleShiftUp.Value / 1000,
        'num2': math.FractionNumeratorShiftUp.Value / 1000,
        'num3': math.StackTopShiftUp.Value / 1000,
        'denom1': math.FractionDenominatorDisplayStyleShiftDown.Value / 1000,
        'denom2': math.FractionDenominatorShiftDown.Value / 1000,
        'sup1': math.SuperscriptShiftUp.Value / 1000,
        'sup2': math.SuperscriptShiftUp.Value / 1000,
        'sup3': math.SuperscriptShiftUpCramped.Value / 1000,
        'sub1': math.SubscriptShiftDown.Value / 1000,
        'sup_drop': math.SuperscriptBaselineDropMax.Value / 1000,
        'sub_drop': math.SubscriptBaselineDropMin.Value / 1000,
        'big_op_spacing1': math.UpperLimitGapMin.Value / 1000,
        'big_op_spacing2': math.LowerLimitGapMin.Value / 1000,
        'big_op_spacing3': math.UpperLimitBaselineRiseMin.Value / 1000,
        'big_op_spacing4': math.LowerLimitBaselineDropMin.Value / 1000,
        'scriptspace': math.SpaceAfterScript.Value / 1000,
    }


def arrow_parts(font, name, cut):
    """Split a horizontal shaft without scaling the hooks, heads or harpoons."""
    glyf = font['glyf']
    coords, ends, flags = glyf[name].getCoordinates(glyf)
    left, right = TTGlyphPointPen(None), TTGlyphPointPen(None)
    crossings = []
    start = 0
    for end in ends:
        left.beginPath()
        right.beginPath()
        prev = end
        for i in range(start, end + 1):
            x, y = coords[i]
            if (x < cut) != (coords[prev][0] < cut):
                if y != coords[prev][1] or not (flags[i] & flags[prev] & 1):
                    raise ValueError(f'{name} shaft intersects a curve')
                left.addPoint((cut, y), 'line')
                right.addPoint((0, y), 'line')
                crossings.append(y)
            pen = left if x < cut else right
            pen.addPoint((x if x < cut else x - cut, y), 'qcurve' if flags[i] & 1 else None)
            prev = i
        left.endPath()
        right.endPath()
        start = end + 1
    # Make the repeated section exactly as thick as the original shaft(s).
    if len(crossings) not in (2, 4):
        raise ValueError(f'Unexpected arrow construction for {name}')
    stem = TTGlyphPen(None)
    crossings.sort()
    for lo, hi in zip(crossings[::2], crossings[1::2]):
        # A small bleed prevents seams between adjacent CHTML characters.
        stem.moveTo((-20, lo))
        stem.lineTo((-20, hi))
        stem.lineTo((620, hi))
        stem.lineTo((620, lo))
        stem.closePath()
    width = font['hmtx'][name][0]
    for suffix, pen, advance in [('l', left, cut), ('x', stem, 600), ('r', right, width - cut)]:
        part = name + '.mjx.' + suffix
        glyph = pen.glyph()
        glyph.recalcBounds(glyf)
        glyf[part] = glyph
        font['hmtx'][part] = (advance, glyph.xMin)
        yield part


def expand(outline, radius):
    edge = pathops.Path(outline)
    edge.stroke(2 * radius, pathops.LineCap.ROUND_CAP, pathops.LineJoin.ROUND_JOIN, 4)
    edge.convertConicsToQuads(0.2)
    return pathops.op(outline, edge, pathops.PathOp.UNION, clockwise=True)


def set_outline(font, name, outline, advance):
    pen = TTGlyphPen(None)
    outline.draw(pen)
    glyph = pen.glyph()
    glyph.recalcBounds(font['glyf'])
    font['glyf'][name] = glyph
    font['hmtx'][name] = (advance, glyph.xMin)


def replace_script(font, playwrite, cmap, ic, top):
    """Use isolated CU letters for the Unicode Script and Bold Script slots."""
    glyphs = playwrite.getGlyphSet()
    source = playwrite.getBestCmap()
    bearing = 36
    slope = tan(radians(18))  # CU slant, used to center accents above the ink
    for i, (letter, char) in enumerate(zip(ascii_uppercase + ascii_lowercase, SCRIPT, strict=True)):
        # Select three decorative capitals individually. A global ss20 also
        # changes other capitals; lowercase keeps the original CU forms.
        name = letter + '.dec' if letter in 'AMN' else source[ord(letter)]
        ink = pathops.Path()
        glyphs[name].draw(ink.getPen(glyphSet=glyphs))
        ink.simplify(clockwise=True)
        scale = 0.65 if letter.isupper() else 0.92
        if letter.isupper():
            ink = expand(ink, 9 / scale)
        left, _, right, _ = ink.bounds
        advance = round((right - left) * scale) + 2 * bearing
        ink = ink.transform(scale, 0, 0, scale, bearing - left * scale, 0)
        # Project the midpoint of the upright letter to the top of its slant.
        x0, _, x1, height = ink.transform(1, 0, -slope, 1, 0, 0).bounds
        anchor = round((x0 + x1) / 2 + height * slope)
        for code, radius in [(ord(char), 0), (0x1D4D0 + i, BOLD_RADIUS)]:
            target = cmap[code]
            outline = ink
            if radius:
                outline = expand(ink, radius).transform(1, 0, 0, 1, radius, 0)
            set_outline(font, target, outline, advance + 2 * radius)
            # The full ink width is already included in the new advance.
            ic.pop(target, None)
            top[target] = anchor + radius


def complete_calligraphic(font, cal, cmap, encode, ic, top):
    """Supplement Noto's ss01 capitals without replacing Unicode Script."""
    metrics = font['hmtx']
    bold = {}

    # Expand both cases by the same amount. Keep side bearings, italic
    # corrections and top accent attachments relative to the ink.
    radius = BOLD_RADIUS

    def add_bold(code, outline):
        base = cmap[cal[code]]
        name = base + '.bold'
        ink = expand(outline, radius).transform(1, 0, 0, 1, radius, 0)
        set_outline(font, name, ink, metrics[base][0] + 2 * radius)
        bold[code] = encode(name)
        if base in ic:
            ic[name] = ic[base]
        top[name] = top[base] + radius

    glyphs = font.getGlyphSet()
    for code in map(ord, ascii_uppercase):
        outline = pathops.Path()
        glyphs[cmap[cal[code]]].draw(outline.getPen())
        add_bold(code, outline)

    # Preserve the slot order: capitals, then a-z in each weight.
    outlines = {}
    for letter, ink, advance, correction, anchor in lowercase():
        name = 'cal.' + letter
        set_outline(font, name, ink, advance)
        cal[ord(letter)] = encode(name)
        if correction:
            ic[name] = correction
        top[name] = anchor
        outlines[ord(letter)] = ink
    for code, ink in outlines.items():
        add_bold(code, ink)
    return bold


def font_data(font, playwrite):
    # Use one shared cmap for both outputs. Give unencoded sizes and assembly
    # pieces private slots so the browser can select them without shaping.
    cmap = dict(font.getBestCmap())
    codes = {name: n for n, name in cmap.items()}
    math = font['MATH'].table
    info = math.MathGlyphInfo
    italics = info.MathItalicsCorrectionInfo
    ic = {g: v.Value for g, v in zip(italics.Coverage.glyphs, italics.ItalicsCorrection)}
    accents = info.MathTopAccentAttachment
    top = {g: v.Value for g, v in zip(accents.TopAccentCoverage.glyphs, accents.TopAccentAttachment)}
    glyphs = font.getGlyphSet()
    chars, delimiters, large, cal = {}, {}, {}, {}

    def encode(name):
        if name not in codes:
            code = 0xF0000 + len(codes)
            codes[name] = code
            cmap[code] = name
        return codes[name]

    def record(name):
        glyph = font['glyf'][name]
        width = font['hmtx'][name][0]
        pen = SVGPathPen(glyphs, ntos=lambda v: f'{v:g}')
        glyphs[name].draw(pen)
        # SvgFontData adds the initial moveto and final closepath itself.
        data = {'p': pen.getCommands().removeprefix('M').removesuffix('Z')}
        correction = ic.get(name, 0)
        if correction:
            data['ic'] = correction / 1000
        if name in top:
            # MathJax adds skewIcFactor * ic again when placing an accent.
            skew = top[name] - width / 2 - 0.75 * correction
            if skew:
                data['sk'] = skew / 1000
        return [getattr(glyph, 'yMax', 0) / 1000, -getattr(glyph, 'yMin', 0) / 1000,
                width / 1000, data]

    # TeX uses spacing accents in their own boxes. Some Noto accents exist
    # only as zero-advance combining marks. Expose those as spacing glyphs.
    for code, mark in {0x2CB: 0x300, 0x2CA: 0x301, 0xB4: 0x301, 0x2DC: 0x303, 0x2C9: 0x304,
                       0x2D8: 0x306, 0x2D9: 0x307, 0xA8: 0x308, 0x2C7: 0x30C,
                       0xAF: 0x305, 0x203E: 0x305}.items():
        cmap[code] = cmap[mark]
    for code, name in list(cmap.items()):
        if 0x300 <= code <= 0x36F or 0x20D0 <= code <= 0x20FF:
            glyph = font['glyf'][name]
            width, bearing = font['hmtx'][name]
            if width == 0 and glyph.xMin >= 0:
                font['hmtx'][name] = (glyph.xMax + bearing, bearing)

    # Noto's first stylistic set contains alternate calligraphic capitals.
    # Encode them separately before replacing the Unicode Script letters.
    gsub = font['GSUB'].table
    ss01 = next(r.Feature for r in gsub.FeatureList.FeatureRecord if r.FeatureTag == 'ss01')
    for index in ss01.LookupListIndex:
        for sub in gsub.LookupList.Lookup[index].SubTable:
            for name, alternate in sub.mapping.items():
                letter = unicodedata.normalize('NFKC', chr(codes[name]))
                if 'A' <= letter <= 'Z':
                    cal[ord(letter)] = encode(alternate)

    variants = math.MathVariants
    for axis, direction in [('Vert', 'v'), ('Horiz', 'h')]:
        names = getattr(variants, axis + 'GlyphCoverage').glyphs
        for name, construction in zip(names, getattr(variants, axis + 'GlyphConstruction')):
            if name not in codes or codes[name] >= 0xF0000:
                continue
            code = codes[name]
            delim = {'dir': direction}
            sizes = construction.MathGlyphVariantRecord
            if sizes:
                delim['sizes'] = [s.AdvanceMeasurement / 1000 for s in sizes]
                delim['schar'] = [encode(s.VariantGlyph) for s in sizes]
                # Display operators have a base and a larger display glyph.
                if direction == 'v' and len(sizes) == 2:
                    large[code] = delim['schar'][1]
            else:
                delim['sizes'] = [sum(record(name)[:2]) if direction == 'v'
                                  else font['hmtx'][name][0] / 1000]
            if construction.GlyphAssembly:
                # OpenType lists vertical parts bottom-up, MathJax wants
                # [top/left, extender, bottom/right, optional middle].
                parts = construction.GlyphAssembly.PartRecords
                if direction == 'v':
                    parts = parts[::-1]
                ext = next(p for p in parts if p.PartFlags & 1)
                beg = 0 if parts[0].PartFlags & 1 else encode(parts[0].glyph)
                end = 0 if parts[-1].PartFlags & 1 else encode(parts[-1].glyph)
                stretch = [beg, encode(ext.glyph), end]
                if len(parts) == 5:
                    stretch.append(encode(parts[2].glyph))
                delim['stretch'] = stretch
            delimiters[code] = delim

    # Mathtools and extpfeil expose these labelled arrows in the SDK palette.
    # For two-headed arrows the midpoint runs through a head, so cut off-center.
    for code in map(ord, '⇐⇒⇔↩↪↤↦↼↽⇀⇁⇋⇌⇄⇆↞↠'):
        name = cmap[code]
        width = font['hmtx'][name][0]
        cut = {0x219E: 600, 0x21A0: 412}.get(code, width // 2)
        parts = [encode(g) for g in arrow_parts(font, name, cut)]
        delimiters[code] = {'dir': 'h', 'sizes': [width / 1000], 'stretch': parts}
    bold_cal = complete_calligraphic(font, cal, cmap, encode, ic, top)
    replace_script(font, playwrite, cmap, ic, top)
    font.setGlyphOrder(font['glyf'].glyphOrder)

    for code, name in cmap.items():
        chars[code] = record(name)
    # OpenType includes the integral's slanted top in its advance. MathJax
    # places the lower limit at w and adds ic for the upper limit and spacing.
    for code, display in large.items():
        for n in (code, display):
            if 'ic' in chars[n][3]:
                chars[n][2] = round(chars[n][2] - chars[n][3]['ic'], 3)
    for code in (0x200B, 0x2060, 0x2061, 0x2062, 0x2063, 0x2064):
        chars[code] = [0, 0, 0, {'p': ''}]
        cmap[code] = cmap[0x200B]

    # A few TeX delimiters have no MATH construction. Use Noto's matching
    # rule or arrow stems, accounting for the bearings on repeated glyphs.
    for code in (0x2212, 0x3D, 0x2015, 0x23AF):
        glyph = font['glyf'][cmap[code]]
        gap = font['hmtx'][cmap[code]][0] - (glyph.xMax - glyph.xMin)
        delimiters[code] = {'dir': 'h', 'stretch': [0, code, 0], 'ext': gap / 1000}
    left, stem, _ = delimiters[0x2190]['stretch']
    right = delimiters[0x2192]['stretch'][2]
    delimiters[0x2194] = {'dir': 'h', 'sizes': [chars[0x2194][2]], 'stretch': [left, stem, right]}
    for long, short in zip('⟵⟶⟷⟸⟹⟺⟻⟼', '←→↔⇐⇒⇔↤↦'):
        delimiters[ord(long)] = {**delimiters[ord(short)], 'sizes': [chars[ord(long)][2]]}
    for code, delim in delimiters.items():
        if 'stretch' not in delim:
            continue
        pieces = [chars[n] for n in delim['stretch'] if n]
        h, d, w = chars[code][:3]
        if delim['dir'] == 'v':
            w = max(p[2] for p in pieces)
        else:
            h, d = max(p[0] for p in pieces), max(p[1] for p in pieces)
        delim['HDW'] = [h, d, w]
    for alias, code in {0x2223: 0x7C, 0x2225: 0x2016, 0x2D: 0x2212,
                        0x5E: 0x302, 0x2C6: 0x302, 0x2C7: 0x30C,
                        0x7E: 0x303, 0x2DC: 0x303, 0xAF: 0x305,
                        0x2C9: 0x305, 0x203E: 0x305, 0x304: 0x305}.items():
        delimiters[alias] = {**delimiters[code], 'c': code}
    return cmap, dict(chars=chars, delimiters=delimiters, large=large, cal=cal, boldCal=bold_cal,
                      params=parameters(font))


def write_fonts(font, cmap, playwrite_copyright):
    # MathJax does its own shaping. Keep only the outlines selected above.
    for table in ('MATH', 'GDEF', 'GSUB', 'GPOS'):
        del font[table]
    FontBuilder(font=font).setupCharacterMap(cmap)
    options = subset.Options()
    options.hinting = False
    options.notdef_outline = True
    options.name_IDs = ['*']
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(unicodes=cmap)
    subsetter.subset(font)
    timestamp = font['head'].modified
    copyright = font['name'].getDebugName(0)
    for kind, width, ascent, descent in [('math', None, 0, 0), ('zero', 250, 750, -750), ('brk', 1000, 500, -10)]:
        family = 'Vulgar Noto ' + kind.title()
        if width is None:
            builder = FontBuilder(font=font)
        else:
            # Space-only baseline and line-break fonts used by MathJax CHTML.
            builder = FontBuilder(1000, isTTF=True)
            builder.setupGlyphOrder(['.notdef', 'space'])
            builder.setupCharacterMap({32: 'space'})
            # Browser font sanitizers reject a glyf table with no outlines.
            builder.setupGlyf({'.notdef': font['glyf']['.notdef'], 'space': TTGlyphPen(None).glyph()})
            builder.setupHorizontalMetrics({'.notdef': font['hmtx']['.notdef'], 'space': (width, 0)})
            builder.setupHorizontalHeader(ascent=ascent, descent=descent)
            builder.setupOS2(sTypoAscender=ascent, sTypoDescender=descent,
                             usWinAscent=ascent, usWinDescent=-descent)
            builder.setupPost()
        builder.setupNameTable({'familyName': family, 'fullName': family, 'styleName': 'Regular',
                                'psName': family.replace(' ', '-'), 'uniqueFontIdentifier': family,
                                'copyright': copyright + '\n' + playwrite_copyright if width is None else copyright,
                                'licenseDescription': font['name'].getDebugName(13),
                                'licenseInfoURL': 'https://openfontlicense.org'})
        builder.font['head'].created = builder.font['head'].modified = timestamp
        builder.font.recalcTimestamp = False
        builder.font.flavor = 'woff2'
        builder.save(WEB / (kind + '.woff2'))


def build():
    if hashlib.sha256(SOURCE.read_bytes()).hexdigest() != SHA256:
        raise ValueError('Check Noto Sans Math version and metrics before rebuilding.')
    if hashlib.sha256(PLAYWRITE.read_bytes()).hexdigest() != PLAYWRITE_SHA256:
        raise ValueError('Expected the pinned Playwrite CU 1.004 regular font.')
    WEB.mkdir(parents=True, exist_ok=True)
    font = TTFont(SOURCE, recalcTimestamp=False)
    with TTFont(PLAYWRITE) as playwrite:
        cmap, data = font_data(font, playwrite)
        write_fonts(font, cmap, playwrite['name'].getDebugName(0))
    adapter = Path(__file__).with_name('noto-adapter.js').read_text(encoding='utf-8')
    for mode in ('svg', 'chtml'):
        if mode == 'chtml':
            for entry in data['chars'].values():
                del entry[3]['p']
        payload = json.dumps(data, separators=(',', ':'))
        js = adapter.replace('/*FONT_DATA*/null', payload).replace('/*OUTPUT*/null', json.dumps(mode))
        (OUT / (mode + '.js')).write_text(js, encoding='utf-8', newline='\n')
    for name in ('SOURCE.md', 'OFL.txt', 'PLAYWRITE-OFL.txt'):
        shutil.copyfile(ROOT / name, OUT / name)
    print(f"Generated {len(cmap)} Noto entries and {len(data['delimiters'])} delimiters.")


if __name__ == '__main__':
    build()
