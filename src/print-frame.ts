// SPDX-License-Identifier: GPL-3.0-or-later
import {t} from './i18n';

export function printFrame(document:Document,width:number,height:number):HTMLIFrameElement{
  const frame=document.createElement('iframe');frame.title='PDF preparation';frame.setAttribute('aria-hidden','true');
  // An iframe viewport uses whole CSS pixels. Leave room for the exact
  // fractional page width in --vn-print-width instead of clipping it to
  // the lower integer via max-width: 100% before MathJax measures the line.
  frame.style.cssText=`position:fixed;left:-20000px;top:0;width:${Math.ceil(width)}px;height:${height}px;border:0;opacity:0;pointer-events:none`;
  frame.tabIndex=-1;
  return frame;
}

export async function resourcesReady(document:Document):Promise<void>{
  for(const image of document.images)image.loading='eager';
  void document.documentElement.offsetHeight;
  await document.fonts.ready;
  const failedFont=[...document.fonts].find(font=>font.status==='error');
  if(failedFont)throw Error(t('Cannot load PDF font {name}',{name:failedFont.family}));
  await Promise.all([...document.images].map(async (image,index)=>{
    const failure=()=>Error(t('Cannot load PDF image {number}',{number:index+1})+(image.alt?' ('+image.alt+')':''));
    if(!image.complete)await new Promise<void>((resolve,reject)=>{
      image.addEventListener('load',()=>resolve(),{once:true});
      image.addEventListener('error',()=>reject(failure()),{once:true});
    });
    if(image.hasAttribute('src')&&!image.naturalWidth)throw failure();
    // Printing can paint a loaded image directly, including SVG. A separate
    // bitmap decode can reject even when the rendering engine can display it.
  }));
}

const ruleSelector='mjx-math.NOTO-N mjx-dstrut > svg > rect:not([x])';

/** Chromium snaps the origin of an inline SVG to a whole CSS pixel in PDF,
 * but retains the fractional width of its contents. Keep the missing part
 * of the x coordinate inside the SVG. Only touch a settled print snapshot. */
export function positionFractionRules(page:HTMLElement):void{
  const rules=[...page.querySelectorAll<SVGRectElement>(ruleSelector)];
  if(!rules.length)return;
  const doc=page.ownerDocument,body=doc.body;
  // A hairline occupies one layout pixel. Measure it because a host can
  // emulate devicePixelRatio without changing Chromium's layout scale.
  const probe=doc.createElement('span');
  probe.style.cssText='position:absolute;width:0;height:0;border-left:.01px solid transparent';
  body.append(probe);
  const unit=probe.getBoundingClientRect().width||1,zoom=body.style.zoom;
  probe.remove();
  let positions:number[];
  try{
    if(unit!==1)body.style.zoom=String(unit);
    positions=rules.map(rule=>rule.getBoundingClientRect().left/unit);
  }finally{
    if(unit!==1)body.style.zoom=zoom;
  }
  rules.forEach((rule,i)=>{
    const x=positions[i],offset=x-Math.round(x);
    if(!offset)return;
    const svg=rule.ownerSVGElement!;
    svg.style.left=`calc(${svg.style.left} - ${offset}px)`;
    rule.setAttribute('x',String(offset));
  });
}

/** A block snapshot is detached. Measure at its final page origin with its
 * embedded fonts and padding, independent of the live editor's zoom. */
export async function positionBlockFractions(owner:Document,page:HTMLElement,widthPt:number,heightPt:number):Promise<void>{
  if(!page.querySelector(ruleSelector))return;
  const frame=printFrame(owner,widthPt*96/72,heightPt*96/72);
  frame.sandbox.add('allow-same-origin');
  owner.body.append(frame);
  try{
    const doc=frame.contentDocument!;
    doc.documentElement.replaceWith(page);
    await resourcesReady(doc);
    positionFractionRules(page);
  }finally{frame.remove();}
}
