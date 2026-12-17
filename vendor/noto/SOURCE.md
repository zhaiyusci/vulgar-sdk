# Noto Sans Math

The unmodified [Noto Sans Math 3.000 TrueType font](https://github.com/google/fonts/tree/main/ofl/notosansmath)
and its accompanying `OFL.txt` come from Google Fonts. The font metadata
credits Google LLC (2022). Copyright 2022 The Noto Project Authors.
The font and derived font data are distributed under the SIL Open Font
License 1.1. The [upstream release](https://github.com/notofonts/math/releases/tag/NotoSansMath-v3.000)
corresponds to commit `4b78263eac2301b04367d600a07b521cfbff0867`.

The SHA-256 digest of `NotoSansMath-Regular.ttf` is
`3f495fe933c06786e4d5f6d86b8ee70b6753a68ee3b9d87528726de0f6e2c47d`.

## Script letters

The SDK uses the isolated glyphs of [Playwrite CU 1.004](https://github.com/TypeTogether/Playwrite/blob/fbc8d9790feeba3a5d0c0b4ccdcf246d3c41526e/fonts/ttf/PlaywriteCU-Regular.ttf)
for `\mathscr`, `\mathbfscr`, their `\sym` aliases and direct Unicode Script and
Bold Script input, including ℯ, ℊ and ℴ. The source is `PlaywriteCU-Regular.ttf`,
SHA-256 `82231b3bedef542e98004950e67878a91581578f326583d576c4d60c813976c6`.
Copyright 2023 The Playwrite Project Authors, SIL Open Font License 1.1
(`PLAYWRITE-OFL.txt`).

Only A, M and N use the decorative forms `A.dec`, `M.dec` and `N.dec`.
All other letters use the CU defaults. The generator scales capitals
to 65% and expands each edge by 0.009 em. It scales lowercase letters
to 92% with their original ascenders and descenders. Both cases have
0.036 em side bearings. Bold adds another 0.012 em to each edge.
The advance includes the entire outline. Top accents follow the 18°
slant of the CU letters.

## Calligraphic letters

The calligraphic alphabets use separate private glyphs for all 52 Latin
letters in each weight. The corresponding `\sym` commands use the same maps.

- `\mathcal` capitals come from Noto's OpenType stylistic set `ss01`.
- The SDK supplies the matching lowercase alphabet. Its quadratic outlines
  in `scripts/noto_chancery.py` are adapted from the same Noto capitals
  under the SIL Open Font License 1.1. The short arches of m and n reach
  the 0.536 em x-height of Noto's regular x. The letters retain their
  original advances. The slope follows the main stem of H (99 units
  right over 511 units up). The bowls
  follow O, the diagonal cuts and feet follow U, and the descenders
  follow G. Each letter has its own top accent attachment. The flags of
  f and l extend into the italic correction to keep adjacent letters close.
- For `\mathbfcal` the generator expands both uppercase and lowercase
  outlines by 0.012 em on each side. It retains side bearings, italic
  corrections and accent attachment positions relative to the ink.

## Rebuilding

To regenerate the checked-in assets from the SDK repository root, run

```sh
uv run --with fonttools==4.61.1 --with brotli==1.2.0 --with skia-pathops==0.9.2 python scripts/build-noto.py
```

The generator reads Noto's OpenType MATH metrics, size variants and
assembly pieces. Both MathJax outputs use the same character map. Private
code points expose unencoded glyphs, including the alternate script capitals
for TeX calligraphic letters. The adapter accounts for MathJax's italic
correction when positioning integral limits and accents. For labelled
arrows without a MATH assembly it separates the original
ends and repeats a shaft matching the original thickness.

The CHTML output uses a subset named
`Vulgar Noto Math` and two generated space-only fonts for line layout.
The SVG output uses the corresponding outlines. The SDK adapter code
is in `scripts/noto-adapter.js`. Ordinary builds copy the generated runtime
without invoking Python or downloading fonts.
