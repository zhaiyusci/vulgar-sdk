"""Generate CHTML WOFF2 outlines from the exact SVG paths and metrics (OFL-1.1)."""
import json
from pathlib import Path
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.svgLib.path import parse_path

root = Path(__file__).resolve().parents[1] / 'vendor' / 'lete'
data = json.loads((root / 'glyphs.json').read_text(encoding='utf-8'))
for variant, chars in data['chars'].items():
    letter = data['letters'][variant]
    family = 'Tormulaext Lete ' + letter
    fb = FontBuilder(1000, isTTF=False)
    cmap = {int(code): 'u' + format(int(code), 'X') for code in chars}
    order = ['.notdef', *cmap.values()]
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(cmap)
    outlines, metrics = {}, {}
    pen = T2CharStringPen(0, None)
    outlines['.notdef'] = pen.getCharString()
    metrics['.notdef'] = (0, 0)
    for code, record in chars.items():
        name = cmap[int(code)]
        width = round(record[2] * 1000)
        pen = T2CharStringPen(width, None)
        svg = record[3].get('p', '') if len(record) > 3 else ''
        if svg:
            parse_path('M' + svg + 'Z', pen)
        outlines[name] = pen.getCharString()
        metrics[name] = (width, 0)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=4500, descent=-3000)
    fb.setupNameTable({'familyName': family, 'styleName': 'Regular', 'psName': family.replace(' ', '-'),
                       'licenseDescription': 'SIL Open Font License 1.1; derived from Lete Sans Math.'})
    fb.setupOS2(sTypoAscender=4500, sTypoDescender=-3000, usWinAscent=4500, usWinDescent=3000)
    fb.setupPost()
    fb.setupCFF(family.replace(' ', '-'), {'FullName': family, 'FamilyName': family, 'Weight': 'Regular'}, outlines, {})
    fb.font['head'].created = fb.font['head'].modified = 3800000000
    fb.font.recalcTimestamp = False
    fb.font.flavor = 'woff2'
    fb.save(root / 'runtime' / 'chtml' / 'woff2' / (letter + '.woff2'))
print('Generated', len(data['chars']), 'Lete WOFF2 font tables.')
