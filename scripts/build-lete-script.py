"""Build Lete's lowercase script outlines from its weight-independent strokes."""

import json
from pathlib import Path
from string import ascii_lowercase

import pathops
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.qu2cuPen import Qu2CuPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path


SIDE_BEARING = 36
STROKE_WIDTHS = {'regular': 66, 'bold': 90}


def round_stroke(centerline, width):
    outline = pathops.Path()
    parse_path(centerline, outline.getPen())
    outline.stroke(width, pathops.LineCap.ROUND_CAP, pathops.LineJoin.ROUND_JOIN, 4)
    outline.convertConicsToQuads(0.2)
    return outline


def stroke_outline(centerline, width, *, dotted=False):
    if dotted:
        centerline, dot_loop = centerline.rsplit('M', 1)
    outline = round_stroke(centerline, width)
    if dotted:
        dot = round_stroke('M' + dot_loop, width)
        dot.simplify()
        # The pen covers each tiny loop. Discard Skia's inverted inner offset.
        outline.addPath(max(dot.contours, key=lambda contour: abs(contour.area)))
    outline.simplify()

    path = SVGPathPen(None, ntos=lambda value: str(round(value)))
    shift = (1, 0, 0, 1, SIDE_BEARING - outline.bounds[0], 0)
    outline.draw(TransformPen(Qu2CuPen(path, 0.25, all_cubic=True), shift))
    commands = path.getCommands()

    bounds = BoundsPen(None)
    parse_path(commands, bounds)
    _, bottom, right, top = bounds.bounds
    return [
        round(top) / 1000,
        -round(bottom) / 1000,
        round(right + SIDE_BEARING) / 1000,
        {'p': commands.removeprefix('M').removesuffix('Z')},
    ]


def main():
    directory = Path(__file__).resolve().parents[1] / 'vendor' / 'lete'
    strokes = json.loads((directory / 'lowercase-script-strokes.json').read_text(encoding='utf-8'))
    script = {
        weight: {
            letter: stroke_outline(strokes[letter], width, dotted=letter in 'ij')
            for letter in ascii_lowercase
        }
        for weight, width in STROKE_WIDTHS.items()
    }
    output = directory / 'lowercase-script.json'
    output.write_text(json.dumps(script, indent=2) + '\n', encoding='utf-8', newline='\n')


if __name__ == '__main__':
    main()
