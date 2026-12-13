// SPDX-License-Identifier: GPL-3.0-or-later
import {projectLegacyProse} from './legacy-prose';
import type {Descendant,Value} from 'platejs';
import {EditorModel} from './editor-model';
import {parseDocumentEnvelope} from './plate-document';
import {referenceTex,type ReferenceNode} from './references';

import {nativeClipboardMime,maxClipboardLength,safeClipboardJson as safeJson,readNativeClipboardPayload,nativeClipboardPayloadHtml,type ClipboardReader,type ClipboardWriter} from './clipboard-fragment-wire';
export {nativeClipboardMime,nativeClipboardAttribute} from './clipboard-fragment-wire';
export interface NativeMathFragment {version:1;kind:'math';snapshot:string}
export interface NativeDocumentFragment {
  version:1;kind:'document';value:Value;
  /** Dependencies travel separately so an inline selection stays inline. */
  endnoteDefinitions?:Value;
  sourceDocumentId?:string;
}
export type NativeFragment=NativeMathFragment|NativeDocumentFragment;
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);

function validateDocumentFragment(value:unknown):value is Value {
  if(!Array.isArray(value)||!value.length)return false;
  // Slate can copy a text leaf or an inline node without its parent block.
  // Validation gets temporary parents; the actual fragment is never rewritten.
  const roots=value.map(node=>record(node)&&typeof node.text==='string'?{type:'p',children:[node]}:
    record(node)&&node.type==='metadata_entry'?{type:'document_metadata',children:[node]}:node);
  try{
    visit(value,node=>{if(typeof node.snapshot==='string'&&node.snapshot&&!safeJson(JSON.parse(node.snapshot)))throw Error('Invalid snapshot.');});
    parseDocumentEnvelope(JSON.stringify({version:1,value:roots}));return true;
  }catch{return false;}
}

export function validateNativeFragment(value:unknown):NativeFragment|null {
  try{
    if(!record(value)||!safeJson(value)||value.version!==1)return null;
    const serialized=JSON.stringify(value);if(serialized.length>maxClipboardLength)return null;
    if(value.kind==='math'){
      if(typeof value.snapshot!=='string')return null;
      // A snapshot is another JSON boundary, including preserved source nodes.
      if(!safeJson(JSON.parse(value.snapshot)))return null;
      new EditorModel().restore(value.snapshot);
      return {version:1,kind:'math',snapshot:value.snapshot};
    }
    if(value.kind!=='document'||!validateDocumentFragment(value.value))return null;
    if(value.sourceDocumentId!==undefined&&typeof value.sourceDocumentId!=='string')return null;
    if(value.endnoteDefinitions!==undefined&&(!Array.isArray(value.endnoteDefinitions)||value.endnoteDefinitions.length>0&&!validateDocumentFragment(value.endnoteDefinitions)||
      !(value.endnoteDefinitions as any[]).every(node=>node.type==='footnoteDefinition')))return null;
    // Return detached JSON data; no editor, DOM objects or caller-owned aliases.
    return JSON.parse(JSON.stringify({version:1,kind:'document',value:value.value,
      ...(value.endnoteDefinitions!==undefined?{endnoteDefinitions:value.endnoteDefinitions}:{}),
      ...(value.sourceDocumentId!==undefined?{sourceDocumentId:value.sourceDocumentId}:{})}));
  }catch{return null;}
}

/** Include only generated/sanitized fallback HTML, never external untrusted markup. */
export function nativeClipboardHtml(fragment:NativeFragment,fallbackHtml:string):string {
  const checked=validateNativeFragment(fragment);if(!checked)throw Error('Invalid native clipboard fragment.');
  return nativeClipboardPayloadHtml(checked,fallbackHtml);
}

/** HTML is inspected as an inert string. No DOM is created and no HTML is executed. */
export function readNativeClipboard(data:ClipboardReader):NativeFragment|null {
  return validateNativeFragment(readNativeClipboardPayload(data));
}
export function hasNativeClipboard(data:ClipboardReader):boolean {
  try{if(data.getData(nativeClipboardMime))return true;}catch{/* Try the portable marker. */}
  try{return /\bdata-vulgar-notes-fragment\s*=/i.test(data.getData('text/html'));}catch{return false;}
}
export function writeNativeClipboard(data:ClipboardWriter,fragment:NativeFragment):boolean {
  const checked=validateNativeFragment(fragment);if(!checked)return false;
  try{data.setData(nativeClipboardMime,JSON.stringify(checked));return true;}catch{return false;}
}

const visit=(nodes:readonly any[],action:(node:any)=>void)=>{
  for(const node of nodes){action(node);if(Array.isArray(node.children))visit(node.children,action);if(Array.isArray(node.caption))visit(node.caption,action);}
};

