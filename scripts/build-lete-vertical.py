"""Extract missing vertical delimiter sizes and one-ended assemblies from Lete."""
# SPDX-License-Identifier: GPL-3.0-or-later
import argparse
import hashlib
import json
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont


LETE_063 = '8e6f7468e12c19668943e71353f8ae0769682547146f11f3471da6f5f9db68b6'


def vertical(font):
    glyphs = font.getGlyphSet()
    codes = {name: code for code, name in font.getBestCmap().items()}
    variants = font['MATH'].table.MathVariants
    data = {}
    for name, construction in zip(variants.VertGlyphCoverage.glyphs, variants.VertGlyphConstruction):
        code = codes[name]
        if code == 0x221A:  # The square root has its own degree and hook handling.
            continue
        entry = {}
        # The converted tables only include the base and the first five larger sizes.
        sizes = []
        for item in construction.MathGlyphVariantRecord[6:]:
            glyph = glyphs[item.VariantGlyph]
            path, bounds = SVGPathPen(glyphs), BoundsPen(glyphs)
            glyph.draw(path)
            glyph.draw(bounds)
            _, bottom, _, top = bounds.bounds
            outline = path.getCommands().removeprefix('M').removesuffix('Z')
            sizes.append([round(top) / 1000, -round(bottom) / 1000, glyph.width / 1000, {'p': outline}])
        if sizes:
            entry['sizes'] = sizes
        assembly = construction.GlyphAssembly
        if assembly and len(assembly.PartRecords) == 2:
            # OpenType lists the bottom part first. Only one part is repeated.
            entry['cap'] = 'top' if assembly.PartRecords[0].PartFlags & 1 else 'bottom'
        if entry:
            data[chr(code)] = entry
    return data


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('lete', type=Path, help='LeteSansMath.otf, version 0.63')
    args = parser.parse_args()
    if hashlib.sha256(args.lete.read_bytes()).hexdigest() != LETE_063:
        parser.error('Unexpected font. Check the version in vendor/lete/SOURCE.md')
    with TTFont(args.lete) as font:
        data = vertical(font)
    output = Path(__file__).resolve().parents[1] / 'vendor/lete/vertical.json'
    output.write_text(json.dumps(data, indent=2, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n')
