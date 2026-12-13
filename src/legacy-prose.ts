// SPDX-License-Identifier: GPL-3.0-or-later
import type {Descendant,Value} from 'platejs';

export const legacyInlineTypes=['date','mention','mention_input'] as const;
const legacyContainers=new Set(['callout','column','column_group','toggle']);
const inlineTypes=new Set(['a','inline_equation','tex_label','tex_reference','footnoteReference','footnoteInput','tag']);

export function legacyInlineText(node:Descendant):string|undefined {
  if(node.type==='date')return String(node.rawDate||node.date||'');
  if(node.type==='mention')return String(node.value??'');
  if(node.type==='mention_input'){
    const text=(node.children as Descendant[]).map(child=>typeof child.text==='string'?child.text:'').join('');
    return String(node.trigger??'@')+text;
  }
}

function isReviewMark(key:string):boolean {
  return key==='comment'||key==='suggestion'||key==='commentTransient'||key==='suggestionTransient'||
    key.startsWith('comment_')||key.startsWith('suggestion_');
}

// Opening and saving use the original tree. New clipboard content and text exports
// read old widgets as ordinary prose without sending their controls to a new host.
export function projectLegacyProse(value:Value):Value;
export function projectLegacyProse(value:Descendant[]):Descendant[];
export function projectLegacyProse(value:Descendant[]):Descendant[] {
  const project=(node:Descendant):Descendant[]=>{
    let next=node;
    for(const key of Object.keys(node)){
      if(!isReviewMark(key))continue;
      if(next===node)next={...node};
      delete next[key];
    }
    const text=legacyInlineText(next);
    if(text!==undefined){
      const marks=(next.children as Descendant[])[0];
      return project({...((marks&&typeof marks.text==='string')?marks:{}),text});
    }
    if(!Array.isArray(next.children))return [next];
    if(next.listStyleType==='todo'){
      next={...next,listStyleType:'disc'};
      delete next.checked;
    }
    const original=next.children as Descendant[];
    const children=original.flatMap(project);
    if(legacyContainers.has(String(next.type))){
      const result:Descendant[]=[];
      let inline:Descendant[]=[];
      const flush=()=>{if(inline.length){result.push({type:'p',children:inline});inline=[];}};
      for(const child of children){
        if(typeof child.text==='string'||inlineTypes.has(String(child.type)))inline.push(child);
        else{flush();result.push(child);}
      }
      flush();
      return result.length?result:[{type:'p',children:[{text:''}]}];
    }
    return [children.length===original.length&&children.every((child,index)=>child===original[index])?next:{...next,children}];
  };
  return value.flatMap(project);
}
