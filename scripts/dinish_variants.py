"""Build DINish's compact symbol pairs and TeX variants (1000 units/em)."""
# SPDX-License-Identifier: GPL-3.0-or-later
import argparse
import hashlib
import json
from pathlib import Path

import pathops
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

from dinish_large import fit, record
from dinish_symbols import compact_set, map_points, path_for, restore_weight

ALTERNATES = Path(__file__).resolve().parents[1] / 'vendor/dinish/alternates.json'
LETE_063 = '8e6f7468e12c19668943e71353f8ae0769682547146f11f3471da6f5f9db68b6'
LETE_BOLD_063 = 'd3508042b151731abb533ee33befbe2025e103aa23bdd70c37e0a7e7818f6851'
STIX_212 = '95bc2729e41faf93b0bcae9e96c4dc4da45855067fd0581e621e30734fe8d90b'

# TeX variant slot -> source, glyph name, advance, ink width and height.
# The first five paths are reference shapes for the compact C pairs.
# The other heights are even so both edges land on the final em grid.
REFERENCE = {
    '∖': ('lete', 'smallsetminus', 428, 378, 318),  # ss05
    '⊈': ('lete', 'nsubseteqq', 699, 597, 970),
    '⊉': ('lete', 'nsupseteqq', 699, 597, 970),
    '⌣': ('stix', 'uni2323.var', 650, 552, 240),  # ss12
    '⌢': ('stix', 'uni2322.var', 650, 552, 240),
    '∣': ('lete', 'shortmid', 182, 66, 460),  # ss05
    '∥': ('lete', 'shortparallel', 337, 265, 460),
    '∤': ('lete', 'nshortmid', 334, 266, 460),
    '∦': ('lete', 'nshortparallel', 552, 482, 460),
    '△': ('lete', 'vartriangle', 664, 605, 524),
    '▽': ('lete', 'triangledown', 664, 605, 524),
    '⪇': ('lete', 'nleqslant', 573, 471, 800),  # ss04
    '⪈': ('lete', 'ngeqslant', 573, 471, 800),
    '≰': ('lete', 'nleqq', 573, 471, 916),
    '≱': ('lete', 'ngeqq', 573, 471, 916),
    '∼': ('bold', 'sim', 572, 486, 218),
    '≈': ('bold', 'approx', 573, 487, 438),
    '∝': ('stix', 'uni221D.var', 580, 498, 344),  # ss12
}


def outline(font, name):
    glyphs = font.getGlyphSet()
    path = pathops.Path()
    glyphs[name].draw(path.getPen(glyphs))
    return path


def extract_alternates(lete, bold, stix):
    fonts = {'lete': lete, 'bold': bold, 'stix': stix}
    paths = {}
    for ch, (font, name, advance, width, height) in REFERENCE.items():
        shape = fit(outline(fonts[font], name), advance / 2, 278, width, height)
        paths[ch] = record(shape, advance)[3]['p']
    return paths


def dinish_forms(source, axis):
    # The h-bar uses exactly the lowercase italic instance. Merge the
    # crossing stroke and stem so the intersection stays filled in SVG.
    italic = instantiateVariableFont(source, {'wdth': 90, 'wght': 490, 'slnt': -10})
    name = italic.getBestCmap()[ord('ħ')]
    scale = 1000 / italic['head'].unitsPerEm
    hbar = pathops.simplify(outline(italic, name).transform(scale, 0, 0, scale, 0, 0))
    advance = round(italic['hmtx'][name][0] * scale)
    # Fit the rectangular punctuation dot to the round product dot's
    # advance and retain its aspect ratio.
    upright = instantiateVariableFont(source, {'wdth': 95, 'wght': 490, 'slnt': 0})
    dot = outline(upright, upright.getBestCmap()[ord('·')])
    left, bottom, right, top = dot.bounds
    dot = fit(dot, 111, axis, 128, 128 * (top - bottom) / (right - left))
    return {ord('ℏ'): record(hbar, advance), ord('⋅'): record(dot, 222)}


def resize(shape, advance, width, height, weight, center):
    left, bottom, right, top = shape.bounds
    sx = (width - weight) / (right - left)
    sy = (height - weight) / (top - bottom)
    ink = restore_weight(shape.transform(sx, 0, 0, sy, 0, 0), weight)
    left, bottom, right, top = ink.bounds
    return ink.transform(1, 0, 0, 1, (advance - left - right) / 2, center - (bottom + top) / 2)


def diagonal(shape, alternate, axis):
    advance, width, height = (296, 250, 222) if alternate else (279, 206, 468)
    left, bottom, right, top = shape.bounds
    # Keep each horizontal end 65 units wide as the slope changes.
    def move(x, y):
        if x < (left + right) / 2:
            x = (advance - width) / 2 + (0 if x == left else 65)
        else:
            x = (advance + width) / 2 - (0 if x == right else 65)
        return x, axis + (-height / 2 if y < (bottom + top) / 2 else height / 2)

    return map_points(shape, move), advance


