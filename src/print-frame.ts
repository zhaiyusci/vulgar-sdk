// SPDX-License-Identifier: GPL-3.0-or-later
import {t} from './i18n';
import {usesLocalFace} from './layout/local-faces';

export function printFrame(document:Document,width:number,height:number):HTMLIFrameElement{
  const frame=document.createElement('iframe');frame.title='PDF preparation';frame.setAttribute('aria-hidden','true');
  // An iframe viewport uses whole CSS pixels. Leave room for the exact
  // fractional page width in --vn-print-width instead of clipping it to
  // the lower integer via max-width: 100% before MathJax measures the line.
  frame.style.cssText=`position:fixed;left:-20000px;top:0;width:${Math.ceil(width)}px;height:${height}px;border:0;opacity:0;pointer-events:none`;
  frame.tabIndex=-1;
  return frame;
}

export async function resourcesReady(document:Document,root?:HTMLElement):Promise<void>{
  const images=root?[...root.querySelectorAll('img')]:[...document.images];
  for(const image of images)image.loading='eager';
  void document.documentElement.offsetHeight;
  await document.fonts.ready;
  // Optional local faces fall through to the author's next font on a
  // computer without them. Required font assets must still load.
  const failedFont=[...document.fonts].find(font=>font.status==='error'&&!usesLocalFace(font.family));
  if(failedFont)throw Error(t('Cannot load PDF font {name}',{name:failedFont.family}));
  await Promise.all(images.map(async (image,index)=>{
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
