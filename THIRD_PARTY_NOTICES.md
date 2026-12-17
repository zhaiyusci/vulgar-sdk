# Licensing and third-party notices

Copyright (c) 2026 Yu Zhai.

The original code of **Vulgar SDK**, derived from [Vulgar Notes](https://github.com/zhaiyusci/vulgar-notes), is free software licensed under the
GNU General Public License, version 3 or (at your option) any later version
(`GPL-3.0-or-later`). It is distributed without any warranty, including the
implied warranties of merchantability or fitness for a particular purpose.
The complete GNU GPL version 3 is provided in [LICENSE](LICENSE).

This grant applies to the project's original code. Third-party code, fonts,
styles, data, and other assets retain their own copyright notices and licenses;
the root GPL license does not replace or erase those terms.

Source repository: <https://github.com/zhaiyusci/vulgar-sdk>. Source provided
for a binary or web release must correspond to that release, including the
source and build material required by the applicable licenses.

## Content block editor and fonts

The content block editor, measured list layout, typography, selection controls,
vector scene and font adapters include code adapted from Tormulaext, copyright
2026 Yu Zhai, distributed under GPL-3.0-or-later.

Lete Sans Math by Chenjing Bu and Daniel Flipo and the adapted lowercase
outlines from Playwrite NZ and Playwrite US Trad by The Playwrite Project Authors
(2023) are licensed under SIL OFL-1.1. The Veusz font adapter by Yu Zhai
(2026) is licensed under Apache-2.0. See [sources, hashes and build
instructions](vendor/lete/SOURCE.md). The corresponding notices accompany
the deployed font in the assets directory under vendor/mathjax-lete.

DINish Math SemiCondensed uses DINish 4.007, copyright 2021–2024 The
DINish Project Authors, for Latin letters, digits and basic operators.
It incorporates Greek letters and adapted calligraphic and script letters
from the SDK's Lete and Playwrite fonts, and includes the Noto Sans Math
web fonts described below. Its compact operators, variants and vertical
delimiters adapt DINish, Lete and Noto Sans Math outlines. The two small
arcs, alternate proportional sign and four text symbols come from STIX
Two Math, copyright 2001–2021 The STIX Fonts Project Authors. Additional
text symbols use Noto Sans, copyright 2015 Google LLC and 2018 The Noto
Project Authors, and Lato, copyright 2011–2015 tyPoland Lukasz Dziedzic.
The font data and derived outlines retain
SIL OFL-1.1. See [sources and build instructions](vendor/dinish/SOURCE.md).
The deployed `vendor/mathjax-dinish` directory includes `OFL.txt`,
`LETE-OFL.txt`, `NOTO-OFL.txt`, `PLAYWRITE-OFL.txt`, `STIX-OFL.txt`,
`NOTO-SANS-OFL.txt`, `LATO-OFL.txt`, and the Veusz
adapter's `UPSTREAM-LICENSE.txt` and `UPSTREAM-NOTICE.txt`.

Noto Sans Math 3.000, copyright 2022 The Noto Project Authors and Google
LLC, and Playwrite CU 1.004, copyright 2023 The Playwrite Project Authors,
are licensed under SIL OFL-1.1. The SDK adds lowercase and bold calligraphic
letters based on Noto's alternate capitals and adapts Playwrite CU for
the regular and bold script alphabets. The derived WOFF2 fonts, SVG
outlines and metrics retain that license. See the [sources and build
instructions](vendor/noto/SOURCE.md). The deployed font includes `OFL.txt`
and `PLAYWRITE-OFL.txt` in `vendor/mathjax-noto`.

## Other third-party material

The built browser assets include a generated inventory in
`licenses/bundled-packages.txt` with the versions, package metadata and
license files distributed by the bundled dependencies.

The following notices are included where the corresponding material is retained
or distributed. The detailed source manifests, file headers, and complete
license texts govern; this index is not a replacement for them.

- **Plate / Editor Kit and shadcn components:** retain their MIT notices in
  [plate-MIT.txt](licenses/plate-MIT.txt) and
  [shadcn-MIT.txt](licenses/shadcn-MIT.txt).
- **Community color palettes:** retain the notices for
  [Catppuccin](licenses/catppuccin-MIT.txt),
  [Dracula](licenses/dracula-MIT.txt), [Nord](licenses/nord-MIT.txt),
  [Solarized](licenses/solarized-MIT.txt), and
  [Tokyo Night](licenses/tokyo-night-MIT.txt).
- **MathJax, font packages, Tauri, React and other package dependencies:** retain
  the copyright and license notices supplied with their respective packages
  and the assets included in a distribution. Their licenses are not replaced
  by the root license.

Upstream license texts and copyright notices must remain intact when the
corresponding third-party material is redistributed. The project's license
selection does not claim ownership of those works or grant rights beyond their
existing licenses.
