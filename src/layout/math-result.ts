// SPDX-License-Identifier: GPL-3.0-or-later
import type {RenderedFormula} from '../math-editor';

/** Metadata belongs to a particular drawing. A replaced DOM subtree can
 * never satisfy a later export using its predecessor's numbering. */
const rendered=new WeakMap<Element,RenderedFormula>();
export function recordFormula(element:Element,result:RenderedFormula){
  const viewport=element.querySelector('mjx-container > svg');
  if(viewport)rendered.set(viewport,result);
}
export function currentFormula(element:Element){
  const viewport=element.querySelector('mjx-container > svg');
  return viewport?rendered.get(viewport):undefined;
}

const glyphId=/^(?:MJX|vn-mjx)-\d+-([A-Za-z0-9_-]+)$/;
export const glyphName=(id:string)=>glyphId.exec(id)?.[1];

let copyNumber=0;

/** Reuse the exact drawing of a repeated structured inline expression.
 * A MathJax local cache belongs to one SVG. Rebind every glyph reference
 * so either copy can be edited, removed or exported independently. */
export function copyInlineMath(template:Element):Element|undefined {
  if(!template.matches('mjx-container[jax="SVG"]')||template.childElementCount!==1||
    !template.firstElementChild?.matches('svg[viewBox]')||
    template.querySelector('svg :not(g, defs, path, use, rect, line, polyline, polygon, circle, ellipse), .math-active-region, .math-selected'))return;
  const copy=template.cloneNode(true) as Element;
  const prefix='vn-mjx-'+(++copyNumber)+'-';
  const ids=new Map<string,string>();
  let originalPrefix:string|undefined;
  for(const path of copy.querySelectorAll('[id]')){
    const name=glyphName(path.id);
    if(!name||!path.matches('defs > path'))return;
    originalPrefix??=path.id.slice(0,-name.length);
    if(path.id!==originalPrefix+name||ids.has(path.id))return;
    ids.set(path.id,prefix+name);
    path.id=prefix+name;
  }
  for(const use of copy.querySelectorAll('use')){
    const link=use.getAttributeNodeNS('http://www.w3.org/1999/xlink','href')??use.getAttributeNode('href');
    const id=link?.value.startsWith('#')&&ids.get(link.value.slice(1));
    if(!id||!link)return;
    link.value='#'+id;
  }
  return copy;
}
