"""Build compact operator outlines from DINish and Noto Sans Math (1000 units/em)."""
# SPDX-License-Identifier: GPL-3.0-or-later
import pathops
from fontTools.pens.roundingPen import RoundingPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.svgLib.path import parse_path


def path_for(outline):
    path = pathops.Path()
    parse_path('M' + outline + 'Z', path.getPen())
    return path


def map_points(path, transform):
    result = pathops.Path()
    pen = result.getPen()
    for method, points in path.segments:
        getattr(pen, method)(*(transform(x, y) for x, y in points))
    return result


def union(a, b):
    return pathops.op(a, b, pathops.PathOp.UNION)


def restore_weight(shape, amount):
    edge = pathops.Path(shape)
    edge.stroke(amount, pathops.LineCap.BUTT_CAP, pathops.LineJoin.MITER_JOIN, 2)
    return union(shape, edge)


def compact_set(shape, axis, top, bottom, height):
    # The body and rules determine the alignment. A negation stroke can
    # extend beyond both edges without shifting the rest of the symbol.
    left, _, right, _ = shape.bounds
    sx, sy = (449 - 5) / (right - left), (height - 5) / (top - bottom)
    dx, dy = (515 - sx * (left + right)) / 2, axis - sy * (bottom + top) / 2
    return restore_weight(shape.transform(sx, 0, 0, sy, dx, dy), 5)


def shrink_frame(path, center, target, original_size, size, stroke):
    # Shrink about the stroke centerline. Restore the lost weight on both
    # sides of each edge, including the cross inside the circle or square.
    scale = (size - stroke) / (original_size - stroke)
    dx, dy = (dest - src * scale for src, dest in zip(center, target))
    small = path.transform(scale, 0, 0, scale, dx, dy)
    edge = pathops.Path(small)
    edge.stroke(stroke * (1 - scale), pathops.LineCap.BUTT_CAP, pathops.LineJoin.MITER_JOIN, 4)
    return union(small, edge)


def symbol_glyphs(data, upright):
    noto = {ch: path_for(outline) for ch, outline in data['symbols'].items()}
    din = {chr(code): path_for(record[3]['p']) for slots, record in upright
           for variant, code in slots if variant == 'normal' and chr(code) in '±=<>'}
    glyphs = {}

    def add(ch, path, width):
        pen = SVGPathPen(None, ntos=lambda x: f'{x:g}')
        path.draw(RoundingPen(pen))
        outline = pen.getCommands().removeprefix('M').removesuffix('Z')
        _, bottom, _, top = path.bounds
        glyphs[ord(ch)] = [round(top) / 1000, -round(bottom) / 1000, width / 1000, {'p': outline}]

    # Mirror around the DINish plus (y=276), keeping its crossbar fixed.
    add('∓', din['±'].transform(1, 0, 0, -1, 0, 552), 497)
    # Retain the slant and thickness of Noto's negation stroke. Its four
    # ends lie beyond the two bars. Center it over the narrower DINish =.
    ends = [(x, y) for x, y in noto['≠'].points if y > 500 or y < 50]
    if len(ends) != 4:
        raise ValueError('Check the negation stroke in the Noto source')
    slash = pathops.Path()
    slash.moveTo(*ends[0])
    for end in ends[1:]:
        slash.lineTo(*end)
    slash.close()
    add('≠', union(din['='], slash.transform(1, 0, 0, 1, -37.5, -2)), 497)
    # Leave a 50-unit gap between the DINish angle and the lower rule.
    rule = min(din['='].contours, key=lambda part: part.bounds[1])
    for ch, angle in zip('≤≥', '<>'):
        add(ch, union(din[angle].transform(1, 0, 0, 1, 0, 66),
                      rule.transform(1, 0, 0, 1, 0, -122)), 497)

    for ch in '⊕⊖⊗⊘⊙⊛⊝':
        add(ch, shrink_frame(noto[ch], (418, 278), (297, 278), 734, 530, 72), 594)
    # Preserve the smaller ring's own stroke. Shrinking both rings together
    # leaves a 70-unit hole which can close at ordinary text sizes.
    outer, inside, core, counter = noto['⊚'].contours
    outer.addPath(inside)
    core.addPath(counter)
    ring = shrink_frame(outer, (418, 278), (297, 278), 734, 530, 72)
    ring.addPath(shrink_frame(core, (418.5, 278.5), (297, 278), 251, 222, 58))
    add('⊚', ring, 594)
    for ch in '⊞⊟⊠⊡':
        add(ch, shrink_frame(noto[ch], (378, 275), (282, 278), 654, 500, 71), 564)

    # The empty set sits at cap mid-height. Trim the diagonal's end caps
    # before restoring the stroke so it projects just one unit on each side.
    projections = [x + y for x, y in noto['∅'].points]
    tips = {min(projections): 6, max(projections): -6}

    def trim_tip(x, y):
        offset = tips.get(x + y, 0)
        return x + offset, y + offset

    empty = map_points(noto['∅'], trim_tip)
    add('∅', shrink_frame(empty, (419, 357), (298, 345), 734, 530, 72), 596)

    # Shift both stems inward without thinning them or lowering the arch.
    def move_stem(x, y):
        return 300 + (1 if x > 342 else -1) * max(0, abs(x - 342) - 32), y

    for ch in '∩∪':
        add(ch, map_points(noto[ch], move_stem), 600)
    for ch in '∧∨∈∉∋∌':
        left, _, right, _ = noto[ch].bounds
        scale = 520 / (right - left)
        add(ch, noto[ch].transform(scale, 0, 0, 1, 40 - left * scale, 0), 600)

    # Match the C forms of ⊈, ⊊ and ⫋. Without a lower rule the original
    # cup alone spans 582 of the 722 units in ⊆, or 404 after fitting.
    axis = round(data['axis'] * 1000)
    for chars, top, bottom, height in (
        ('⊂', 570, -12, 404), ('⊃⊄', 569, -13, 404), ('⊅', 568, -14, 404),
        ('⊆⊇', 638, -84, 500), ('⫅⫆', 676, -106, 555),
    ):
        for ch in chars:
            add(ch, compact_set(noto[ch], axis, top, bottom, height), 515)

    # MathJax only recenters some occurrences in expressions like |x|=y.
    # Center the base bars on the axis and leave larger origins unchanged.
    # Trim 90 units from both bearings at every size and on the extenders.
    for key, (h, d, w, options) in data['bars'].items():
        ch = chr(int(key))
        dy = round(1000 * (data['axis'] - (h - d) / 2)) if ch in '|‖' else 0
        add(ch, path_for(options['p']).transform(1, 0, 0, 1, -90, dy), round(w * 1000) - 180)
    return glyphs
