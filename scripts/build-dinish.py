"""Generate the DINish alphabets and mathematical symbols shared by CHTML and SVG."""
# SPDX-License-Identifier: GPL-3.0-or-later
import hashlib
import json
import math
import subprocess
from pathlib import Path
from string import ascii_uppercase, ascii_lowercase, digits

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.recordingPen import DecomposingRecordingPen, RecordingPen
from fontTools.pens.roundingPen import RoundingPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.svgLib.path import parse_path
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

from dinish_symbols import path_for, restore_weight, symbol_glyphs
from dinish_large import large_glyphs, record
from dinish_text import text_glyphs
from dinish_variants import compact_pairs

ROOT = Path(__file__).resolve().parents[1] / 'vendor' / 'dinish'
SOURCE = ROOT / 'DINish-Variable.ttf'
SHA256 = '8955350d1f3a6b73515dba3ba8d1890be54f68c03ee5afd8f5ee63718faa943a'
NOTO = ROOT.parent / 'noto' / 'NotoSansMath-Regular.ttf'
NOTO_SHA256 = '3f495fe933c06786e4d5f6d86b8ee70b6753a68ee3b9d87528726de0f6e2c47d'
UPM = 1000
LETTERS = ascii_uppercase + ascii_lowercase
DOTLESS = '\u0131\u0237'
OPERATORS = '+−×÷=±<>'
# Based on the DINish/Lete italic alphabet advance ratio before overhang fixes.
SCRIPT_WIDTH = 0.89


def slots(letter, bold, italic):
    """Pair the TeX variant slots with their Unicode math equivalents."""
    code = ord(letter)
    variant = ('normal', 'bold', 'italic', 'bold-italic')[bold + 2 * italic]
    if letter in LETTERS:
        # Ordinary Latin uses the normal table, with SMP remaps for styled
        # letters. Explicit \mathit uses its own ASCII table instead.
        i = LETTERS.index(letter)
        base = (0, 0x1D400, 0x1D434, 0x1D468)[bold + 2 * italic]
        scalar = base + i if base else code
        yield 'normal', 0x210E if scalar == 0x1D455 else scalar
        yield 'normal', 0x1D5A0 + (bold + 2 * italic) * 52 + i
        if italic and not bold:
            yield '-tex-mathit', code
    elif letter in digits and not italic:
        yield 'normal', 0x1D7CE + int(letter) if bold else code
        yield 'normal', 0x1D7E2 + 10 * bold + int(letter)
    else:
        yield variant, code
        if italic:
            yield 'sans-serif-' + variant, code
        if letter in DOTLESS and italic and not bold:
            yield 'normal', 0x1D6A4 + DOTLESS.index(letter)


def barred_i(tee):
    """Make a capital I from the matching DINish T in each weight and slant."""
    # The pinned DINish T has one eight-point contour. Retain the stroke
    # weight and end angles, cutting each arm to half its original length.
    (foot, _), (x1, y), (left, _), (cap, height), _, (right, _), (x2, _), _ = tee.coordinates
    arm = round(((x1 - left) + (right - x2)) / 4)
    tilt = cap - left
    lean = x1 - foot + tilt
    width = x2 - x1 + 2 * arm
    # Keep 45 units per side when upright. The slant can use that space,
    # leaving a small margin even at the two outermost corners.
    advance = width + max(90, lean + 16)
    start = (advance - width + lean) // 2
    end = start + width
    top = [(start + arm - tilt, y), (start - tilt, y), (start, height),
           (end, height), (end - tilt, y), (end - arm - tilt, y)]
    # A half turn preserves the italic angle and makes one closed contour.
    pen = TTGlyphPen(None)
    pen.moveTo(top[0])
    for point in top[1:]:
        pen.lineTo(point)
    for x, v in top:
        pen.lineTo((advance - x, height - v))
    pen.closePath()
    return pen.glyph(), advance