/** Copy endnote dependencies, not unrelated parts of the document. */
export function captureDocumentFragment(value:Value,sourceValue?:Value,sourceDocumentId?:string):NativeDocumentFragment {
  const definitions=new Map<string,any[]>(),selectedDefinitions=new Set<string>();
  visit(value,node=>{if(node.type==='footnoteDefinition'&&typeof node.identifier==='string')selectedDefinitions.add(node.identifier);});
  visit(sourceValue??value,node=>{if(node.type==='footnoteDefinition'&&typeof node.identifier==='string')definitions.set(node.identifier,[...(definitions.get(node.identifier)??[]),node]);});
  const extras:any[]=[],seen=new Set<string>();
  const include=(node:any)=>{
    if(node.type!=='footnoteReference'||typeof node.identifier!=='string'||seen.has(node.identifier))return;
    seen.add(node.identifier);if(selectedDefinitions.has(node.identifier))return;
    const matching=definitions.get(node.identifier);
    if(matching?.length===1){extras.push(matching[0]);visit(matching[0].children,include);}
  };visit(value,include);
  const fragment=validateNativeFragment({version:1,kind:'document',value,
    ...(extras.length?{endnoteDefinitions:extras}:{}),...(sourceDocumentId?{sourceDocumentId}:{})});
  if(!fragment||fragment.kind!=='document')throw Error('Invalid native clipboard fragment.');return fragment;
}

// Keep readable text when copying from an older document into a new one.
export function plainLegacyReferences(value:Value):Value {
  const rewrite=(node:Descendant):Descendant=>{
    if(node.type==='tex_reference'&&node.command==='cite')return {text:referenceTex(node as ReferenceNode)};
    if(!Array.isArray(node.children))return node;
    const children=(node.children as Descendant[]).map(rewrite);
    return node.type==='bibliography_entry'?{type:'p',children}:{...node,children};
  };
  return projectLegacyProse(value).map(rewrite) as Value;
}

export interface CloneDocumentFragmentOptions {sameDocument?:boolean}
const freshId=()=>'clipboard-'+crypto.randomUUID();
function uniqueKey(key:string,used:Set<string>):string {
  if(!used.has(key)){used.add(key);return key;}
  let suffix=2;while(used.has(key+'-copy'+suffix))suffix++;
  const next=key+'-copy'+suffix;used.add(next);return next;
}

/** Duplicate identity is never copied; links are redirected only to copied targets. */
export function cloneDocumentFragment(fragment:NativeDocumentFragment,existingValue:Value,options:CloneDocumentFragmentOptions={}):NativeDocumentFragment {
  const checked=validateNativeFragment(fragment);if(!checked||checked.kind!=='document')throw Error('Invalid native clipboard fragment.');
  if(options.sameDocument&&checked.endnoteDefinitions){
    const existingNotes=new Map<string,number>();
    visit(existingValue,node=>{if(node.type==='footnoteDefinition'&&typeof node.identifier==='string')existingNotes.set(node.identifier,(existingNotes.get(node.identifier)??0)+1);});
    checked.endnoteDefinitions=checked.endnoteDefinitions.filter(node=>existingNotes.get(String(node.identifier))!==1);
  }
  const all=[...checked.value,...checked.endnoteDefinitions??[]];
  const usedLabels=new Set<string>(),usedNotes=new Set<string>();
  visit(existingValue,node=>{if(typeof node.texLabel==='string')usedLabels.add(node.texLabel);if(node.type==='footnoteDefinition'&&typeof node.identifier==='string')usedNotes.add(node.identifier);});
  const counts=new Map<string,number>(),noteCounts=new Map<string,number>(),metadataCounts=new Map<string,number>();
  visit(all,node=>{
    if(typeof node.texLabel==='string')counts.set(node.texLabel,(counts.get(node.texLabel)??0)+1);
    if(node.type==='footnoteDefinition'&&typeof node.identifier==='string')noteCounts.set(node.identifier,(noteCounts.get(node.identifier)??0)+1);
    if(node.type==='metadata_entry'&&typeof node.id==='string')metadataCounts.set(node.id,(metadataCounts.get(node.id)??0)+1);
  });
  const labels=new Map<string,string>(),notes=new Map<string,string>(),metadata=new Map<string,string>();
  for(const [key,count] of counts)if(count===1)labels.set(key,uniqueKey(key,usedLabels));
  for(const [key,count] of noteCounts)if(count===1)notes.set(key,uniqueKey(key,usedNotes));
  for(const [key,count] of metadataCounts)if(count===1)metadata.set(key,freshId());
  visit(all,node=>{
    if(typeof node.type==='string')node.id=node.type==='metadata_entry'?(metadata.get(node.id)??freshId()):freshId();
    if(typeof node.texLabel==='string'&&labels.has(node.texLabel))node.texLabel=labels.get(node.texLabel);
    if(node.type==='tex_reference'&&['ref','eqref'].includes(node.command))node.keys=node.keys.map((key:string)=>labels.get(key)??key);
    for(const field of ['affiliationIds','noteIds','authorIds'])if(Array.isArray(node[field]))node[field]=node[field].map((id:string)=>metadata.get(id)??id);
    if(['footnoteDefinition','footnoteReference'].includes(node.type)&&notes.has(node.identifier))node.identifier=notes.get(node.identifier);
  });
  return checked;
}
