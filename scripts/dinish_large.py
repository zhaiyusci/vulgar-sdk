"""Fit both sizes of Noto's large operators to DINish. Coordinates are in 1000 units/em."""
# SPDX-License-Identifier: GPL-3.0-or-later
import pathops
from fontTools.pens.svgPathPen import SVGPathPen

from dinish_symbols import map_points, path_for, union


def record(shape, width, correction=0):
    pen = SVGPathPen(None, ntos=lambda v: f'{v:.1f}'.removesuffix('.0'))
    shape.draw(pen)
    options = {'p': pen.getCommands().removeprefix('M').removesuffix('Z')}
    if correction:
        options['ic'] = correction / 1000
    _, bottom, _, top = shape.bounds
    return [round(top) / 1000, -round(bottom) / 1000, width / 1000, options]


def fit(shape, cx, cy, width, height):
    left, bottom, right, top = shape.bounds
    sx, sy = width / (right - left), height / (top - bottom)
    return shape.transform(sx, 0, 0, sy, cx - sx * (left + right) / 2, cy - sy * (bottom + top) / 2)


def compact_operator(ch, glyph, display):
    _, _, advance, options = glyph
    shape = path_for(options['p'])
    width = round(advance * 1000)
    target = round(width * (0.76 if ch in '∑∏∐⋀⋁' else 0.80))
    delta = width - target

    # Reduce the 51-unit bearings to 40. Slide the stems toward the
    # center, keeping their thickness, the terminals and the full height.
    def move(x, y):
        if ch in '∏∐':
            return (x - 11 if x < width / 2 else x - delta + 11), y
        if ch in '∑⋀⋁':
            if x < width * 0.30:
                return x - 11, y
            if x > width * 0.80:
                return x - delta + 11, y
            if ch == '∑':
                # The joint is just right of center. Compensate for the
                # steeper diagonal to maintain its apparent weight.
                mid = 0.539 * width
                return mid - 0.54 * delta + (x - mid) * 0.935, y
            return x - delta / 2, y
        # Only compress the span between the vertical stems of the arch.
        edge = 151 if display else 122
        u = max(0, min(1, (x - edge) / (width - 2 * edge)))
        return x - 11 - (delta - 22) * u, y

    if ch in '⨃⨄':
        arch, mark = shape.contours
        shape = map_points(arch, move)
        # Keep the dot round and the added plus square.
        side = (232 if display else 166) if ch == '⨃' else (393 if display else 281)
        shape.addPath(fit(mark, target / 2, 206 if display else 237, side, side))
    else:
        shape = map_points(shape, move)
    return record(shape, target)


def large_times(shape, side, axis):
    # Move the four tips of Noto's square cross inward along its diagonals.
    # Its central junction and the thickness of both strokes stay unchanged.
    left, bottom, right, top = shape.bounds
    cx, cy = (left + right) / 2, (bottom + top) / 2
    shift = (right - left - side) / 2

    def inset(offset):
        if abs(offset) < side / 4:
            return offset
        return offset - shift if offset > 0 else offset + shift

    return map_points(shape, lambda x, y: (side / 2 + 40 + inset(x - cx), axis + inset(y - cy)))


def directed_integral(shape, diameter):
    # The ss02 arrows already follow the correct direction. Fit the oval
    # they follow (443 by 382 units) to the same circle as the plain ∮.
    # The arrowheads extend past the right edge of the oval.
    stem, arc, *counters = shape.contours
    for contour in counters:
        arc.addPath(contour)
    left, _, right, top = arc.bounds
    cx = 40 + diameter / 2
    cy = (stem.bounds[1] + stem.bounds[3]) / 2
    sx, sy = diameter / 443, diameter / 382
    arc = arc.transform(sx, 0, 0, sy, 40 - sx * left, cy + diameter / 2 - sy * top)
    stem = stem.transform(1, 0, 0, 1, cx - 239.5, 0)
    return union(stem, arc), round(80 + sx * (right - left))


def straight_integrals(font, dot):
    """Read the two sizes of Noto's ss02 alternates, including their limit offsets."""
    gsub = font['GSUB'].table
    feature = next(r.Feature for r in gsub.FeatureList.FeatureRecord if r.FeatureTag == 'ss02')
    alternates = {base: alt for i in feature.LookupListIndex
                  for sub in gsub.LookupList.Lookup[i].SubTable for base, alt in sub.mapping.items()}
    math = font['MATH'].table
    variants = math.MathVariants
    sizes = dict(zip(variants.VertGlyphCoverage.glyphs, variants.VertGlyphConstruction))
    italics = math.MathGlyphInfo.MathItalicsCorrectionInfo
    ic = dict(zip(italics.Coverage.glyphs, italics.ItalicsCorrection))
    cmap, glyphs = font.getBestCmap(), font.getGlyphSet()
    forms = {}
    for ch in '∫∬∭⨌∮∯∰∱∲∳':
        # Keep the single contour circular using Noto's circled dot and
        # the straight integral. Noto's own ss02 contour is elliptical.
        base = alternates[cmap[ord('∫' if ch == '∮' else ch)]]
        small, large = sizes[base].MathGlyphVariantRecord
        for display, variant in enumerate((small, large)):
            name = variant.VariantGlyph
            advance = font['hmtx'][name][0]
            correction = ic[name].Value
            shape = pathops.Path()
            glyphs[name].draw(shape.getPen(glyphs))
            diameter, weight = (570, 98) if display else (382, 66)
            if ch == '∮':
                advance = max(advance, diameter + 80)
                cx = advance / 2
                cy = (shape.bounds[1] + shape.bounds[3]) / 2
                # The vertical stem runs from x=197 to 282 in both sizes.
                stem = shape.transform(1, 0, 0, 1, cx - 239.5, 0)
                outer, inner, _ = path_for(dot).contours
                inside = diameter - 2 * weight
                loop = pathops.op(fit(outer, cx, cy, diameter, diameter),
                                  fit(inner, cx, cy, inside, inside), pathops.PathOp.DIFFERENCE)
                shape = union(stem, loop)
            elif ch in '∱∲∳':
                shape, advance = directed_integral(shape, diameter)
            elif ch in '∯∰':
                # Merge the intersecting contours. The triple loop overhangs
                # by 9 units on either side. Reserve both in the full advance.
                shape = pathops.simplify(shape)
                left, _, right, _ = shape.bounds
                shift = max(0, -left)
                advance = round(max(advance, right) + shift)
                shape = shape.transform(1, 0, 0, 1, shift, 0)
            forms[ch, display] = record(shape, advance - correction, correction)
    return forms


def large_glyphs(data, noto):
    slots = {}
    circles = {'⨀': '⊙', '⨁': '⊕', '⨂': '⊗'}
    forms = straight_integrals(noto, data['symbols']['⊙'])
    for display in (False, True):
        for ch, sizes in data['large'].items():
            slot, glyph = sizes[display]
            if ch in circles or ch == '⨉':
                diameter = 1020 if display else 730
                axis = round(data['axis'] * 1000)
                if ch == '⨉':
                    shape = large_times(path_for(glyph[3]['p']), diameter, axis)
                else:
                    source = path_for(data['symbols'][circles[ch]])
                    shape = fit(source, (diameter + 80) / 2, axis, diameter, diameter)
                slots[slot] = record(shape, diameter + 80)
            elif (ch, display) in forms:
                slots[slot] = forms[ch, display]
            else:
                slots[slot] = compact_operator(ch, glyph, display)
    return slots
