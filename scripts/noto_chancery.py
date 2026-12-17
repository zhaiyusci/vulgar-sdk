"""Lowercase companions to the Noto Sans Math 3.000 ss01 capitals.

Outline data adapted from Noto Sans Math, Copyright 2022 The Noto Project
Authors. Distributed under the SIL Open Font License 1.1 (vendor/noto/OFL.txt).
"""
# SPDX-License-Identifier: OFL-1.1
import pathops
from fontTools.svgLib.path import parse_path


# Quadratic outlines in 1000 units/em. Work upright, then restore the slope
# of H (99 units in 511). Keep the nib cuts at 45 degrees after shearing.
# The short arches reach Noto's 536-unit x-height. Raise both edges of the
# pen strokes together, retaining the 82-unit stems and the original feet.
SLOPE = 99 / 511


def part(d, x=0):
    path = pathops.Path()
    parse_path(d, path.getPen())
    return path.transform(1, 0, 0, 1, x, 0)


# The diagonal head and flared foot follow the right stem of U. A long
# ascender can instead carry the curved flag from the top right of H.
FOOT = ('V172 Q82 99 85 80 Q88 58 106 58 Q138 58 192 72 L181 41 '
        'Q145 22 107 6 Q69 -10 53 -10 Q32 -10 18 7 Q5 22 2 44 Q0 60 0 117 Z')
HEAD = 'M0 168 V446 L76 540 L82 535 '
TALL = 'M0 168 V627 L76 721 L82 716 '
FLAG = ('M0 168 V475 Q0 536 13 571 Q26 606 55 646 Q82 683 108 702 '
        'Q134 721 170 721 Q194 721 212 718 L158 651 Q143 653 126 653 '
        'Q102 653 93 643 Q86 635 84 620 Q82 605 82 554 ')
# Reverse the gesture of the foot to start a short downstroke.
ENTRY = ('M0 168 V378 Q0 437 -5 451 Q-10 468 -27 468 Q-55 468 -109 454 '
         'L-98 485 Q-71 504 -35 520 Q1 536 25 536 Q58 536 70 510 '
         'Q82 484 82 427 ')
BASE = 'V80 L6 -10 L0 -6 Z'
# The flat exit of G. A shorter sweep lets f and j sit closer to the
# preceding letter while keeping the full outline inside the SVG box.
TAIL = ('V14 Q82 -51 57 -99 Q32 -147 -9 -182 Q-53 -220 -122 -220 '
        'Q-153 -220 -182 -217 L-128 -150 Q-107 -152 -81 -152 '
        'Q-26 -152 -12 -133 Q0 -116 0 -56 Z')
SHORT_TAIL = ('V-8 Q82 -87 42 -144 Q-13 -220 -85 -220 Q-103 -220 -119 -217 '
              'L-65 -150 Q-14 -153 -6 -129 Q0 -111 0 -71 Z')
DOT = 'M-13 673 L42 741 L97 680 L42 612 Z'

# a, d, g, q share a bowl. The inside turns sharply at the upper left,
# as in O. The lower curve meets the stem along the diagonal of U.
ROUND = ('M319 148 Q274 81 224 39 Q166 -10 112 -10 Q54 -10 24 38 '
         'Q-5 88 -5 188 Q-5 321 60 421 Q135 536 257 536 Q313 536 373 498 '
         'L354 424 Q280 481 212 481 Q142 481 123 457 Q103 431 90 375 '
         'Q77 313 77 245 Q77 60 157 60 Q218 60 319 199 Z')
# b and p have a steeper shoulder and a wider curve at the baseline.
BELLY = ('M65 396 Q115 458 169 497 Q223 536 274 536 Q341 536 371 486 '
         'Q400 434 400 333 Q400 188 327 84 Q251 -10 135 -10 '
         'Q54 -10 0 28 V112 Q73 46 163 46 Q237 46 260 70 Q284 95 301 163 '
         'Q318 233 318 294 Q318 466 234 466 Q164 466 65 340 Z')
