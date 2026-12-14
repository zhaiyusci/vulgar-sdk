"""Lowercase companions to the Noto Sans Math 3.000 ss01 capitals.

Outline data adapted from Noto Sans Math, Copyright 2022 The Noto Project
Authors. Distributed under the SIL Open Font License 1.1 (vendor/noto/OFL.txt).
"""
# SPDX-License-Identifier: OFL-1.1
import pathops
from fontTools.svgLib.path import parse_path


# Quadratic outlines in 1000 units/em. Work upright, then restore the slope
# of H (99 units in 511). Keep the nib cuts at 45 degrees after shearing.
SLOPE = 99 / 511


def part(d, x=0):
    path = pathops.Path()
    parse_path(d, path.getPen())
    return path.transform(1, 0, 0, 1, x, 0)


# The diagonal head and flared foot follow the right stem of U. A long
# ascender can instead carry the curved flag from the top right of H.
FOOT = ('V172 Q82 99 85 80 Q88 58 106 58 Q138 58 192 72 L181 41 '
        'Q145 22 107 6 Q69 -10 53 -10 Q32 -10 18 7 Q5 22 2 44 Q0 60 0 117 Z')
HEAD = 'M0 168 V386 L76 480 L82 475 '
TALL = 'M0 168 V627 L76 721 L82 716 '
FLAG = ('M0 168 V475 Q0 536 13 571 Q26 606 55 646 Q82 683 108 702 '
        'Q134 721 170 721 Q194 721 212 718 L158 651 Q143 653 126 653 '
        'Q102 653 93 643 Q86 635 84 620 Q82 605 82 554 ')
# Reverse the gesture of the foot to start a short downstroke.
ENTRY = ('M0 168 V318 Q0 377 -5 391 Q-10 408 -27 408 Q-55 408 -109 394 '
         'L-98 425 Q-71 444 -35 460 Q1 476 25 476 Q58 476 70 450 '
         'Q82 424 82 367 ')
BASE = 'V80 L6 -10 L0 -6 Z'
# The flat exit of G. A shorter sweep lets f and j sit closer to the
# preceding letter while keeping the full outline inside the SVG box.
TAIL = ('V14 Q82 -51 57 -99 Q32 -147 -9 -182 Q-53 -220 -122 -220 '
        'Q-153 -220 -182 -217 L-128 -150 Q-107 -152 -81 -152 '
        'Q-26 -152 -12 -133 Q0 -116 0 -56 Z')
SHORT_TAIL = ('V-8 Q82 -87 42 -144 Q-13 -220 -85 -220 Q-103 -220 -119 -217 '
              'L-65 -150 Q-14 -153 -6 -129 Q0 -111 0 -71 Z')
DOT = 'M-13 613 L42 681 L97 620 L42 552 Z'

# a, d, g, q share a bowl. The inside turns sharply at the upper left,
# as in O. The lower curve meets the stem along the diagonal of U.
ROUND = ('M319 142 Q274 81 224 39 Q166 -10 112 -10 Q54 -10 24 38 '
         'Q-5 84 -5 166 Q-5 279 60 370 Q135 476 257 476 Q313 476 373 438 '
         'L354 364 Q280 421 212 421 Q142 421 123 397 Q103 372 90 321 '
         'Q77 270 77 215 Q77 60 157 60 Q218 60 319 193 Z')
# b and p have a steeper shoulder and a wider curve at the baseline.
BELLY = ('M65 336 Q115 398 169 437 Q223 476 274 476 Q341 476 371 426 '
         'Q400 378 400 295 Q400 171 327 80 Q251 -10 135 -10 '
         'Q54 -10 0 28 V112 Q73 46 163 46 Q237 46 260 70 Q284 95 301 153 '
         'Q318 211 318 262 Q318 406 234 406 Q164 406 65 280 Z')
ARCH = ('M65 337 Q117 400 177 439 Q234 476 291 476 Q350 476 374 432 '
        'Q391 401 391 331 V168 H309 V296 Q309 356 295 382 Q281 408 245 408 '
        'Q179 408 65 285 Z')
