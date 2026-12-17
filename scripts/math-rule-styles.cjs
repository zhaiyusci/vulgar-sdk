// SPDX-License-Identifier: GPL-3.0-or-later
// Keep this function self-contained for serialization into the DINish adapter.
module.exports = function mathRuleStyles(styles, prefix, params) {
  const scope = 'mjx-math.' + prefix + '-N ';
  // munderover emits a nested mjx-munder without loading its CHTML styles.
  // The first standalone munder must not change previously measured sums.
  styles[scope + 'mjx-munderover > mjx-box > mjx-munder'] = {display: 'inline-table', 'text-align': 'left'};
  styles[scope + 'mjx-under'] = {'padding-bottom': params.big_op_spacing5 + 'em'};

  // A CSS border snaps to device pixels. Reserve the exact fraction and
  // radical metrics used by SVG and paint the ink separately.
  const {rule_thickness: rule, surd_height: surd} = params;
  const ink = {content: '""', position: 'absolute', left: 0, right: 0, 'background-color': 'currentColor',
    'min-height': '1px', 'print-color-adjust': 'exact', 'pointer-events': 'none'};
  styles[scope + 'mjx-line'] = {position: 'relative', 'min-height': 0, 'border-top-width': '0!important', overflow: 'visible'};
  styles[scope + 'mjx-line::before'] = {...ink, top: 0, height: '100%'};
  // Each nested fraction carries its own rule thickness. Cap the clearance
  // for subpixel rules so it cannot grow unbounded in script styles.
  const thickness = 'var(--' + prefix.toLowerCase() + '-rule, ' + rule + 'em)';
  styles[scope + 'mjx-line + mjx-row > mjx-den'] = {position: 'relative',
    top: 'clamp(0px, 1px - ' + thickness + ', ' + thickness + ' * ' + (params.rule_factor - 1) + ')'};
  styles[scope + 'mjx-sqrt'] = {'padding-top': rule + 'em', 'padding-bottom': (surd - rule).toFixed(3) + 'em'};
  styles[scope + 'mjx-sqrt > mjx-box'] = {position: 'relative', 'border-top-width': '0!important', 'margin-top': surd + 'em'};
  styles[scope + 'mjx-sqrt > mjx-box::before'] = {...ink, top: -surd + 'em', height: surd + 'em'};
};