def relation(ch, shape, alternate, axis):
    # Align the cup and its lowest rule. Centering the whole outline
    # would move the cup up when the negation stroke extends farther down.
    if ch in '⊈⊉':
        if alternate:
            return resize(shape, 515, 449, 684, 13, axis)
        top, bottom = 638, -84
    elif ch in '⊊⊋':
        top, bottom = (722, 0) if alternate else (644, -78)
        if not alternate:
            # Extend the short slash along its slope for text sizes.
            shape = map_points(shape, lambda x, y: (x - 22, y - 42) if y < -100 else (x, y))
    else:
        top, bottom = (754, -28) if alternate else (676, -106)
    height = 555 if ch in '⫋⫌' else 500
    return compact_set(shape, axis, top, bottom, height)


def compact_pairs(data, noto):
    axis = round(data['axis'] * 1000)
    alternates = {ch: path_for(p) for ch, p in json.loads(ALTERNATES.read_text('utf-8')).items()}
    # Noto supplies the longer or vertical negations and the slashed-zero
    # empty set through variation selector 1.
    names = {code: name for table in noto['cmap'].tables if table.format == 14
             for code, name in table.uvsDict.get(0xFE00, [])}
    for ch in '⊊⊋⫋⫌≨≩∅':
        alternates[ch] = outline(noto, names[ord(ch)])

    normal, variants = {}, {}
    pairs = '∖⊈⊉⊊⊋⫋⫌⌣⌢'
    for ch in pairs:
        for alternate, slots in ((False, normal), (True, variants)):
            source = alternates[ch] if alternate else path_for(data['symbols'][ch])
            if ch == '∖':
                shape, advance = diagonal(source, alternate, axis)
            elif ch in '⌣⌢':
                advance, width, height, weight, offset = (
                    (386, 322, 145, 15, 11) if alternate else (520, 454, 151, 11, 30))
                center = axis + (-offset if ch == '⌣' else offset)
                shape = resize(source, advance, width, height, weight, center)
            else:
                advance = 515
                shape = relation(ch, source, alternate, axis)
            if not 0 < shape.bounds[0] < shape.bounds[2] < advance or len(shape) != len(source):
                raise ValueError(f'Check compact outline and counters for {ch}, alternate={alternate}')
            slots[ord(ch)] = record(shape, advance)
    with TTFont(ALTERNATES.with_name('DINish-Variable.ttf')) as dinish:
        variants.update(dinish_forms(dinish, axis))
    for ch, shape in alternates.items():
        if ch in pairs:
            continue
        if ch in '≨≩':
            # The two FE00 forms have different vertical offsets in the
            # source. Align both angle tops to their base forms.
            base = noto.getBestCmap()[ord(ch)]
            dy = outline(noto, base).bounds[3] - shape.bounds[3]
            shape = shape.transform(1, 0, 0, 1, 0, dy)
            advance = noto['hmtx'][base][0]
        elif ch == '∅':
            # Scale the native alternate uniformly about half cap height.
            # The ordinary empty set retains its round outline in DNO.
            left, bottom, right, top = shape.bounds
            width = 730 * (right - left) / (top - bottom)
            advance = round(width) + 90
            # Merge the crossing stroke before converting to CFF.
            shape = pathops.simplify(fit(shape, advance / 2, 345, width, 730))
        else:
            advance = REFERENCE[ch][2]
        variants[ord(ch)] = record(shape, advance)
    # An ordinary prime already sits at cap height. Use Noto's lower ssty1
    # outlines when MathJax will raise the mark as a superscript. Compensate
    # for MathJax's 70.7% script size versus Noto's 60%.
    scale = noto['MATH'].table.MathConstants.ScriptPercentScaleDown / 100 / 0.707
    for ch in '′″‴⁗‵‶‷':
        name = noto.getBestCmap()[ord(ch)] + '.ssty1'
        shape = outline(noto, name)
        # MathJax already leaves 0.033 em before the script. Another 10
        # script units bring the left bearing to 0.040 em at text size.
        shape = shape.transform(scale, 0, 0, scale, 10 - shape.bounds[0] * scale, 0)
        variants[ord(ch)] = record(shape, round(shape.bounds[2]) + 10)
    return normal, variants


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Refresh the Lete and STIX Two source outlines.')
    parser.add_argument('lete', type=Path, help='LeteSansMath.otf 0.63')
    parser.add_argument('bold', type=Path, help='LeteSansMath-Bold.otf 0.63')
    parser.add_argument('stix', type=Path, help='STIXTwoMath-Regular.otf 2.12 b168')
    args = parser.parse_args()
    for path, expected in ((args.lete, LETE_063), (args.bold, LETE_BOLD_063), (args.stix, STIX_212)):
        if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
            parser.error(f'Unexpected source {path}. Check the version in vendor/dinish/SOURCE.md')
    with TTFont(args.lete) as lete, TTFont(args.bold) as bold, TTFont(args.stix) as stix:
        paths = extract_alternates(lete, bold, stix)
    ALTERNATES.write_text(json.dumps(paths, indent=2, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n')