def outline(font, glyphs, name, slant, following=None):
    # Round once, before deriving both web and SVG contours. MathJax paths
    # use y-up coordinates in a 1000-unit em.
    scale = UPM / font['head'].unitsPerEm
    recording = DecomposingRecordingPen(glyphs)
    glyphs['T' if name == 'I' else name].draw(recording)
    pen = TTGlyphPen(None)
    recording.replay(TransformPen(pen, (scale, 0, 0, scale, 0, 0)))
    advance = round(font['hmtx'][name][0] * scale)
    if following is not None:
        # The second glyph is already on the 1000-unit DINish Math grid.
        tail, width = following
        tail.draw(TransformPen(pen, (1, 0, 0, 1, advance, 0)), None)
        advance += width
    glyph = pen.glyph()
    if name == 'I':
        glyph, advance = barred_i(glyph)
    glyph.recalcBounds(None)
    # Keep overhanging left strokes (especially italic j) inside the SVG
    # frame. Include the right side even in a multi-letter identifier,
    # where MathJax may omit the italic correction between two letters.
    shift = max(0, -glyph.xMin)
    if shift:
        glyph.coordinates.translate((shift, 0))
        glyph.recalcBounds(None)
    advance += shift
    extra = max(0, glyph.xMax - advance)
    advance += extra
    path = SVGPathPen(None, ntos=lambda x: f'{x:g}')
    glyph.draw(path, None)
    options = {'p': path.getCommands().removeprefix('M').removesuffix('Z')}
    if slant:
        # Keep the accent on the stem as the center of the box moves.
        skew = (glyph.yMax / 2) * math.tan(math.radians(-slant)) + (shift - extra) / 2
        options['sk'] = round(skew) / UPM
    data = [glyph.yMax / UPM, -glyph.yMin / UPM, advance / UPM, options]
    return glyph, advance, data


def build_face(source, suffix, bold, italic):
    weight, slant = (700 if bold else 490), (-10 if italic else 0)
    glyphs = {'.notdef': TTGlyphPen(None).glyph()}
    metrics = {'.notdef': (0, 0)}
    cmap, records = {}, []
    operators = '' if italic else OPERATORS
    letters = LETTERS + DOTLESS + ('µ' if suffix == 'DNR' else '')
    symbols = digits + '.,' + operators + ('‰℃' if suffix == 'DNR' else '')
    for alphabet, width in ((letters, 90), (symbols, 95)):
        font = instantiateVariableFont(source, {'wdth': width, 'wght': weight, 'slnt': slant})
        chars = font.getBestCmap()
        outlines = font.getGlyphSet()
        for letter in alphabet:
            if letter == '℃':
                # DINish has no U+2103. Use its degree sign and the same
                # upright C that the first pass generated at width 90.
                name = 'uni2103'
                cap = cmap[ord('C')]
                glyph, advance, record = outline(font, outlines, chars[ord('°')], slant,
                                                 (glyphs[cap], metrics[cap][0]))
            else:
                name = chars[ord(letter)]
                glyph, advance, record = outline(font, outlines, name, slant)
            if letter in '=−' and not bold:
                # Noto's extensible equals/minus repeat the spacing glyph.
                record[3]['gap'] = (advance - glyph.xMax + glyph.xMin) / UPM
            glyphs[name] = glyph
            metrics[name] = (advance, glyph.xMin)
            targets = list(slots(letter, bold, italic))
            for _, code in targets:
                cmap[code] = name
            records.append([targets, record])

    fb = FontBuilder(UPM, isTTF=True)
    fb.setupGlyphOrder(list(glyphs))
    fb.setupCharacterMap(cmap)
    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=900, descent=-250)
    family = 'Vulgar DINish Math ' + suffix
    fb.setupNameTable({
        'familyName': family, 'styleName': 'Regular', 'psName': family.replace(' ', ''),
        'fullName': family, 'copyright': source['name'].getDebugName(0),
        'licenseDescription': source['name'].getDebugName(13),
        'licenseInfoURL': 'https://openfontlicense.org',
    })
    fb.setupOS2(sTypoAscender=900, sTypoDescender=-250, usWinAscent=900, usWinDescent=250)
    fb.setupPost()
    fb.font['head'].created = fb.font['head'].modified = source['head'].modified
    fb.font.recalcTimestamp = False
    fb.font.flavor = 'woff2'
    fb.save(ROOT / ('mjx-dinish-' + suffix.lower() + '.woff2'))
    return records


