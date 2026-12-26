// SPDX-License-Identifier: GPL-3.0-or-later
import type {Band,PaperItem,PaperLayout} from './capture';

export interface PageSlice extends Band {header?:Band}
export const itemTop=(item:PaperItem)=>item.top??item.y;

/** Use the same overhang allowance for measured, live and vector exports.
 * Two CSS pixels at 96 dpi are 1.5 pt in the document, at any zoom. */
export function checkFormulaWidth(x:number,width:number,available:number){
  if(width>0&&(x< -1.5||x+width>available+1.5))
    throw Error('A formula is wider than the printable page. Use landscape or a larger paper size.');
}
export function checkColumnWidth(layout:PaperLayout){
  for(const item of layout.items)if(item.kind==='svg')checkFormulaWidth(item.x,item.width,layout.widthPt);
}

/** Fragment the recorded column, never its text. Keep a row, equation or
 * figure together whenever it will fit on one page. Long tables supply
 * their existing header band on subsequent pages. */
export function paginate(layout:PaperLayout,available:number):PageSlice[]{
  if(!Number.isFinite(available)||available<=0)throw Error('A sheet must have a positive content height.');
  checkColumnWidth(layout);
  if(layout.heightPt<=available)return [{top:0,bottom:layout.heightPt}];
  const ink:Band[]=[],groups:Band[]=[];
  for(const item of layout.items){
    if(item.kind==='rect')continue;
    const top=itemTop(item),bottom=top+item.height;
    if(item.height>available+.01)throw Error(item.kind==='svg'?
      'A formula is taller than the printable page. Use a larger paper size or split the formula.':
      'A line or image is taller than the printable page.');
    ink.push({top,bottom});
  }
  for(const band of layout.keep)if(band.bottom-band.top<=available)groups.push(band);
  const byStart=(a:Band,b:Band)=>a.top-b.top;
  ink.sort(byStart);groups.sort(byStart);
  const pages:PageSlice[]=[];
  // Background and border fragments fill the remaining space on the last
  // page. A trailing strip of table fill must not create another page.
  const end=ink.length?ink.reduce((n,band)=>Math.max(n,band.bottom),0):
    layout.items.reduce((n,item)=>Math.max(n,itemTop(item)+item.height),0);
  let top=0,firstInk=0,firstGroup=0;
  do{
    if(top>0)while(ink[firstInk]?.top<top-.001)firstInk++;
    const next=ink[firstInk];
    let header:Band|undefined=layout.headers.find(row=>top>=row.bottom-.01&&top<row.end-.01&&next?.top<row.end-.01);
    while(groups[firstGroup]?.bottom<=top+.001)firstGroup++;
    if(header&&header.bottom-header.top+(ink[firstInk]?.bottom??top)-top>available)header=undefined;
    const limit=top+available-(header?header.bottom-header.top:0);
    let cut=limit;
    if(cut<end-.001){
      // Work backwards from the last possible break. Moving a cut before
      // one glyph may meet another glyph on the same baseline.
      function retreat(bands:Band[],first:number){
        let to=first;
        while(to<bands.length&&bands[to].top<cut-.001)to++;
        for(let i=to-1;i>=first;i--){
          const band=bands[i];
          if(band.bottom<=cut+.001||band.top<=top+.001||band.top>=cut-.001)continue;
          // With tight leading a font box may overlap the following line.
          // If this line fits the physical page and only its descent crosses
          // the new cut, keep it here. Otherwise a cascade can move every
          // preceding line on the page back to the start of the paragraph.
          if(bands===ink&&band.bottom<=limit+.001&&band.bottom-cut<=(band.bottom-band.top)/4)continue;
          cut=band.top;
        }
      }
      retreat(groups,firstGroup);
      retreat(ink,firstInk);
      if(ink[firstInk]&&cut<ink[firstInk].bottom-.001){
        // Ignore optional grouping when a group contains the first line.
        // Tight leading can make successive font boxes overlap. In that
        // case place each line once, with its baseline, on the nearest page.
        cut=limit;
        retreat(ink,firstInk);
        if(cut<ink[firstInk].bottom-.001)cut=limit;
      }
    }
    if(cut<=top+.001)throw Error('Unable to find a page break in this document.');
    pages.push({top,bottom:cut,header});
    top=cut;
  }while(top<end-.001);
  return pages;
}
