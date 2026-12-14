"""Extract Lete Chancery capitals and Playwrite NZ lowercase for MathJax."""

import argparse
import hashlib
import json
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


def capitals(font):
    glyphs = font.getGlyphSet()
    info = font['MATH'].table.MathGlyphInfo
    corrections = info.MathItalicsCorrectionInfo
    accents = info.MathTopAccentAttachment
    italic = dict(zip(corrections.Coverage.glyphs, corrections.ItalicsCorrection))
    accent = dict(zip(accents.TopAccentCoverage.glyphs, accents.TopAccentAttachment))

    def capital(name):
        glyph = glyphs[name]
        pen = SVGPathPen(glyphs)
        glyph.draw(pen)
        # MathJax measures the accent offset relative to the advance centre.
        options = {'sk': (accent[name].Value - glyph.width / 2) / 1000}
        if name in italic:
            options['ic'] = italic[name].Value / 1000
        return record(pen.getCommands(), glyph.width, **options)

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
        data['regular'][letter] = lowercase(outline)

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
        data = capitals(font)
    with TTFont(args.playwrite) as font:
        add_lowercase(data, font)
    output = Path(__file__).resolve().parents[1] / 'vendor/lete/calligraphic.json'
    output.write_text(json.dumps(data, indent=2) + '\n', encoding='utf-8', newline='\n')
