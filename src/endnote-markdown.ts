import type {Descendant,Value} from 'platejs';
import {endnoteItems,referenceTargets,resolveReferenceTargets,type ReferenceNode,type ReferenceTarget} from './references';

/** Export endnotes in their reading order and keep cross-references linked to their targets. */
export function endnoteMarkdown(value:Value,serialize:(value:Value)=>string):string {
  const notes=endnoteItems(value);
  const numbers=new Map(notes.map(note=>[note.identifier,note.number||'??']));
  let targets:ReferenceTarget[]|undefined;
  const body=(nodes:Descendant[]):Descendant[]=>nodes.flatMap(node=>{
    if(node.type==='footnoteDefinition')return [];
    if(node.type==='footnoteReference')return [{text:'['+(numbers.get(String(node.identifier??''))||'??')+']'}];
    if(node.type==='tex_reference'&&(node.command==='ref'||node.command==='eqref')){
      const ref=node as ReferenceNode;
      const result=resolveReferenceTargets(targets??=referenceTargets(value),ref);
      return result.invalid?[{text:result.text}]:[{type:'a',url:'#'+ref.keys[0],children:[{text:result.text}]}];
    }
    if(node.type==='bibliography_entry')return [{type:'p',children:body(node.children as Descendant[])}];
    return [Array.isArray(node.children)?{...node,children:body(node.children as Descendant[])}:node];
  });
  const prose=serialize(body(value) as Value);
  if(!notes.length)return prose;
  const list=notes.map(note=>'['+(note.number||'??')+'] '+serialize(body(note.node.children as Descendant[]) as Value).trim());
  return (prose.trimEnd()?prose.trimEnd()+'\n\n':'')+'## Endnotes\n\n'+list.join('\n\n')+'\n';
}
