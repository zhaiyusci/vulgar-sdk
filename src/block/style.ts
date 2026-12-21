// SPDX-License-Identifier: GPL-3.0-or-later
import {parseTypography,type MathFont} from '../document-typography';

/** Block height is measured from content and padding. Only width is authored. */
export interface BlockStyle {
  layoutWidthPt:number;
  fontSize:number;
  bodyFont:string;
  mathFont:MathFont;
  mathFontSize:number|null;
  paddingPt:number;
  lineSpacing:number;
  color:string;
  fillColor:string;
  borderColor:string;
  borderWidthPt:number;
  equationNumberOffset:number|null;
}
export interface BlockContext {
  blockId?:string;
  host?:string;
  objectKind?:string;
  /** Host-owned JSON. The SDK copies it and never treats its keys as layout properties. */
  metadata?:Record<string,unknown>;
}
export type BlockSource=Partial<BlockStyle>&BlockContext&{
  document?:string|null;latex?:string;kind?:'document';version?:1;equationNumberPending?:boolean;
};
export const defaults:BlockStyle={
  layoutWidthPt:360,fontSize:18,bodyFont:'',mathFont:'mathjax-newcm',mathFontSize:null,
  paddingPt:0,lineSpacing:1.2,color:'#000000',fillColor:'',
  borderColor:'#64748b',borderWidthPt:0,equationNumberOffset:null,
};
const maxEquationNumber=2147483647;
export function checkBlockEquationRange(last:number){
  if(last>maxEquationNumber)throw Error('Equation numbers exceed the supported range.');
}
export function parseStyle(input:Partial<BlockStyle>,base:BlockStyle=defaults):BlockStyle {
  const fields={...base};
  for(const key of Object.keys(defaults) as (keyof BlockStyle)[]) {
    if(input[key]!==undefined)Object.assign(fields,{[key]:input[key]});
  }
  const {layoutWidthPt:w,paddingPt:p,borderWidthPt:b,lineSpacing:l,equationNumberOffset:n}=fields;
  const range=(v:number,min:number,max:number)=>Number.isFinite(v)&&v>=min&&v<=max;
  if(!range(w,1,14400))throw Error('Invalid block width (1–14400 pt).');
  if(!range(p,0,144)||w-2*p<1)throw Error('Padding leaves no room for content.');
  if(!range(b,0,24)||!range(l,0.5,4))throw Error('Invalid block style.');
  for(const color of [fields.color,fields.borderColor,...(fields.fillColor===''?[]:[fields.fillColor])]){
    if(typeof color!=='string'||!/^#[0-9a-f]{6}$/i.test(color))throw Error('Expected a six-digit hex color.');
  }
  if(n!==null&&(!Number.isSafeInteger(n)||n<0||n>maxEquationNumber))throw Error('Invalid equation number offset.');
  const type=parseTypography(typography(fields));
  return {...fields,bodyFont:type.bodyFont};
}
export function typography(s:BlockStyle){
  return {bodyFont:s.bodyFont,bodyPt:s.fontSize,mathPt:s.mathFontSize,mathFont:s.mathFont};
}
export function readBlock(input:BlockSource){
  if(!input||typeof input!=='object'||Array.isArray(input)||(input.version!==undefined&&input.version!==1)||
    (input.kind!==undefined&&input.kind!=='document')||(input.document!=null&&typeof input.document!=='string')||
    (input.latex!==undefined&&typeof input.latex!=='string'))throw Error('Invalid content block.');
  const document=input.document||JSON.stringify({version:1,value:[{type:'p',children:[{text:''}]}]});
  const raw=JSON.parse(document);
  if(raw?.version!==1||!Array.isArray(raw.value)||!raw.value.length)throw Error('Invalid block document.');
  const type=raw?.typography===undefined?undefined:parseTypography(raw.typography);
  const base=type?{...defaults,bodyFont:type.bodyFont,fontSize:type.bodyPt,mathFont:type.mathFont,mathFontSize:type.mathPt}:defaults;
  const context:BlockContext={};
  for(const key of ['blockId','objectKind','host'] as const){
    if(input[key]==null)continue;
    if(typeof input[key]!=='string')throw Error('Invalid block context.');
    context[key]=input[key];
  }
  if(input.metadata!=null){
    if(typeof input.metadata!=='object'||Array.isArray(input.metadata))throw Error('Expected a JSON metadata object.');
    context.metadata=JSON.parse(JSON.stringify(input.metadata));
  }
  return {document,style:parseStyle(input,base),latex:input.document?'':input.latex,
    context,pending:input.equationNumberPending===true};
}
