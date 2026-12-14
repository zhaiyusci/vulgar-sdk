# Noto Sans Math

The unmodified [Noto Sans Math 3.000 TrueType font](https://github.com/google/fonts/tree/main/ofl/notosansmath)
and its accompanying `OFL.txt` come from Google Fonts. The font metadata
credits Google LLC (2022). Copyright 2022 The Noto Project Authors.
The font and derived font data are distributed under the SIL Open Font
License 1.1. The [upstream release](https://github.com/notofonts/math/releases/tag/NotoSansMath-v3.000)
corresponds to commit `4b78263eac2301b04367d600a07b521cfbff0867`.

The SHA-256 digest of `NotoSansMath-Regular.ttf` is
`3f495fe933c06786e4d5f6d86b8ee70b6753a68ee3b9d87528726de0f6e2c47d`.

## Calligraphic and script letters

The SDK keeps the original Noto Unicode Script and Bold Script alphabets
for `\mathscr`, `\mathbfscr` and direct Unicode input, including ℯ, ℊ and ℴ.
The calligraphic alphabets use separate private glyphs for all 52 Latin
letters in each weight. The corresponding `\sym` commands use the same maps.

- `\mathcal` capitals come from Noto's OpenType stylistic set `ss01`.
- The SDK supplies the matching lowercase alphabet. Its quadratic outlines
  in `scripts/noto_chancery.py` are adapted from the same Noto capitals
  under the SIL Open Font License 1.1. The slope follows the main stem
  of H (99 units right over 511 units up). The bowls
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

The generator reads the font's OpenType MATH metrics, size variants and
assembly pieces. Both MathJax outputs use the same character map. Private
code points expose unencoded glyphs, including the alternate script capitals
for TeX calligraphic letters. The adapter accounts for MathJax's italic
correction when positioning integral limits and accents. It includes the
left overhang of script letters in their advance to avoid cropping standalone
SVGs. For labelled arrows without a MATH assembly it separates the original
ends and repeats a shaft matching the original thickness.

The CHTML output uses a subset named
`Vulgar Noto Math` and two generated space-only fonts for line layout.
The SVG output uses the corresponding outlines. The SDK adapter code
is in `scripts/noto-adapter.js`. Ordinary builds copy the generated runtime
without invoking Python or downloading fonts.
