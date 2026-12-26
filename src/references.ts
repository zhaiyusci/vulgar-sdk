import {equationNumberingEnabled} from './host-features';
import type {KEYS,TElement,Value} from 'platejs';
import {documentOutline} from './document-outline';
import {floatNumbers,floatCaption} from './document-floats';
import {standaloneMathEnvironmentBounds} from './tex-display-environment';
import {equationNumbering} from './math-equation-numbering';

export const referenceKeyPattern=/^[A-Za-z][A-Za-z0-9:._-]*$/;
export const validReferenceKey=(key:unknown):key is string=>typeof key==='string'&&referenceKeyPattern.test(key);
export type ReferenceCommand='ref'|'eqref';
export type ReferenceNode=TElement & {command:ReferenceCommand;keys:string[]};
export interface ReferenceTarget {node:TElement;path:number[];kind:'equation'|'heading'|'figure'|'table'|'anchor'|'endnote';key:string;number:string;description:string;identifier?:string}
export type EndnoteItem=ReferenceTarget&{kind:'endnote'};
const textOf=(node:any):string=>typeof node.text==='string'?node.text:(node.children||[]).map(textOf).join('');
// Keep this pure document query free of Plate runtime/browser side effects,
// while type-checking the persisted node types against the installed package.
const footnoteTypes={reference:'footnoteReference',definition:'footnoteDefinition'} satisfies {
  reference:typeof KEYS.footnoteReference;definition:typeof KEYS.footnoteDefinition;
};

/** The last visible row is the reference target of a multiline formula.
 * The DOM id can contain a TeX label instead of its typeset number. */
export function renderedEquationNumber(formula:Element):string{
  const cells=formula.querySelectorAll('svg[data-labels] [data-mml-node="mtd"][id^="mjx-eqn:"],mjx-labels mjx-mtd[id^="mjx-eqn:"]');
  const cell=cells[cells.length-1];
  if(!cell)return '';
  // Explicit prose in tags is an SVG text run. Math alphabet digits and
  // operators are glyph references with the Unicode scalar in data-c.
  const glyphs=Array.from(cell.querySelectorAll('text,[data-c]'));
  const label=(glyphs.length?glyphs.map(glyph=>{
    const point=parseInt(glyph.getAttribute('data-c')??'',16);
    return point>=0&&point<=0x10ffff?String.fromCodePoint(point):glyph.textContent;
  }).join(''):cell.textContent??'').trim();
  return label.startsWith('(')&&label.endsWith(')')?label.slice(1,-1):label;
}

function referenceIndex(value:Value,rendered?:ReadonlyMap<string,string>){
  let equations=0,currentHeading='';
  const headings=new Map(documentOutline(value,{includeEmpty:true}).map(item=>[item.node,item]));
  const floats=floatNumbers(value),result:ReferenceTarget[]=[],editable:EndnoteItem[]=[];
  const notes=new Map<string,EndnoteItem[]>();
  // Snapshot paths only for actual reference targets, not every text leaf.
  const path:number[]=[];
  const walk=(nodes:any[])=>nodes.forEach((node,index)=>{
    path.push(index);
    if(node.type===footnoteTypes.definition){
      const identifier=typeof node.identifier==='string'?node.identifier:'';
      const target:EndnoteItem={node,path:path.slice(),kind:'endnote',key:'endnote:'+identifier,identifier,number:'',description:textOf(node)};
      result.push(target);editable.push(target);notes.set(identifier,[...(notes.get(identifier)??[]),target]);
    }
    const heading=headings.get(node);
    if(heading){
      currentHeading=heading.number;
      result.push({node,path:path.slice(),kind:'heading',key:node.texLabel||'',number:heading.number,description:heading.title});
    }
    if(node.type==='float'){
      const details=floats.get(node.id);
      if(details)result.push({node,path:path.slice(),kind:details.kind,key:node.texLabel||'',number:details.number,description:textOf(floatCaption(node))});
    }
    if(node.type==='tex_label'){
      result.push({node,path:path.slice(),kind:'anchor',key:node.texLabel||'',number:currentHeading,description:node.texLabel||''});
    }
    if(equationNumberingEnabled&&(node.type==='equation'||node.type==='inline_equation')){
      const source=String(node.texExpression??''),intrinsic=standaloneMathEnvironmentBounds(source);
      const numbered=intrinsic?intrinsic.numbered!==false:(node.type==='equation'||node.display)&&node.numbered!==false;
      if(numbered||node.texLabel){
        const numbering=intrinsic?equationNumbering(source):{count:1,referenceOffset:0,referenceSuffix:''};
        const count=numbered?numbering.count:0;
        const inferred=count>0?String(equations+1+numbering.referenceOffset)+numbering.referenceSuffix:'';
        const number=rendered?.get(node.id)??inferred;
        if(number||node.texLabel)result.push({node,path:path.slice(),kind:'equation',key:node.texLabel||'',number,description:source});
        equations+=count;
      }
    }
    if(node.type!=='tex_label'&&Array.isArray(node.children))walk(node.children);
    path.pop();
  });
  walk(value);
  const ordered:EndnoteItem[]=[],seen=new Set<EndnoteItem>(),expanded=new Set<EndnoteItem>();
  let number=0;
  const append=(target:EndnoteItem)=>{
    if(seen.has(target))return;
    seen.add(target);ordered.push(target);
    if(target.identifier&&notes.get(target.identifier)?.length===1)target.number=String(++number);
  };
  const visit=(nodes:any[])=>{
    for(const node of nodes){
      // Stored definitions do not become body references merely because they
      // occur earlier in the Slate tree. A note's contents are expanded when
      // its reference is first reached, with cycles stopped by row identity.
      if(node.type===footnoteTypes.definition)continue;
      if(node.type===footnoteTypes.reference){
        const matches=notes.get(node.identifier)||[];
        for(const target of matches)append(target);
        if(matches.length===1)expand(matches[0]);
      }
      if(Array.isArray(node.children))visit(node.children);
    }
  };
  const expand=(target:EndnoteItem)=>{
    if(target.kind!=='endnote'||expanded.has(target))return;
    expanded.add(target);visit(target.node.children);
  };
  visit(value);
  // Older documents may have editable rows with no remaining reference.
  // Retain every row (including duplicates), preserving their relative order.
  for(const target of editable){append(target);expand(target);}
  return {targets:result,items:ordered,floats};
}

