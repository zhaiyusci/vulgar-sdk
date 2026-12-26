// SPDX-License-Identifier: GPL-3.0-or-later
import {escapeHtml} from '../html-export';
import type {Band,PaperItem,PaperLayout,BlockVectorBox,PaperGroup} from './capture';
import {itemTop,paginate} from './pages';
import {localFaceStyle,usesLocalFace} from './local-faces';

export interface PaperSettings {
  /** Physical media size. Omit height for a single tightly fitted sheet. */
  widthPt?:number;heightPt?:number;marginPt?:number;pageNumbers?:boolean;
  background?:string;borderWidthPt?:number;borderColor?:string;
}
export interface DrawingPage {widthPt:number;heightPt:number;svg:string}
export interface PaperSnapshot {
  widthPt:number;heightPt:number;contentWidthPt:number;contentHeightPt:number;
  pages:DrawingPage[];html:string;
}
// XML 1.0 cannot represent control characters or lone surrogates. A single
// pasted control must not make the entire SVG unreadable.
const esc=(value:string)=>escapeHtml(value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/gu,'\uFFFD'));
function n(value:number){
  if(!Number.isFinite(value))throw Error('Invalid coordinate in document layout.');
  return String(Math.round(value*1e6)/1e6);
}
const xy=(x:number,y:number)=>`x="${n(x)}" y="${n(y)}"`;
const wh=(w:number,h:number)=>`width="${n(w)}" height="${n(h)}"`;
const box=(r:BlockVectorBox)=>[r.x,r.y,r.width,r.height].map(n).join(' ');
// Tight leading can place the top of the first font box above the column.
const inside=(y:number,band:Band)=>(band.top===0||y>=band.top-.001)&&y<band.bottom-.001;