TROUGH = ('M0 191 V333 H82 V173 Q82 113 96 87 Q110 61 146 61 Q212 61 326 184 '
          'V132 Q274 69 214 30 Q157 -7 100 -7 Q41 -7 17 37 Q0 68 0 138 Z')


def letters():
    """Map letters to (top accent x, contours...) before applying the slope."""
    return {
        'a': (221, part(ROUND), part(HEAD + FOOT, 306)),
        'b': (111, part(TALL + 'V28 H0 Z'), part(BELLY)),
        'c': (218, part(
            'M359 124 L373 105 Q320 48 265 19 Q210 -10 154 -10 '
            'Q68 -10 30 43 Q-8 96 -8 181 Q-8 295 63 384 Q137 476 247 476 '
            'Q340 476 384 414 L317 332 L306 341 L327 377 Q275 421 203 421 '
            'Q143 421 122 395 Q101 369 87 322 Q73 275 73 222 Q73 52 201 52 '
            'Q268 52 359 124 Z')),
        'd': (347, part(ROUND), part(TALL + FOOT, 306)),
        'e': (219, part(
            'M78 182 Q89 51 204 51 Q275 51 371 130 L384 110 Q277 -10 159 -10 '
            'Q-6 -10 -6 182 Q-6 305 72 392 Q147 476 254 476 Q372 476 372 388 '
            'Q372 322 299 270 Q219 213 78 182 Z '
            'M76 216 Q190 245 249 287 Q297 322 297 365 Q297 423 215 423 '
            'Q147 423 123 394 Q101 366 88 314 Q76 267 76 216 Z')),
        'f': (128, part(FLAG + SHORT_TAIL),
              part('M-111 407 L-70 458 H205 L170 414 Z')),
        'g': (221, part(ROUND), part(HEAD + TAIL, 306)),
        'h': (41, part(TALL + BASE), part(ARCH), part('M0 190 H82 ' + FOOT, 309)),
        'i': (42, part(ENTRY + FOOT), part(DOT)),
        'j': (42, part(ENTRY + SHORT_TAIL), part(DOT)),
        'k': (41, part(TALL + BASE), part(
            'M55 215 L229 408 Q290 476 349 476 Q384 476 412 473 L355 403 '
            'Q323 407 296 407 Q274 407 254 385 L151 269 Q228 143 276 84 '
            'Q296 59 321 59 Q346 59 393 73 L383 42 Q319 -10 278 -10 '
            'Q239 -10 203 34 Q169 76 96 208 L55 161 Z')),
        'l': (120, part(FLAG + FOOT)),
        'm': (358, part(ENTRY + BASE), part(ARCH), part('M0 190 H82 ' + BASE, 309),
              part(ARCH, 309), part('M0 190 H82 ' + FOOT, 618)),
        'n': (206, part(ENTRY + BASE), part(ARCH), part('M0 190 H82 ' + FOOT, 309)),
        'o': (209, part(
            'M189 -10 Q-9 -10 -9 194 Q-9 311 65 399 Q131 476 229 476 '
            'Q427 476 427 272 Q427 155 353 67 Q287 -10 189 -10 Z '
            'M213 46 Q288 46 307 68 Q345 116 345 241 Q345 420 205 420 '
            'Q130 420 111 398 Q73 350 73 225 Q73 46 213 46 Z')),
        'p': (177, part(ENTRY + 'V-130 L6 -224 L0 -219 Z'), part(BELLY)),
        'q': (221, part(ROUND), part(HEAD + 'V-130 L6 -224 L0 -219 Z', 306)),
        'r': (192, part(ENTRY + BASE), part(
            'M66 302 Q127 400 167 438 Q207 476 248 476 Q288 476 327 446 '
            'L274 374 Q243 400 202 400 Q159 400 66 243 Z')),
        's': (162, part(
            'M-9 58 L44 124 Q83 46 176 46 Q227 46 251 74 Q265 91 265 113 '
            'Q265 159 162 206 Q21 270 21 347 Q21 396 70 438 Q115 476 191 476 '
            'Q280 476 326 414 L273 349 Q236 420 147 420 Q86 420 86 372 '
            'Q86 330 182 287 Q331 221 331 140 Q331 83 274 34 Q222 -10 135 -10 '
            'Q35 -10 -9 58 Z')),
        't': (42, part('M0 168 V507 L76 601 L82 596 ' + FOOT),
              part('M-94 407 L-52 458 H228 L192 414 Z')),
        'u': (160, part(ENTRY + 'V190 H0 Z'), part(TROUGH), part(HEAD + FOOT, 309)),
        'v': (179, part(
            'M-93 395 L-82 425 Q-11 476 37 476 Q75 476 92 434 '
            'Q132 330 194 108 Q260 250 272 312 Q289 398 214 421 L266 485 '
            'Q344 466 344 389 Q344 343 300 237 Q256 131 200 42 L158 -10 L150 -7 '
            'Q92 194 31 373 Q19 408 -7 408 Q-41 408 -93 395 Z')),
        'w': (288, part(
            'M-93 395 L-82 425 Q-11 476 37 476 Q80 476 93 417 L161 111 '
            'L284 419 L328 474 L336 471 L433 112 Q489 229 515 315 '
            'Q535 395 460 421 L512 485 Q589 465 589 389 Q589 335 543 230 '
            'Q497 125 438 42 L396 -10 L388 -7 L291 325 L173 42 L131 -10 '
            'L123 -7 L35 369 Q25 408 -7 408 Q-41 408 -93 395 Z')),
        'x': (215, part(
            'M-33 -7 L22 61 Q47 58 79 58 Q97 58 111 78 L210 229 L131 381 '
            'Q117 408 94 408 Q67 408 14 395 L24 426 Q84 476 132 476 Q180 476 206 421 '
            'L265 303 L334 408 Q378 476 434 476 Q464 476 494 473 L439 405 '
            'Q414 408 382 408 Q364 408 350 388 L282 284 L384 85 Q398 58 421 58 '
            'Q448 58 501 71 L491 40 Q431 -10 383 -10 Q335 -10 309 45 '
            'L227 210 L127 58 Q83 -10 27 -10 Q-3 -10 -33 -7 Z')),
        'y': (160, part(ENTRY + 'V190 H0 Z'), part(TROUGH), part(HEAD + TAIL, 309)),
        'z': (211, part(
            'M-18 10 Q174 198 291 408 Q261 404 220 404 Q194 404 148 407 '
            'Q110 410 84 410 Q28 410 -12 385 L-25 402 Q37 476 126 476 '
            'Q155 476 206 473 Q257 470 280 470 Q332 470 386 478 L396 465 '
            'Q264 239 91 73 Q126 83 157 83 Q186 83 249 70 Q312 57 335 57 '
            'Q385 57 430 107 L445 92 Q385 -10 299 -10 Q273 -10 206 5 '
            'Q139 20 102 20 Q51 20 -7 -4 Z')),
    }


def lowercase():
    # Reserve the right overhang for italic correction. In a string of
    # letters MathJax advances to the next stem without this extra space.
    overhangs = {'f': 66, 'l': 82}
    for letter, (anchor, outline, *parts) in letters().items():
        for piece in parts:
            outline = pathops.op(outline, piece, pathops.PathOp.UNION, clockwise=True)
        ink = pathops.simplify(outline, clockwise=True).transform(1, 0, SLOPE, 1, 0, 0)
        left, _, right, height = ink.bounds
        shift = 32 - round(left)
        correction = overhangs.get(letter, 0)
        advance = round(right) + shift + 32 - correction
        yield (letter, ink.transform(1, 0, 0, 1, shift, 0), advance, correction,
               round(anchor + SLOPE * height) + shift)
