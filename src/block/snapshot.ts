// SPDX-License-Identifier: GPL-3.0-or-later
import {exportRenderedHtml} from '../html-export';
import {positionBlockFractions} from '../print-frame';
import type {BlockStyle} from './style';

/** Reuse the settled CHTML and font subset, including the exact inline line breaks. */
export async function blockHtml(root:HTMLElement,style:BlockStyle,height:number) {
  const surface=root.querySelector<HTMLElement>('.document-zoom-surface')!;
  const html=await exportRenderedHtml(surface,{mathRuntime:'none',formulas:[]});
  const doc=new DOMParser().parseFromString(html,'text/html');
  const {layoutWidthPt:width,paddingPt:pad,lineSpacing,color,fillColor,borderWidthPt,borderColor}=style;
  const meta=doc.createElement('meta');meta.name='vn-page-height-pt';meta.content=String(height);doc.head.append(meta);
  const sheet=doc.createElement('style');
  sheet.textContent=`
@page{size:${width}pt ${height}pt;margin:0}
html,body{display:block!important;position:relative;width:${width}pt!important;height:${height}pt!important;overflow:hidden!important;margin:0!important;padding:0!important;background:transparent!important}
body{background:${fillColor||'transparent'}!important;--block-leading:${lineSpacing};--block-color:${color}}
body::after{content:"";position:absolute;inset:0;box-shadow:inset 0 0 0 ${borderWidthPt}pt ${borderColor};pointer-events:none}
#plateMount{position:absolute!important;left:${pad}pt!important;top:${pad}pt!important;width:${width-2*pad}pt!important;max-width:none!important;margin:0!important;padding:0!important}
#plateMount [data-slate-editor]{line-height:${lineSpacing}!important;color:${color}!important;padding:0!important}`;
  doc.head.append(sheet);
  const page=doc.documentElement;
  if(style.mathFont==='mathjax-noto')await positionBlockFractions(root.ownerDocument,page,width,height);
  return '<!doctype html>\n'+page.outerHTML;
}
