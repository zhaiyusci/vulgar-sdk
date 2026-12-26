// SPDX-License-Identifier: GPL-3.0-or-later
import {TextApi,type Descendant,type TElement} from 'platejs';
import type {PlateEditor} from 'platejs/react';

function sizeMark(value:unknown) {
  return typeof value==='string'||typeof value==='number'?value:undefined;
}

export function mathSizeMark(node:TElement|undefined){
  return sizeMark(node?.children?.[0]?.fontSize??node?.fontSize);
}

/** Resolve local prose size without changing saved math or neighbouring text.
 * Only blocks infer missing sizes from adjacent prose. Explicit marks on a
 * formula must also survive opening the document in the print renderer.
 */
export function mathProseSize(editor:PlateEditor,element:TElement):string|number|undefined {
  const path=editor.api.findPath(element);
  const own=mathSizeMark(path?editor.api.node<TElement>(path)?.[0]:element);
  if(own!==undefined)return own;
  if(!path?.length)return undefined;
  const parent=editor.api.node<TElement>(path.slice(0,-1))?.[0];
  const siblings=parent?.children;if(!siblings)return undefined;
  const edge=(child:Descendant,last:boolean):{size?:string|number}|undefined=>{
    if(TextApi.isText(child))return child.text.length||child.fontSize!==undefined?{size:sizeMark(child.fontSize)}:undefined;
    if(child.type==='equation'||child.type==='inline_equation')return undefined;
    const children=last?[...child.children].reverse():child.children;
    for(const item of children){const result=edge(item,last);if(result)return result;}
  };
  const index=path[path.length-1];
  for(let i=index-1;i>=0;i--){const result=edge(siblings[i],true);if(result)return result.size;}
  for(let i=index+1;i<siblings.length;i++){const result=edge(siblings[i],false);if(result)return result.size;}
  return undefined;
}
