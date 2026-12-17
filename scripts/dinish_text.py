"""Supply DINish textcomp symbols and refresh their external outline cache."""
# SPDX-License-Identifier: GPL-3.0-or-later
import argparse
import hashlib
import json
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.recordingPen import DecomposingRecordingPen, RecordingPen
from fontTools.pens.roundingPen import RoundingPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

CACHE = Path(__file__).resolve().parents[1] / 'vendor/dinish/text.json'
DINISH = '˝¦¤–¡ƒ½¼¹ªº¿¾³™²'
EXTERNAL = {
    'noto': ('℗₡⁒₫℮˵₲‽⸘₤⁅₦№‱₱℞※⁆℠˷₩', '9cb49a54e520423033f9727be2e53e4805a60656deb09c219740d8e5f3e033ac'),
    'stix': ('⚮〈⚭〉', '95bc2729e41faf93b0bcae9e96c4dc4da45855067fd0581e621e30734fe8d90b'),
    'lato': ('฿', '6f6940be0835c3ddec9199e5fc42be4cbc61ebcfd58c623fdf719366253f1780'),
}


def glyph_record(glyphs, name, sx, sy, reflect=False):
    glyph = glyphs[name]
    width = round(glyph.width * sx)
    source = DecomposingRecordingPen(glyphs)
    glyph.draw(source)
    drawing = RecordingPen()
    matrix = (-sx, 0, 0, sy, width, 0) if reflect else (sx, 0, 0, sy, 0, 0)
    source.replay(TransformPen(RoundingPen(drawing), matrix))
    bounds, path = BoundsPen(None), SVGPathPen(None, ntos=lambda x: f'{x:g}')
    drawing.replay(bounds)
    drawing.replay(path)
    _, bottom, _, top = bounds.bounds
    data = {'p': path.getCommands().removeprefix('M').removesuffix('Z')}
    return [round(top) / 1000, -round(bottom) / 1000, width / 1000, data]


def text_glyphs(source):
    """Return the visible characters. U+200C is a zero-width non-joiner."""
    font = instantiateVariableFont(source, {'wdth': 95, 'wght': 490, 'slnt': 0})
    cmap, glyphs = font.getBestCmap(), font.getGlyphSet()
    scale = 1000 / font['head'].unitsPerEm
    slots = {ord(ch): glyph_record(glyphs, cmap[ord(ch)], scale, scale) for ch in DINISH}
    slots[ord('🄯')] = glyph_record(glyphs, cmap[ord('©')], scale, scale, reflect=True)
    extra = json.loads(CACHE.read_text(encoding='utf-8'))
    if set(extra) != {ch for chars, _ in EXTERNAL.values() for ch in chars}:
        raise ValueError('Refresh DINish textcomp outlines with scripts/dinish_text.py')
    slots.update((ord(ch), record) for ch, record in extra.items())
    return slots


def extract(font, family, characters):
    glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
    em = 1000 / font['head'].unitsPerEm
    # Match DINish capitals while retaining the circles and the original
    # proportions of the STIX Two bracket pair and interlocking rings.
    height = em if family == 'stix' else 690 / font['OS/2'].sCapHeight
    data = {}
    for ch in characters:
        width = height if family == 'stix' or ch in '℗※' else em * 0.89
        data[ch] = glyph_record(glyphs, cmap[ord(ch)], width, height)
    return data


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('noto', type=Path, help='NotoSans-Regular.ttf 2.005')
    parser.add_argument('stix', type=Path, help='STIXTwoMath-Regular.otf 2.12 b168')
    parser.add_argument('lato', type=Path, help='Lato-Regular.ttf 2.015')
    args = parser.parse_args()
    records = {}
    for family, (characters, expected) in EXTERNAL.items():
        file = getattr(args, family)
        if hashlib.sha256(file.read_bytes()).hexdigest() != expected:
            parser.error(f'Unexpected source {file}. Check the version in vendor/dinish/SOURCE.md')
        with TTFont(file) as font:
            records.update(extract(font, family, characters))
    CACHE.write_text(json.dumps(records, indent=2, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n')