ARCH = ('M65 397 Q117 460 177 499 Q234 536 291 536 Q350 536 374 492 '
        'Q391 461 391 391 V168 H309 V356 Q309 416 295 442 Q281 468 245 468 '
        'Q179 468 65 345 Z')
TROUGH = ('M0 191 V333 H82 V173 Q82 113 96 87 Q110 61 146 61 Q212 61 326 184 '
          'V132 Q274 69 214 30 Q157 -7 100 -7 Q41 -7 17 37 Q0 68 0 138 Z')


def letters():
    """Map letters to (advance, top accent x, contours...) before applying the slope."""
    return {
        'a': (556, 221, part(ROUND), part(HEAD + FOOT, 306)),
        'b': (523, 111, part(TALL + 'V28 H0 Z'), part(BELLY)),
        'c': (507, 218, part(
            'M359 134 L373 115 Q320 48 265 19 Q210 -10 154 -10 '
            'Q68 -10 30 43 Q-8 99 -8 203 Q-8 338 63 437 Q137 536 247 536 '
            'Q340 536 384 474 L317 392 L306 401 L327 437 Q275 481 203 481 '
            'Q143 481 122 455 Q101 428 87 373 Q73 317 73 252 Q73 52 201 52 '
            'Q268 52 359 134 Z')),
        'd': (571, 347, part(ROUND), part(TALL + FOOT, 306)),
        'e': (491, 219, part(
            'M78 205 Q89 51 204 51 Q275 51 371 144 L384 124 Q277 -10 159 -10 '
            'Q-6 -10 -6 205 Q-6 347 72 444 Q147 536 254 536 Q372 536 372 448 '
            'Q372 368 299 304 Q219 237 78 205 Z '
            'M76 239 Q190 269 249 322 Q297 365 297 415 Q297 483 215 483 '
            'Q147 483 123 450 Q101 420 88 356 Q76 295 76 239 Z')),
        'f': (510, 128, part(FLAG + SHORT_TAIL),
                   part('M-111 467 L-70 518 H205 L170 474 Z')),
        'g': (524, 221, part(ROUND), part(HEAD + TAIL, 306)),
        'h': (580, 41, part(TALL + BASE), part(ARCH), part('M0 190 H82 ' + FOOT, 309)),
        'i': (314, 42, part(ENTRY + FOOT), part(DOT)),
        'j': (442, 42, part(ENTRY + SHORT_TAIL), part(DOT)),
        'k': (569, 41, part(TALL + BASE), part(
            'M55 241 L229 468 Q290 536 349 536 Q384 536 412 533 L355 463 '
            'Q323 467 296 467 Q274 467 254 445 L151 302 Q228 154 276 84 '
            'Q296 59 321 59 Q346 59 393 73 L383 42 Q319 -10 278 -10 '
            'Q239 -10 203 34 Q169 76 96 234 L55 183 Z')),
        'l': (323, 120, part(FLAG + FOOT)),
        'm': (921, 358, part(ENTRY + BASE), part(ARCH), part('M0 190 H82 ' + BASE, 309),
                   part(ARCH, 309), part('M0 190 H82 ' + FOOT, 618)),
        'n': (612, 206, part(ENTRY + BASE), part(ARCH), part('M0 190 H82 ' + FOOT, 309)),
        'o': (528, 209, part(
            'M189 -10 Q-9 -10 -9 218 Q-9 354 65 452 Q131 536 229 536 '
            'Q427 536 427 304 Q427 170 353 70 Q287 -10 189 -10 Z '
            'M213 46 Q288 46 307 68 Q345 121 345 271 Q345 480 205 480 '
            'Q130 480 111 458 Q73 403 73 251 Q73 46 213 46 Z')),
        'p': (570, 177, part(ENTRY + 'V-130 L6 -224 L0 -219 Z'), part(BELLY)),
        'q': (524, 221, part(ROUND), part(HEAD + 'V-130 L6 -224 L0 -219 Z', 306)),
        'r': (510, 192, part(ENTRY + BASE), part(
            'M66 362 Q127 460 167 498 Q207 536 248 536 Q288 536 327 506 '
            'L274 434 Q243 460 202 460 Q159 460 66 303 Z')),
        's': (468, 162, part(
            'M-9 58 L44 124 Q83 46 176 46 Q227 46 251 74 Q265 91 265 122 '
            'Q265 177 162 235 Q21 312 21 398 Q21 452 70 498 Q115 536 191 536 '
            'Q280 536 326 474 L273 409 Q236 480 147 480 Q86 480 86 420 '
            'Q86 371 182 317 Q331 232 331 146 Q331 83 274 34 Q222 -10 135 -10 '
            'Q35 -10 -9 58 Z')),
        't': (396, 42, part('M0 168 V567 L76 661 L82 656 ' + FOOT),
                   part('M-94 467 L-52 518 H228 L192 474 Z')),
        'u': (612, 160, part(ENTRY + 'V190 H0 Z'), part(TROUGH), part(HEAD + FOOT, 309)),
        'v': (502, 179, part(
            'M-93 455 L-82 485 Q-11 536 37 536 Q75 536 92 494 '
            'Q132 373 194 110 Q260 276 272 352 Q289 458 214 481 L266 545 '
            'Q344 526 344 449 Q344 392 300 265 Q256 139 200 42 L158 -10 L150 -7 '
            'Q92 220 31 433 Q19 468 -7 468 Q-41 468 -93 455 Z')),
        'w': (747, 288, part(
            'M-93 455 L-82 485 Q-11 536 37 536 Q80 536 93 477 L161 111 '
            'L284 479 L328 534 L336 531 L433 112 Q489 252 515 354 '
            'Q535 455 460 481 L512 545 Q589 525 589 449 Q589 382 543 256 '
            'Q497 131 438 42 L396 -10 L388 -7 L291 359 L173 42 L131 -10 '
            'L123 -7 L35 429 Q25 468 -7 468 Q-41 468 -93 455 Z')),
        'x': (684, 215, part(
            'M-33 -7 L22 61 Q47 58 79 58 Q97 58 111 78 L210 259 L131 441 '
            'Q117 468 94 468 Q67 468 14 455 L24 486 Q84 536 132 536 Q180 536 206 481 '
            'L265 344 L334 468 Q378 536 434 536 Q464 536 494 533 L439 465 '
            'Q414 468 382 468 Q364 468 350 448 L282 321 L384 85 Q398 58 421 58 '
            'Q448 58 501 71 L491 40 Q431 -10 383 -10 Q335 -10 309 45 '
            'L227 237 L127 58 Q83 -10 27 -10 Q-3 -10 -33 -7 Z')),
        'y': (580, 160, part(ENTRY + 'V190 H0 Z'), part(TROUGH), part(HEAD + TAIL, 309)),
        'z': (566, 211, part(
            'M-18 10 Q174 222 291 468 Q261 464 220 464 Q194 464 148 467 '
            'Q110 470 84 470 Q28 470 -12 445 L-25 462 Q37 536 126 536 '
            'Q155 536 206 533 Q257 530 280 530 Q332 530 386 538 L396 525 '
            'Q264 268 91 73 Q126 83 157 83 Q186 83 249 70 Q312 57 335 57 '
            'Q385 57 430 107 L445 92 Q385 -10 299 -10 Q273 -10 206 5 '
            'Q139 20 102 20 Q51 20 -7 -4 Z')),
    }


def lowercase():
    # Reserve the right overhang for italic correction. In a string of
    # letters MathJax advances to the next stem without this extra space.
    overhangs = {'f': 66, 'l': 82}
    for letter, (advance, anchor, outline, *parts) in letters().items():
        for piece in parts:
            outline = pathops.op(outline, piece, pathops.PathOp.UNION, clockwise=True)
        ink = pathops.simplify(outline, clockwise=True).transform(1, 0, SLOPE, 1, 0, 0)
        left, _, right, height = ink.bounds
        correction = overhangs.get(letter, 0)
        # Keep the original advances. Taller arches move right with the
        # slope, so balance the side bearings around the new ink bounds.
        shift = round((advance + correction - left - right) / 2)
        yield (letter, ink.transform(1, 0, 0, 1, shift, 0), advance, correction,
               round(anchor + SLOPE * height) + shift)
