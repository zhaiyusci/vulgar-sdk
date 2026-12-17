// SPDX-License-Identifier: GPL-3.0-or-later
export interface MhchemFont {
  getVariant(name:string):{chars:Record<string,[number,number,number,...unknown[]]>}|undefined;
  stretchVariants:string[];
  delimiters:Record<string,{stretchv?:number[];stretch:number[];HDW:number[];min?:number}>;
}

// MathJax resolves the extension's relative stretch indices in place on
// first load. When switching fonts that index may still refer to NewCM's
// variant table. Rebind only the chemistry arrows on the new instance.
export function bindMhchemArrows(font?:MhchemFont):void {
  if(!font)return;
  const variant=font.getVariant('-mhchem');
  const index=font.stretchVariants.indexOf('-mhchem');
  if(!variant || index<0)return;
  const width=(code:number)=>variant.chars[code]?.[2]??0;
  for(const code of Object.keys(variant.chars)){
    const arrow=font.delimiters[code];
    if(!arrow?.stretchv)continue;
    // A short label can request less than the two tips alone, making
    // MathJax compute a negative number of extender pieces.
    const [left,,right]=arrow.stretch;
    const min=Math.max(arrow.min??0,width(+code),width(left)+width(right));
    // Empty tips keep slot 0. CHTML adjusts HDW when emitting CSS, so
    // copy these metrics too instead of changing another font's arrows.
    font.delimiters[code]={...arrow,min,HDW:[...arrow.HDW],stretchv:arrow.stretchv.map(i=>i===0?0:index)};
  }
}