/** Endnote numbering follows first occurrence in body prose. */
export function endnoteItems(value:Value):EndnoteItem[]{
  return referenceIndex(value).items;
}

/** Recompute from document order; numbers are presentation, keys are identity. */
export function referenceTargets(value:Value,rendered?:ReadonlyMap<string,string>):ReferenceTarget[]{
  return referenceIndex(value,rendered).targets;
}
export interface ReferenceRename {path:number[];keys:string[]}
/** Rename references only when their old label identifies this one target. */
export function planLabelRename(value:Value,targetPath:readonly number[],newKey:string):ReferenceRename[]{
  if(!validReferenceKey(newKey))return [];
  const labels=referenceTargets(value).filter(target=>target.kind!=='endnote');
  const chosen=labels.find(target=>target.path.length===targetPath.length&&target.path.every((part,index)=>part===targetPath[index]));
  if(!chosen||!validReferenceKey(chosen.key)||chosen.key===newKey||labels.filter(target=>target.key===chosen.key).length!==1)return [];
  const result:ReferenceRename[]=[];
  const walk=(nodes:any[],parent:number[])=>nodes.forEach((node,index)=>{
    const path=[...parent,index];
    if(node.type==='tex_reference'&&(node.command==='ref'||node.command==='eqref')&&Array.isArray(node.keys)&&node.keys.includes(chosen.key))
      result.push({path,keys:node.keys.map((key:string)=>key===chosen.key?newKey:key)});
    if(Array.isArray(node.children))walk(node.children,path);
  });walk(value,[]);return result;
}
export function resolveReference(value:Value,reference:ReferenceNode,rendered?:ReadonlyMap<string,string>){
  return resolveReferenceTargets(referenceTargets(value,rendered),reference);
}

/** Reuse one index when exporting many links from the same immutable document. */
export function resolveReferenceTargets(targets:readonly ReferenceTarget[],reference:ReferenceNode){
  return resolveKeys(reference,key=>targets.filter(target=>target.key===key));
}

function resolveKeys(reference:ReferenceNode,lookup:(key:string)=>ReferenceTarget[]){
  const matches=reference.keys.map(key=>lookup(key).filter(target=>reference.command==='eqref'?target.kind==='equation':target.kind!=='endnote'));
  const invalid=matches.some(items=>items.length!==1||!items[0].number)||!matches.length;
  const numbers=matches.map(items=>items.length===1&&items[0].number?items[0].number:'??');
  const text=reference.command==='eqref'?'('+numbers.join(', ')+')':numbers.join(', ');
  return {text,invalid,targets:matches.flatMap(items=>items.length===1?items:[])};
}

/** Only Slate selectors use this cache. Each edit replaces the root array.
 * Importers and export helpers may mutate their input and keep using fresh
 * queries. Rendered equation tags can change independently of the tree. */
const editorIndexes=new WeakMap<Value,ReturnType<typeof buildEditorIndex>>();
export function editorReferences(value:Value){
  let index=editorIndexes.get(value);
  if(!index){index=buildEditorIndex(value);editorIndexes.set(value,index);}
  return index;
}
function buildEditorIndex(value:Value){
  const {targets,items,floats}=referenceIndex(value);
  const byNode=new Map<TElement,string>();
  const byLabel=new Map<string,ReferenceTarget[]>();
  const byIdentifier=new Map<string,string>();
  for(const target of targets){
    byNode.set(target.node,target.number);
    if(!target.key)continue;
    const matches=byLabel.get(target.key);
    if(matches)matches.push(target);else byLabel.set(target.key,[target]);
  }
  for(const item of items)if(item.identifier!==undefined&&!byIdentifier.has(item.identifier))byIdentifier.set(item.identifier,item.number);
  return {
    number:(node:TElement)=>byNode.get(node),
    endnote:(identifier:string)=>byIdentifier.get(identifier),
    float:(id:string)=>floats.get(id),
    resolve(reference:ReferenceNode,rendered?:ReadonlyMap<string,string>){
      const result=resolveKeys(reference,key=>{
        const matches=byLabel.get(key)??[];
        if(!rendered?.size)return matches;
        return matches.map(target=>{
          const number=target.kind==='equation'&&typeof target.node.id==='string'?rendered.get(target.node.id):undefined;
          return number===undefined?target:{...target,number};
        });
      });
      return {text:result.text,invalid:result.invalid,target:result.targets[0]?.node};
    },
  };
}

export function referenceTex(node:{command:unknown;keys:unknown}):string {
  // Old native snapshots retain citation nodes as literal source. They never enter the reference index.
  if(node.command==='cite'&&Array.isArray(node.keys)&&node.keys.length&&node.keys.every(key=>typeof key==='string'))
    return '\\cite{'+node.keys.join(',')+'}';
  if((node.command!=='ref'&&node.command!=='eqref')||!Array.isArray(node.keys)||node.keys.length!==1||!validReferenceKey(node.keys[0]))
    throw Error('Invalid reference');
  return '\\'+node.command+'{'+node.keys[0]+'}';
}