def build_cff(timestamp, suffix, slots, copyright_text, scripts=(), *, variant='normal'):
    """Compile the same rounded paths into a web font and the SVG data."""
    cmap = {code: f'u{code:X}' for code in slots}
    outlines = {'.notdef': T2CharStringPen(0, None).getCharString()}
    metrics = {'.notdef': (0, 0)}
    records = []
    for code, name in cmap.items():
        h, d, w, original = slots[code]
        scale = SCRIPT_WIDTH if code in scripts else 1
        width = round(w * UPM * scale)
        # MathJax places an integral's lower limit at w and its upper
        # limit at w + ic. The web font's advance includes both parts.
        overhang = round(original.get('ic', 0) * UPM) if suffix == 'DNL' else 0
        drawing = RecordingPen()
        pen = TransformPen(RoundingPen(drawing), (scale, 0, 0, 1, 0, 0))
        parse_path('M' + original['p'] + 'Z', pen)
        bounds = BoundsPen(None)
        drawing.replay(bounds)
        x_min, _, x_max, _ = bounds.bounds
        # Some upright Greek glyphs have negative bearings. Fit both edges
        # after rounding, including when a glyph is the only item in an SVG.
        shift = max(0, -math.floor(x_min))
        extra = max(0, math.ceil(x_max) - width - overhang)
        width += shift + extra
        path, cff = SVGPathPen(None), T2CharStringPen(width + overhang, None)
        for output in (path, cff):
            drawing.replay(TransformPen(output, (1, 0, 0, 1, shift, 0)))
        outlines[name] = cff.getCharString()
        metrics[name] = (width + overhang, round(x_min) + shift)
        options = {'p': path.getCommands().removeprefix('M').removesuffix('Z')}
        old_ic = original.get('ic', 0)
        ic = max(0, round(old_ic * UPM * scale) - extra) / UPM
        anchor = (w / 2 + original.get('sk', 0) + 0.75 * old_ic) * scale + shift / UPM
        skew = round(anchor - width / (2 * UPM) - 0.75 * ic, 6)
        if ic:
            options['ic'] = ic
        if skew:
            options['sk'] = skew
        records.append([[(variant, code)], [h, d, width / UPM, options]])

    family = 'Vulgar DINish Math ' + suffix
    ps = family.replace(' ', '')
    fb = FontBuilder(UPM, isTTF=False)
    fb.setupGlyphOrder(list(outlines))
    fb.setupCharacterMap(cmap)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=900, descent=-400)
    origins = {'DNS': 'Lete Sans Math and Playwrite', 'DNO': 'DINish and Noto Sans Math',
               'DNL': 'Noto Sans Math', 'DNV': 'DINish, Lete Sans Math, Noto Sans Math and STIX Two Math',
               'DNT': 'DINish, Noto Sans, STIX Two Math and Lato'}
    origins.update(DNBO=origins['DNO'], DNBV=origins['DNV'])
    fb.setupNameTable({
        'familyName': family, 'styleName': 'Regular', 'psName': ps, 'fullName': family,
        'copyright': copyright_text,
        'licenseDescription': 'SIL Open Font License 1.1. Adapted from ' + origins[suffix] + '.',
        'licenseInfoURL': 'https://openfontlicense.org',
    })
    # Include the tallest vertical variants in the clipping bounds only.
    ascent = max(900, round(max(slot[0] for slot in slots.values()) * UPM))
    descent = max(400, round(max(slot[1] for slot in slots.values()) * UPM))
    fb.setupOS2(sTypoAscender=900, sTypoDescender=-400, usWinAscent=ascent, usWinDescent=descent)
    fb.setupPost()
    fb.setupCFF(ps, {'FullName': family, 'FamilyName': family, 'Weight': 'Regular'}, outlines, {})
    fb.font['head'].created = fb.font['head'].modified = timestamp
    fb.font.recalcTimestamp = False
    fb.font.flavor = 'woff2'
    fb.save(ROOT / ('mjx-dinish-' + suffix.lower() + '.woff2'))
    return records


