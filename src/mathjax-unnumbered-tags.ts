// SPDX-License-Identifier: GPL-3.0-or-later
type TagModule = Pick<typeof import('@mathjax/src/js/input/tex/Tags.js'), 'NoTags' | 'TagsFactory'>;

export function mathJaxTags(defaultTags:'none'|'cases',enabled:boolean):'none'|'cases'|'vulgar-unnumbered' {
  return enabled ? defaultTags : 'vulgar-unnumbered';
}

/** Register before MathJax creates its TeX input jax. NoTags suppresses automatic
 * numbering but still renders explicit \\tag and \\tag* commands, including macros. */
export function installUnnumberedTags(internals:unknown):void {
  const {NoTags,TagsFactory} = (internals as {input:{tex:{Tags:TagModule}}}).input.tex.Tags;
  class UnnumberedTags extends NoTags {
    override tag():void {}
  }
  TagsFactory.add('vulgar-unnumbered',UnnumberedTags);
}
