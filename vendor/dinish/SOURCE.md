# DINish Math SemiCondensed

The font selector and saved documents use `mathjax-dinish`. The SDK ships
the outlines and metrics for both CHTML and SVG. No system fonts are needed.

## Glyph sources

- [DINish 4.007](https://github.com/playbeing/dinish/releases/tag/v4.007),
  copyright 2021–2024 The DINish Project Authors, SIL OFL 1.1
  ([OFL.txt](https://github.com/playbeing/dinish/blob/v4.007/OFL.txt)).
  The repository stores the unmodified `DINish[slnt,wdth,wght].ttf` from
  `dinish-ttf.zip` as `DINish-Variable.ttf`. Its SHA-256 is
  `8955350d1f3a6b73515dba3ba8d1890be54f68c03ee5afd8f5ee63718faa943a`.
  DINish supplies Latin letters, digits, the period and comma, and the
  eight operators `+ − × ÷ = ± < >`. The width axis is 90 for letters
  and 95 for digits, punctuation and operators. Regular and bold weights
  are 490 and 700. Italic letters use a −10° slant.
  To distinguish `I` from `l` and `1`, the four Latin faces use a capital I
  with two short bars derived from the matching DINish T. Each arm is
  half as long as on the T. Lowercase l keeps its curved foot and the
  digit 1 keeps its angled flag. DNR also includes
  the micro sign `µ` (width 90), per mille sign `‰` (width 95) and a
  single `℃` glyph made from the DINish degree sign and upright C.
  The Greek letter `μ` retains its separate mapping.
- [Lete Sans Math](https://github.com/abccsss/LeteSansMath), copyright
  Chenjing Bu and Daniel Flipo, supplies the Greek outlines and the AMS
  circled S `Ⓢ` at their original scale. For `\boldsymbol`, the adapter
  maps mathematical italic Greek U+1D6E2–U+1D71B to the corresponding
  bold italic glyphs in DNS, including partial differential and nabla.
  Extra space on either side of overhanging letters
  keeps standalone SVGs from clipping the ink. Accent positions stay
  fixed relative to the letter. The SDK's Lete alphabets pair Chancery capitals with
  Playwrite NZ lowercase for `\mathcal` and Script capitals with Playwrite
  US Trad lowercase for `\mathscr`. The Playwrite outlines are copyright
  2023 The Playwrite Project Authors. DINish scales both alphabets and
  their bold forms to 89% width, preserving their heights. The source
  includes Lete's corrected right overhangs, accent positions and merged
  contours on calligraphic e, m and q. Unicode Script and Bold Script
  use the same letters as `\mathscr` and `\mathbfscr`.
  Lete Sans Math 0.63 supplies compact vertical bars and `smallsetminus`
  (ss05), two small triangles, the slanted negations (ss04) and the
  named glyphs `nsubseteqq`, `nsupseteqq`, `nleqq` and `ngeqq`. Its bold
  face supplies `\thicksim` and `\thickapprox`. The SHA-256 of
  `LeteSansMath.otf` is
  `8e6f7468e12c19668943e71353f8ae0769682547146f11f3471da6f5f9db68b6`.
  The SHA-256 of `LeteSansMath-Bold.otf` is
  `d3508042b151731abb533ee33befbe2025e103aa23bdd70c37e0a7e7818f6851`.
- [STIX Two Math 2.12 b168](https://github.com/stipub/stixfonts),
  copyright 2001–2021 The STIX Fonts Project Authors, supplies
  `uni2323.var`, `uni2322.var` and `uni221D.var` (ss12) for the two small
  arcs and the alternate proportional sign, plus `⚮ 〈 ⚭ 〉` for textcomp.
  The SHA-256 of `STIXTwoMath-Regular.otf` is
  `95bc2729e41faf93b0bcae9e96c4dc4da45855067fd0581e621e30734fe8d90b`.
- [Noto Sans Math 3.000](https://github.com/notofonts/math/releases/tag/NotoSansMath-v3.000),
  copyright 2022 The Noto Project Authors and Google LLC, supplies
  the remaining mathematical symbols, size variants and assembly pieces.
  The SDK copies Noto's `math.woff2`, `zero.woff2` and `brk.woff2`.
  DINish selects the Lete alphabets for all of its script and
  calligraphic letters.
- Noto Sans 2.005, copyright 2015 Google LLC and 2018 The Noto Project
  Authors, supplies 21 text symbols. The SHA-256 of `NotoSans-Regular.ttf`
  is `9cb49a54e520423033f9727be2e53e4805a60656deb09c219740d8e5f3e033ac`.
- Lato 2.015, copyright 2011–2015 tyPoland Lukasz Dziedzic, supplies
  the baht sign. The SHA-256 of `Lato-Regular.ttf` is
  `6f6940be0835c3ddec9199e5fc42be4cbc61ebcfd58c623fdf719366253f1780`.

The original and derived font data use SIL OFL 1.1. The deployed
`vendor/mathjax-dinish` directory contains `OFL.txt`, `LETE-OFL.txt`,
`NOTO-OFL.txt`, `PLAYWRITE-OFL.txt`, `STIX-OFL.txt`, `NOTO-SANS-OFL.txt`
and `LATO-OFL.txt`. See `LETE-SOURCE.md` and
`NOTO-SOURCE.md` there for source hashes and build details. The Veusz
reference adapter by Yu Zhai (2026) is licensed under Apache-2.0.
Its license and notices are in `UPSTREAM-LICENSE.txt` and
`UPSTREAM-NOTICE.txt`.

## Layout

The DNO subset holds the compact operators and vertical delimiters.
The outlines use the same 1000 units/em grid as the Latin letters.

- The minus-plus sign reflects the DINish plus-minus sign about its
  crossbar. The not-equal sign uses the DINish equals sign and Noto's
  negation stroke. The less-than-or-equal and greater-than-or-equal
  signs use the DINish angles and a bar from the equals sign. All four
  have the same 0.497 em advance as their base signs.
- The circles in `⊕ ⊖ ⊗ ⊘ ⊙ ⊚ ⊛ ⊝` have an outer diameter of 0.530 em
  and an advance of 0.594 em. The inner ring of `⊚` is scaled separately
  to keep its opening about 0.106 em wide at text sizes. The frames in
  `⊞ ⊟ ⊠ ⊡` are 0.500 em squares. Uniform scaling followed by stroke
  expansion preserves the original border thickness. These signs sit
  on the math axis. The circle of `∅` also measures 0.530 em across and
  is centered at half cap height.
- `∩ ∪ ∧ ∨ ∈ ∉ ∋ ∌` keep their heights at an advance of 0.600 em.
  The stems of the intersection and union signs move inward at full weight.
- The set relations `⊂ ⊃ ⊄ ⊅ ⊆ ⊇ ⫅ ⫆` share the 0.515 em advance and
  0.033 em side bearings of the compact variants below. The curved body
  alone measures 0.404 em high. Including a single or double lower rule
  gives a height of 0.500 or 0.555 em, excluding any negation stroke.
- Absolute value and norm delimiters have 0.090 em side bearings at all
  13 sizes and on the extension pieces. Both base glyphs are centered
  on the axis. The ordinary relation signs `\mid` and `\parallel` keep
  their original metrics.

The compact set and arc pairs use **option C**. DNO provides the normal
forms. DNV provides the TeX variants at the same Unicode code points,
with independent CHTML metrics and SVG paths.

| Normal command | Variant command | Normal / variant advance (em) |
| --- | --- | --- |
| `\setminus` | `\smallsetminus` | 0.279 / 0.296 |
| `\nsubseteq`, `\nsupseteq` | `\nsubseteqq`, `\nsupseteqq` | 0.515 / 0.515 |
| `\subsetneq`, `\supsetneq` | `\varsubsetneq`, `\varsupsetneq` | 0.515 / 0.515 |
| `\subsetneqq`, `\supsetneqq` | `\varsubsetneqq`, `\varsupsetneqq` | 0.515 / 0.515 |
| `\smile`, `\frown` | `\smallsmile`, `\smallfrown` | 0.520 / 0.386 |

The two diagonals have heights of 0.468 and 0.222 em. The four
`\var...` set relations use Noto's U+FE00 alternates. Each pair shares
the same vertical positions for the curved body and the lower rule,
so the longer negation stroke leaves the body aligned with its neighbor.

DNV holds 34 variants, including the nine above. DINish supplies the
barred h and centered dot. Noto's U+FE00 forms also give the vertical
negations of `≨ ≩` and the slashed zero for `\varnothing`. Plain `∅` and
`\emptyset` retain their circular outline. DNBO and DNBV hold bold
outlines made by expanding the strokes of the base and alternate signs
separately. This keeps both forms distinct inside `\boldsymbol`.
For composite negations the SDK selects an existing negated glyph when
available or centers the combining stroke over the base at zero advance.

For superscript primes (`f'`, `f^{\prime}`), DNV uses Noto's OpenType
`ssty1` outlines for U+2032–U+2037 and U+2057. The builder adjusts Noto's
60% script size to MathJax's 70.7%. After the 0.390 em rise, the ink
spans approximately 0.454–0.712 em, matching the ordinary Unicode prime
in `f′`. Standalone marks keep their original position. Separate editable
primes share the spacing of the corresponding double, triple or quadruple
prime. Prime-only superscripts retain their height in roots and denominators.

DNT holds 43 visible textcomp symbols. Sixteen come directly from DINish,
and the copyleft sign reflects its copyright glyph. The remaining 26
come from Noto Sans, STIX Two Math and Lato. The zero-width non-joiner
for `\textcompwordmark` takes no space and has no ink.

The DINish math input adapter handles combining accents, U+FE00 variants,
numeric superscripts and subscripts, and Unicode delimiters after
`\left` and `\right`. The structured editor keeps the original source
characters when saving. For `⧸ ⧹` taller than 1.336 em, the adapter
uses the larger Noto slash and backslash sizes up to 3.768 em.
Multi-letter `\mathcal` and `\mathbfcal` runs
include the inter-letter italic corrections in both SVG and CHTML.

The editor preserves a bare `⨉`, `⨝` or `⨞` as the base of a script.
An explicit TeX group around these operators still controls their size
or limit placement. In `\overset` and `\underset`, the SVG renderer
scales both the operator outline and its offset from the math axis.
CHTML accounts for the negative height of `\underbrace` and
`\underparen` when positioning the lower decoration and its label.

The DNL subset supplies both sizes of 25 large operators. In CHTML, DNL
and DNLD select the same web font with separate inline and display metrics.

- `∑ ∏ ∐ ⋀ ⋁` use 76% of Noto's advance. The large union and intersection
  family `⋂ ⋃ ⨃ ⨄ ⨅ ⨆` uses 80%. Both groups keep their original heights.
- `⨀ ⨁ ⨂` use circular outlines with diameters of 0.730 em inline and
  1.020 em in display style, centered on the math axis.
- `\bigtimes` and `⨉` (U+2A09) use the same large cross. Its square
  outline matches the diameter and center of `⨂` at both sizes. The
  builder moves all four tips inward along the diagonals to preserve
  the original stroke thickness.
- Both sizes of `∫ ∬ ∭ ⨌ ∮ ∯ ∰ ∱ ∲ ∳` use **Noto Sans Math ss02** (Straight
  integrals). The builder reads the alternates and size variants from
  the GSUB and MATH tables in `vendor/noto/NotoSansMath-Regular.ttf`.
  The straight stems are 0.259 em apart in both sizes. The web font
  advance includes the 0.090 em correction for the upper limit.
- `∮` combines the ss02 stem with the **round contour from option C**.
  Its outer diameter and stroke are 0.382 and 0.066 em inline, 0.570
  and 0.098 em in display style. The circle comes from Noto's `⊙`.
  `∯` and `∰` retain the original ss02 loops. The triple contour has
  0.009 em added on each side to keep its full outline inside the SVG.
- The directed integrals `∱ ∲ ∳` retain the ss02 stems and arrowheads.
  The arc and the two loops follow circles of the same diameter as `∮`.
  The advance leaves 0.040 em on each side of the full outline, including
  the projecting arrowhead.

DINish uses 1.5 mu on each side of binary operators and 2.5 mu on each
side of relations when TeX inserts automatic medium and thick spaces.
An automatic thin space after an integral is reduced to 1.5 mu. In
`\idotsint` (the AMS sequence `\int\cdots\int`), the distance from
each integral stem to the nearest dot matches the multiple-integral
pitch. The dots themselves are unchanged. With `\limits`, the limits
are centered on the visible group, compensating for the AMS kerns.
The SDK applies these values before line breaking in both CHTML and SVG.
Explicit spacing, unary signs and script-level spacing retain TeX's rules.

In standalone DINish SVG exports, the SDK measures the outlines and
expands the horizontal viewBox when the ink extends past either edge.
This keeps accents over narrow letters visible without changing the
baseline, accent anchors or TeX spacing. Nested SVG viewports already
clip their own extender pieces.

The SDK uses the height of the DINish upright x to match surrounding
text. The math axis is 0.278 em above the baseline. Noto's OpenType
MATH table specifies a radical bar thickness of 0.071 em and clearances
of 0.089 em inline and 0.190 em in display style.

## Rebuilding

Run `npm ci` in the SDK source root. The checked-in data supports a
normal `npm test` build without Python. To regenerate the eleven DINish
WOFF2 subsets and `latin.json` after changing the sources or glyph
mappings, first rebuild any modified Lete or Noto adapters using their
respective source instructions. Then run

```sh
uv run --no-project --with fonttools==4.61.1 --with brotli==1.2.0 --with skia-pathops==0.9.2 python scripts/build-dinish.py
npm test
```

The 18 normalized Lete and STIX Two source paths are stored in
`alternates.json`. The 26 external text symbols are in `text.json`.
To refresh these caches from the original fonts, run the corresponding
commands before rebuilding the subsets.

```sh
uv run --no-project --with fonttools==4.61.1 --with skia-pathops==0.9.2 python scripts/dinish_variants.py LeteSansMath.otf LeteSansMath-Bold.otf STIXTwoMath-Regular.otf
uv run --no-project --with fonttools==4.61.1 python scripts/dinish_text.py NotoSans-Regular.ttf STIXTwoMath-Regular.otf Lato-Regular.ttf
```

`scripts/build-dinish.py` uses `scripts/dinish-alphabets.cjs` to resolve
the glyphs in the SDK's offline adapters. `scripts/dinish_symbols.py`,
`scripts/dinish_variants.py` and `scripts/dinish_large.py` adapt the
operators, variants and delimiters. The builder uses the same rounded
outlines for SVG and the web fonts. At SDK build time,
`scripts/dinish-font.cjs` installs the generated glyphs and metrics
in a copy of the Noto adapter with independent loader names, CSS
classes and SVG cache IDs.