def bold_symbols(slots):
    """Thicken both sides of a pair, keeping the narrow rule gaps open."""
    result = {}
    for code, (_, _, width, options) in slots.items():
        ch = chr(code)
        shape = path_for(options['p'])
        # DINish's native bold crossbars are about 30 units heavier.
        # The compact set relations have less room between adjacent rules.
        amount = 30 if ch in '∓≠≤≥' else 16 if ch in '⊈⊉⊊⊋⫋⫌⫅⫆≨≩' else 22
        bold = restore_weight(shape, amount)
        result[code] = record(bold, round(width * UPM))
    return result


def build():
    if hashlib.sha256(SOURCE.read_bytes()).hexdigest() != SHA256:
        raise ValueError('Review DINish source version and axes before rebuilding.')
    if hashlib.sha256(NOTO.read_bytes()).hexdigest() != NOTO_SHA256:
        raise ValueError('Review Noto Sans Math ss02 integrals before rebuilding.')
    source = TTFont(SOURCE, recalcTimestamp=False)
    data = {suffix: build_face(source, suffix, 'B' in suffix, 'I' in suffix)
            for suffix in ('DNR', 'DNI', 'DNB', 'DNBI')}
    helper = Path(__file__).with_name('dinish-alphabets.cjs')
    inputs = json.loads(subprocess.check_output(['node', str(helper)]))
    scripts = {int(code): slot for code, slot in inputs['scripts'].items()}
    letters = {**scripts, **{int(code): slot for code, slot in inputs['greek'].items()}}
    letters[ord('Ⓢ')] = inputs['circledS']
    data['DNS'] = build_cff(source['head'].modified, 'DNS', letters,
                            'Copyright Chenjing Bu and Daniel Flipo. Copyright 2023 The Playwrite Project Authors.',
                            scripts)
    operators = symbol_glyphs(inputs, data['DNR'])
    with TTFont(NOTO) as noto:
        large = large_glyphs(inputs, noto)
        normal, variants = compact_pairs(inputs, noto)
    operators.update(normal)
    timestamp = source['head'].modified
    din = source['name'].getDebugName(0)
    noto_math = ' Copyright 2022 The Noto Project Authors and Google LLC.'
    stix = ' Copyright 2001-2021 The STIX Fonts Project Authors.'
    variant_sources = din + noto_math + ' Copyright Chenjing Bu and Daniel Flipo.' + stix
    data['DNO'] = build_cff(timestamp, 'DNO', operators, din + noto_math)
    # A second face gives the same Unicode code points independent CHTML
    # metrics and outlines, without substituting private-use characters.
    data['DNV'] = build_cff(timestamp, 'DNV', variants, variant_sources, variant='-tex-variant')
    # Skip the vertical delimiters and private assembly pieces.
    compact = {c: g for c, g in operators.items() if c < 0xE000 and chr(c) not in '|‖'}
    compact.update({int(c): g for c, g in inputs['variantBases'].items() if int(c) not in compact})
    data['DNBO'] = build_cff(timestamp, 'DNBO', bold_symbols(compact), din + noto_math, variant='bold')
    data['DNBV'] = build_cff(timestamp, 'DNBV', bold_symbols(variants), variant_sources,
                             variant='-dinish-bold-variant')
    data['DNT'] = build_cff(timestamp, 'DNT', text_glyphs(source),
                            din + ' Copyright 2015 Google LLC. All Rights Reserved.' + stix +
                            ' Copyright (c) 2011-2015 by tyPoland Lukasz Dziedzic.')
    data['DNL'] = build_cff(source['head'].modified, 'DNL', large,
                            'Copyright 2022 The Noto Project Authors and Google LLC.')
    (ROOT / 'latin.json').write_text(json.dumps(data, separators=(',', ':')) + '\n',
                                     encoding='utf-8', newline='\n')


if __name__ == '__main__':
    build()
