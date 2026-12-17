# Lete Sans Math

Font outlines and metrics: Copyright Chenjing Bu and Daniel Flipo, SIL Open Font License 1.1 (`OFL.txt`).

Unmodified converted source: `veusz-mathjax-lete.js`, from
https://github.com/zhaiyusci/veusz-js-engine/blob/c2a90d0e8ec0c945a0e7d39c165313b265e739a9/features/mathjax/fonts/mathjax-lete.js

SHA-256: `460844f3f3c3fc262bd518d1fcc924f3091864b0a3ba53aefdaece8d81759c53`.
Reference adapter code: Copyright 2026 Yu Zhai, Apache-2.0; upstream LICENSE and NOTICE are retained alongside this file.

Tormulaext adds browser CHTML/SVG registration and converts the same cubic outlines into CFF WOFF2 fonts with internal names `Tormulaext Lete V0`, `Tormulaext Lete V1`, and so on. Both outputs use the same outlines and metrics offline. The adapters supply zero-width invisible operators required by MathJax.

## Calligraphic letters

`\mathcal` and `\symcal` use the Chancery capitals of [Lete Sans Math 0.63](https://github.com/abccsss/LeteSansMath) from OpenType stylistic set `ss01`. The generator reads `mcalA`–`mcalZ` and their bold counterparts `mbfcalA`–`mbfcalZ` from `LeteSansMath.otf` (SHA-256 `8e6f7468e12c19668943e71353f8ae0769682547146f11f3471da6f5f9db68b6`). It includes right overhangs in the base width, deducts them from the italic correction and preserves the OpenType top accent positions after MathJax applies its correction.

The SDK pairs these capitals with the isolated lowercase a–z outlines of [Playwrite NZ 1.004](https://github.com/google/fonts/tree/main/ofl/playwritenz), copyright 2023 [The Playwrite Project Authors](https://github.com/TypeTogether/Playwrite), SIL Open Font License 1.1 (`PLAYWRITE-OFL.txt`). The input is `PlaywriteNZ[wght].ttf` (SHA-256 `e819dc4560827792efac118289439163618c27ef619b399f6b31302ef35f4917`). The generator scales the default weight 400 uniformly to 90% and sets side bearings of 0.036 em. It merges overlapping regular contours on `e`, `m` and `q` so the strokes stay solid under either fill rule. The font's weight axis ends at 400, so the generator expands the ink by 0.012 em on each edge for bold lowercase. Both weights are stored in `calligraphic.json`. The bold table serves `\mathbfcal` and `\symbfcal`.

For slanted mathematical letters, `operators.json` records the amount of ink beyond the advance. The adapters reserve this space while keeping the original accent position.

## Script letters

`\mathscr`, `\symscr` and direct Unicode Script characters use the converted source's default Lete capitals. The same mapping applies to `\mathbfscr`, `\symbfscr` and Unicode Bold Script.

The lowercase script alphabet uses adapted a–z letterforms from [Playwrite US Trad 1.003](https://github.com/google/fonts/tree/main/ofl/playwriteustrad), copyright 2023 [The Playwrite Project Authors](https://github.com/TypeTogether/Playwrite), SIL Open Font License 1.1 (`PLAYWRITE-OFL.txt`). It includes matching forms for ℯ, ℊ, and ℴ.

`lowercase-script-strokes.json` contains the weight-independent centerlines in 1000 units per em with positive y above the baseline. They originate from the weight-100 instance of `PlaywriteUSTrad[wght].ttf` (SHA-256 `6f2b0ba3c262a4d23bc06ea78ff5eccd45ebf324635d81bac25165eb2a2f1960`), extracted with [centerline at `2b4374a`](https://github.com/ChristianHartmann/centerline/tree/2b4374a5bc7d2278754b9da9a82ea5c28518e55c) and fitted for Lete's slant, ascenders, and descenders. Strokes that join share Bézier endpoints in the centerline data. On `b`, `f`, `h`, `k`, and `l`, the main stroke rises from the lower left in a single smooth curve, turns over the crest, and crosses its entry stroke on the way down. On `g`, `j`, `p`, `y`, and `z`, the main stroke descends, loops to the left, and rises to the right through the downstroke.

The `f` lower loop returns from the right to the upper crossing and continues into the short rightward exit. The `p` lead-in reaches the stem tip and turns into a straight slanted descent that continues nearly to the bottom of the lower loop. The rounded turn leads into one rising arc through the stem crossing and into the bowl. The bowl stops at its closing point in the isolated form. The `q` oval returns along the right edge to the stem tip. Its straight slanted descent continues below the baseline into the rounded right-hand loop, which rejoins the stem at the exit. These paths follow the Playwrite US Trad variants shown in the Just Cursive [f](https://justcursive.com/letters/f), [p](https://justcursive.com/letters/p), and [q](https://justcursive.com/letters/q) demonstrations.

The `r` and `s` lead-ins rise through a small crossing, turn into a loop, and pass back through the crossing before continuing into the shoulder of `r` or the body of `s`. The upper loops fill in at the two output stroke widths, reproducing the rounded tops of the Playwrite forms.

The detached dots of `i` and `j` are small, slanted, closed loops with the same stroke widths as the bodies of the letters. The loops give the dots their volume and fill in at both output weights.

The centerlines were checked against the Playwrite outlines across all 26 lowercase letters. Short tangent reversals at stem and loop junctions were smoothed before stroking. The generator expands the centerlines with circular end caps and joins at widths of 0.066 and 0.090 em for regular and bold. The generator merges stroke overlaps and saves the outlines and 0.036 em side bearings in `lowercase-script.json`.

## Other adapter changes

The adapters correct the converted source's generic `x_height: 0.45` to the actual upright `x` glyph height (`0.506 em`). This prevents MathJax's surrounding-font height matching from enlarging Lete relative to Lato at the same point size. Both CHTML and SVG use the corrected metric. The adjustment preserves the original source, outlines, and glyph advances.

Stretchy vertical delimiters use their assembly part widths instead of the normal-size delimiter width. Brace assemblies use private-use copies of the original parts with redundant straight connector stems trimmed (caps: 0.5 em, middle: 1 em); their curves and stroke widths are preserved. This adapts the long OpenType connector pieces to MathJax's assembly layout without covering the middle cusp. Both CHTML fonts and SVG paths are generated from these same corrected assembly records.

## Rebuilding

Run from the workspace root. The first two commands regenerate the checked-in alphabet data. For the first command, supply the paths to the two matching font files listed above. The last two commands build the offline adapters and WOFF2 files from the checked-in data.

```sh
uv run --with fonttools==4.61.1 --with skia-pathops==0.9.2 python scripts/build-lete-calligraphic.py LeteSansMath.otf 'PlaywriteNZ[wght].ttf'
uv run --with fonttools==4.61.1 --with skia-pathops==0.9.2 python scripts/build-lete-script.py
node scripts/build-lete.cjs
uv run --with fonttools==4.61.1 --with brotli==1.2.0 python scripts/build-lete-fonts.py
```

The two auxiliary zero-space and break fonts are unchanged copies from `@mathjax/mathjax-fira-font@4.1.3`; their original package licenses are distributed in `vendor/mathjax-fira` with the application. Generated runtime assets are checked in so ordinary builds do not require Python.
