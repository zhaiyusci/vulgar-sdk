// SPDX-License-Identifier: GPL-3.0-or-later
import type {BlockVectorBox,BlockVectorSvg} from './capture';
import {glyphName} from './math-result';

const namespace='http://www.w3.org/2000/svg';
const round=(n:number)=>Math.round(n*1e5)/1e5;
const editingClass=/^(?:math-(?:active-region|selected|item|region|source-region)|item-|region-|structure-|font-warning)/;

/** SVG paint servers and references must stay inside the recorded drawing. */
export function resolvePaint(value:string,ids:ReadonlyMap<string,string>){
  return value.replace(/url\(([^)]*)(?:\)|$)/gi,(match,body:string)=>{
    const local=/^\s*(["']?)#([^\s"']+)\1\s*$/.exec(body);
    const id=local&&ids.get(local[2]);
    if(!id||!match.endsWith(')'))throw Error('Unresolved formula SVG paint reference.');
    return 'url(#'+id+')';
  });
}

/** Take a drawing from the mounted layout. No TeX input or second output jax
 * is involved. All computed values must be read before leaving this turn. */
export function captureFormula(element:HTMLElement,box:(rect:BlockVectorBox)=>BlockVectorBox,index:number):BlockVectorSvg{
  const roots=element.querySelectorAll<SVGSVGElement>(':scope > mjx-container > svg');
  if(roots.length!==1)throw Error('A formula has not finished typesetting.');
  const live=roots[0],doc=live.ownerDocument,view=doc.defaultView!;
  const viewport=box(live.getBoundingClientRect());
  const svg=live.cloneNode(true) as SVGSVGElement;
  const color=view.getComputedStyle(live).color;
  if(svg.querySelector('[data-mml-node="merror"],.math-invalid-source'))throw Error('Correct invalid formulas before exporting.');
  if(svg.querySelector('foreignObject,image,script,style,animate,set,animateTransform,animateMotion'))
    throw Error('The formula includes unsupported external or non-vector content.');

  // Labelled displays have nested percentage viewports and a CSS pixel root.
  // Resolve these at the width actually used for the formula, including labels.
  if(!live.hasAttribute('viewBox')){
    const width=viewport.width/0.75,height=viewport.height/0.75;
    svg.setAttribute('viewBox',`0 0 ${round(width)} ${round(height)}`);
  }
  // Strip the viewport's editing attributes. Its size and location are
  // supplied by the page, and its children carry all of the drawing.
  for(const attr of [...svg.attributes]){
    if(!['viewBox','xmlns','xmlns:xlink'].includes(attr.name))svg.removeAttributeNode(attr);
  }
  const original=live.querySelectorAll<SVGElement>('*');
  const copies=svg.querySelectorAll<SVGElement>('*');
  // Local caches use a process-global sequence. Scope references by paint
  // order instead, so snapshots are independent of earlier editor operations.
  const ids=new Map<string,string>();
  for(const node of copies)if(node.id){
    const glyph=glyphName(node.id);
    ids.set(node.id,'vn-m'+index+'-'+ids.size+(glyph?'-'+glyph:''));
  }
  for(const [i,node] of copies.entries()){
    const source=original[i];
    if(node.namespaceURI!==namespace)throw Error('Unsupported content in a formula SVG.');
    if(node.id.startsWith('mjx-eqn:'))node.setAttribute('data-vn-equation-id',node.id.slice(8));
    if(node.id)node.id=ids.get(node.id)!;
    for(const attr of [...node.attributes]){
      // A TeX source string can legitimately contain the text "url(".
      // It is metadata, never a paint server.
      if(attr.name==='data-latex'||attr.name==='data-speech-node'||attr.name==='title'||attr.name.startsWith('data-semantic-')){
        node.removeAttributeNode(attr);continue;
      }
      if(/^on/i.test(attr.localName)||attr.name==='xml:base')throw Error('Unsafe reference in a formula SVG.');
      if(attr.localName==='href'&&node.localName!=='a'){
        const ref=ids.get(attr.value.slice(1));
        if(!attr.value.startsWith('#')||!ref)throw Error('Unresolved formula SVG reference.');
        attr.value='#'+ref;
      }else if(!attr.name.startsWith('data-')&&/url\(/i.test(attr.value)){
        attr.value=resolvePaint(attr.value,ids);
      }
    }
    for(const name of [...node.classList])if(editingClass.test(name))node.classList.remove(name);
    if(!node.classList.length)node.removeAttribute('class');
    if(node.matches('svg[data-table],svg[data-labels]')){
      const inner=source as SVGSVGElement;
      node.setAttribute('width',String(round(inner.width.baseVal.value)));
      node.setAttribute('height',String(round(inner.height.baseVal.value)));
      node.setAttribute('overflow','visible');
    }
    if(node.localName==='text'){
      if(!node.textContent){node.remove();continue;}
      const width=(source as SVGTextElement).getComputedTextLength();
      const {fontFamily,fontStyle,fontWeight}=view.getComputedStyle(source);
      if(width>0){
        node.setAttribute('textLength',String(round(width)));
        node.setAttribute('lengthAdjust','spacingAndGlyphs');
      }
      node.setAttribute('text-rendering','geometricPrecision');
      node.setAttribute('font-family',fontFamily);
      node.setAttribute('font-style',fontStyle);
      node.setAttribute('font-weight',fontWeight);
    }
    if(node.matches('line[data-line],rect[data-frame]')){
      const style=view.getComputedStyle(source);
      for(const name of ['fill','stroke-width','stroke-linecap','stroke-dasharray'])
        node.setAttribute(name,style.getPropertyValue(name));
    }
  }
  for(const anchor of svg.querySelectorAll('a'))anchor.replaceWith(...anchor.childNodes);
  for(const placeholder of svg.querySelectorAll('.math-placeholder,.math-code-space'))placeholder.remove();
  svg.setAttribute('color',color);
  svg.setAttribute('fill',color);
  svg.setAttribute('overflow','visible');
  svg.setAttribute('preserveAspectRatio','xMidYMid meet');
  const bounds=svg.viewBox.baseVal;
  if(!(bounds.width>0&&bounds.height>0&&viewport.width>0&&viewport.height>0))
    throw Error('Invalid formula SVG dimensions.');
  return {kind:'svg',...viewport,svg:new XMLSerializer().serializeToString(svg)};
}
