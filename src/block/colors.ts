// SPDX-License-Identifier: GPL-3.0-or-later
export type ColorTarget='text'|'background';
type MathColors={active():boolean;session():unknown;canApply(target:ColorTarget):boolean;canReset(target:ColorTarget):boolean;apply(color:string|null,target:ColorTarget):void;focus():void};
let current:MathColors|undefined,version=0,documentVersion=0;
const listeners=new Set<()=>void>();
function notify(){++version;listeners.forEach(listener=>listener());}
export const subscribeColors=(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener);};};
export const colorVersion=()=>version;
export const colorDocumentVersion=()=>documentVersion;
export function resetBlockColors(){++documentVersion;notify();}
export function captureMathColors(){
 const owner=current;if(!owner?.active())return;
 const session=owner.session();
 const valid=()=>current===owner&&owner.active()&&owner.session()===session;
 return {valid,canApply:(target:ColorTarget)=>valid()&&owner.canApply(target),canReset:(target:ColorTarget)=>valid()&&owner.canReset(target),
  apply:(color:string|null,target:ColorTarget)=>{if(valid()&&owner.canApply(target))owner.apply(color,target);},focus:()=>{if(valid())owner.focus();}};
}
// One color surface for prose and math. Bind to the actual active model rather
// than the first formula, and invalidate a picker when the editor changes block.
export function registerBlockMathColors(options:MathColors){
 current=options;notify();
 return {update:notify,close:notify,dispose(){if(current===options)current=undefined;notify();}};
}