function paint(item:PaperItem,band:Band,prefix:string){
  const {x,y,width,height}=item;
  if(item.kind==='rect'){
    const top=Math.max(y,band.top),bottom=Math.min(y+height,band.bottom);
    return bottom>top?`<rect ${xy(x,top)} ${wh(width,bottom-top)} fill="${esc(item.color)}"/>`:'';
  }
  if(!inside(itemTop(item),band))return '';
  const role=item.role?` class="${esc(item.role)}"`:'';
  let drawing:string;
  if(item.kind==='text'){
    const start=item.direction==='rtl'?x+width:x;
    const style=`font-family="${esc(item.fontFamily)}" font-size="${n(item.fontSize)}" font-weight="${item.fontWeight}" font-style="${esc(item.fontStyle)}"`;
    const rules=item.rules;
    let decoration='';
    if(rules?.length){
      const lines=new Set(rules.flatMap(rule=>rule.line.split(' ')));
      decoration=` text-decoration="${esc([...lines].join(' '))}" style="text-decoration-thickness:${n(rules[0].thickness)}px"`;
    }
    // One selectable text run per recorded line fragment. textLength also
    // preserves the advance when the reader substitutes a fallback face.
    drawing=`<text${role} ${xy(start,y)} ${style}${decoration} direction="${item.direction}" unicode-bidi="isolate" xml:space="preserve" textLength="${n(width)}" lengthAdjust="spacingAndGlyphs" fill="${esc(item.color)}">${esc(item.text)}</text>`;
  }else if(item.kind==='image'){
    drawing=`<image ${xy(x,y)} ${wh(width,height)} href="${esc(item.src)}" aria-label="${esc(item.alt)}"/>`;
  }else{
    const source=esc(item.source??'');
    const meta=(item.frame?` data-vn-box="${box(item.frame)}"`:'')+(item.label?` data-tex-label="${esc(item.label)}"`:'')+
      (item.typeSize?` data-vn-size-pt="${n(item.typeSize)}"`:'');
    const attrs=`${meta} class="inline-formula${item.display?' display-formula':''}" role="math" aria-label="${source}" data-slate-tex-expression="${source}" data-print-first-number="${item.firstNumber??0}"`;
    // Every embedded drawing already has a viewBox. Keep its original
    // aspect ratio, local cache and nested viewports intact.
    const svg=item.svg.replace(/(\sid="|\b(?:xlink:)?href="#|url\(#)vn-m/g,(_,key)=>key+prefix+'vn-m');
    drawing=svg.replace(/^<svg\b/,()=>`<svg${attrs} ${xy(x,y)} ${wh(width,height)}`);
  }
  return item.href?`<a href="${esc(item.href)}">${drawing}</a>`:drawing;
}

function paintColumn(layout:PaperLayout,band:Band,prefix:string){
  const output:string[]=[];
  let index=0;
  const drawTo=(end:number)=>{
    let result='';
    while(index<end)result+=paint(layout.items[index++],band,prefix);
    return result;
  };
  function group(p:PaperGroup):string{
    let body='';
    for(const child of p.children)body+=drawTo(child.start)+group(child);
    body+=drawTo(p.end);
    if(!body&&!(p.start===p.end&&inside(p.y,band)))return '';
    const name=p.role==='paragraph'?'slate-p':p.role==='literal'?'inline-formula print-math-literal':p.className;
    const cls=name?` class="${esc(name)}"`:'';
    if(p.href)return `<a${cls} href="${esc(p.href)}">${body}</a>`;
    const role=p.role==='literal'||p.role==='link'?'':` role="${p.role}"`;
    return `<g${cls}${role} data-vn-box="${box(p)}">${body}</g>`;
  }
  for(const p of layout.groups)output.push(drawTo(p.start),group(p));
  output.push(drawTo(layout.items.length));
  return output.join('');
}

/** Browser display and PDF consume the exact SVGs returned here. This
 * serializer reads no DOM and has no access to a typesetting runtime. */
export function paintPaper(layout:PaperLayout,settings:PaperSettings={}):PaperSnapshot{
  const margin=settings.marginPt??0;
  const widthPt=settings.widthPt??layout.widthPt+margin*2,heightPt=settings.heightPt??layout.heightPt+margin*2;
  if(!(widthPt>0&&widthPt<=14400&&heightPt>0&&heightPt<=14400&&margin>=0&&margin*2<Math.min(widthPt,heightPt)))
    throw Error('Invalid sheet dimensions. Supply a page height to paginate long documents.');
  // Some formulas contain live text (for example, an inherited CJK label).
  const faces=layout.items.some(item=>item.kind==='text'?usesLocalFace(item.fontFamily):
    item.kind==='svg'&&item.svg.includes('<text')&&/simsun|宋体/i.test(item.svg))?localFaceStyle:'';
  const pages=paginate(layout,heightPt-2*margin).map((slice,i)=>{
    const page=i+1;
    const group=(band:Band,offset:number,repeated=false)=>{
      const keys=repeated?'repeat'+page+'-':'';
      const anchors=repeated?'':layout.anchors.filter(a=>inside(a.y,band))
        .map(a=>`<g id="${esc(a.id)}"${a.label?' data-tex-label="'+esc(a.label)+'"':''} transform="translate(${n(a.x)} ${n(a.y)})"/>`).join('');
      return `<g transform="translate(${n(margin)} ${n(margin+offset-band.top)})">${anchors}${paintColumn(layout,band,keys)}</g>`;
    };
    const border=Math.min(settings.borderWidthPt??0,widthPt/2,heightPt/2);
    const background=settings.background?`<rect ${wh(widthPt,heightPt)} fill="${esc(settings.background)}"/>`:'';
    const frame=border?`<rect ${xy(border/2,border/2)} ${wh(widthPt-border,heightPt-border)} fill="none" stroke="${esc(settings.borderColor??'#000')}" stroke-width="${n(border)}"/>`:'';
    const header=slice.header?group(slice.header,0,true):'';
    const body=group(slice,slice.header?slice.header.bottom-slice.header.top:0);
    const footer=settings.pageNumbers?`<text ${xy(widthPt/2,heightPt-margin/2+3)} text-anchor="middle" font-family="serif" font-size="9" fill="#444">${page}</text>`:'';
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${n(widthPt)}pt" height="${n(heightPt)}pt" viewBox="0 0 ${n(widthPt)} ${n(heightPt)}" data-vn-page="${page}" lang="${esc(layout.lang)}">${background}${header}${body}${frame}${footer}${faces}</svg>`;
    return {widthPt,heightPt,svg};
  });
  const css=`@page{size:${n(widthPt)}pt ${n(heightPt)}pt;margin:0}
html,body,main,section{margin:0;padding:0;border:0}
body{print-color-adjust:exact;-webkit-print-color-adjust:exact}
section{position:relative;width:${n(widthPt)}pt;height:${n(heightPt)}pt}
section>svg{display:block;position:absolute;top:0;left:0}
text{white-space:pre}
@media print{section{height:1px}section+section{break-before:page}}`;
  const html=`<!doctype html><html lang="${esc(layout.lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="vn-page-height-pt" content="${n(heightPt)}"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'"><title>${esc(layout.title)}</title><style>${css}</style></head><body><main id="plateMount">${pages.map(page=>'<section>'+page.svg+'</section>').join('')}</main></body></html>`;
  return {widthPt,heightPt,contentWidthPt:layout.widthPt,contentHeightPt:layout.heightPt,pages,html};
}
