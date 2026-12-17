"""Extract Lete operators, Chancery capitals and Playwrite NZ lowercase for MathJax."""

import argparse
import hashlib
import json
from math import ceil
from pathlib import Path
from string import ascii_lowercase, ascii_uppercase

import pathops
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.qu2cuPen import Qu2CuPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path
from fontTools.ttLib import TTFont


LETE_063 = '8e6f7468e12c19668943e71353f8ae0769682547146f11f3471da6f5f9db68b6'
PLAYWRITE_NZ_1004 = 'e819dc4560827792efac118289439163618c27ef619b399f6b31302ef35f4917'
SCALE = 0.90
SIDE_BEARING = 36
BOLD_INCREASE = 24


def record(commands, width, **options):
    # Measure the rounded path actually sent to both MathJax outputs.
    bounds = BoundsPen(None)
    parse_path(commands, bounds)
    _, bottom, _, top = bounds.bounds
    options['p'] = commands.removeprefix('M').removesuffix('Z')
    return [round(top) / 1000, -round(bottom) / 1000, round(width) / 1000, options]


def overhang(glyph):
    pen = BoundsPen(None)
    glyph.draw(pen)
    return max(0, ceil(pen.bounds[2]) - glyph.width)


def operators(font, italic):
    glyphs = font.getGlyphSet()
    cmap = font.getBestCmap()
    variants = font['MATH'].table.MathVariants
    vertical = dict(zip(variants.VertGlyphCoverage.glyphs, variants.VertGlyphConstruction))

    # The conversion stops at sqrt.size5, well before the 3.8 em stem of
    # sqrt.bot can fit. Keep the intervening angled radicals from the font.
    radicals = []
    for item in vertical[cmap[0x221A]].MathGlyphVariantRecord[6:]:
        glyph = glyphs[item.VariantGlyph]
        pen = SVGPathPen(glyphs)
        glyph.draw(pen)
        radicals.append(record(pen.getCommands(), glyph.width))

    integrals = {}
    for char in '∫∬∭∮∯∰∱∲∳⨋⨌⨍⨎⨏⨑⨖':
        small, large = vertical[cmap[ord(char)]].MathGlyphVariantRecord
        integrals[char] = [italic.get(item.VariantGlyph, 0) for item in (small, large)]
    # MathJax can put multiple letters in a single mi and omit italic
    # correction between them. Reserve just the ink outside the advance.
    overhangs = {}
    for code, name in cmap.items():
        if 0x1D400 <= code <= 0x1D7C9 or 0x2100 <= code <= 0x214F:
            if name in italic and (extra := overhang(glyphs[name])):
                overhangs[chr(code)] = extra
    return {'radicals': radicals, 'integrals': integrals, 'overhangs': overhangs}


def capitals(font, italic):
    glyphs = font.getGlyphSet()
    info = font['MATH'].table.MathGlyphInfo
    accents = info.MathTopAccentAttachment
    accent = dict(zip(accents.TopAccentCoverage.glyphs, accents.TopAccentAttachment))

    def capital(name):
        glyph = glyphs[name]
        pen = SVGPathPen(glyphs)
        glyph.draw(pen)
        extra = overhang(glyph)
        width = glyph.width + extra
        correction = max(0, italic.get(name, 0) - extra)
        # MathJax adds 0.75 * ic when positioning an accent.
        options = {'sk': (accent[name].Value - width / 2 - 0.75 * correction) / 1000}
        if correction:
            options['ic'] = correction / 1000
        return record(pen.getCommands(), width, **options)

    return {
        weight: {letter: capital(prefix + letter) for letter in ascii_uppercase}
        for weight, prefix in [('regular', 'mcal'), ('bold', 'mbfcal')]
    }


def lowercase(outline):
    # Fit isolated symbols by their ink bounds, including overhangs on f and j.
    left, _, right, _ = outline.bounds
    transform = (1, 0, 0, 1, SIDE_BEARING - left, 0)
    pen = SVGPathPen(None, ntos=lambda value: str(round(value)))
    outline.draw(TransformPen(Qu2CuPen(pen, 0.25, all_cubic=True), transform))
    return record(pen.getCommands(), right - left + 2 * SIDE_BEARING)


def add_lowercase(data, font):
    glyphs = font.getGlyphSet()
    cmap = font.getBestCmap()
    for letter in ascii_lowercase:
        outline = pathops.Path()
        pen = TransformPen(outline.getPen(glyphSet=glyphs), (SCALE, 0, 0, SCALE, 0, 0))
        glyphs[cmap[ord(letter)]].draw(pen)
        # Overlapping strokes (especially the central stem of m) can leave
        # holes with even-odd fill. Keep the original for bold expansion.
        regular = pathops.Path(outline)
        regular.simplify(clockwise=True)
        data['regular'][letter] = lowercase(regular)

        # Playwrite NZ ends at weight 400. Expand each edge by 12 units
        # and union with the original ink to match Lete's bold stems.
        edge = pathops.Path(outline)
        edge.stroke(BOLD_INCREASE, pathops.LineCap.ROUND_CAP, pathops.LineJoin.ROUND_JOIN, 4)
        edge.convertConicsToQuads(0.2)
        data['bold'][letter] = lowercase(pathops.op(outline, edge, pathops.PathOp.UNION))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('lete', type=Path, help='LeteSansMath.otf, version 0.63')
    parser.add_argument('playwrite', type=Path, help='PlaywriteNZ[wght].ttf, version 1.004')
    args = parser.parse_args()
    for path, digest in [(args.lete, LETE_063), (args.playwrite, PLAYWRITE_NZ_1004)]:
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            parser.error(f'Unexpected font {path}. Check the versions in vendor/lete/SOURCE.md')
    with TTFont(args.lete) as font:
        corrections = font['MATH'].table.MathGlyphInfo.MathItalicsCorrectionInfo
        italic = {name: value.Value for name, value in
                  zip(corrections.Coverage.glyphs, corrections.ItalicsCorrection)}
        data = capitals(font, italic)
        math = operators(font, italic)
    with TTFont(args.playwrite) as font:
        add_lowercase(data, font)
    directory = Path(__file__).resolve().parents[1] / 'vendor/lete'
    for name, records in [('calligraphic', data), ('operators', math)]:
        (directory / (name + '.json')).write_text(
            json.dumps(records, indent=2, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n')
