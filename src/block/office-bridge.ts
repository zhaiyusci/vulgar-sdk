// SPDX-License-Identifier: GPL-3.0-or-later
import {equationNumberingEnabled} from '../host-features';
import type {BlockSource} from './style';

interface Surface {
  loadBlock(input:BlockSource):void;
  settle():Promise<void>;
  measureEquationNumberCount():Promise<number>;
  exportBlock(vector:boolean):Promise<object>;
  setEquationNumberPending(pending:boolean,message?:string):void;
  setEquationNumberOffset(offset:number):void;
  setFontCatalog(fonts:string[]):void;
  isDirty():boolean;
  insertFormula(source:string,display?:boolean):void;
  panel:HTMLElement;
  renderer:boolean;
  signal:AbortSignal;
}
type Packet={type:string;session?:number;data?:BlockSource;message?:string;fonts?:string[]};
interface WebView {
  postMessage(value:object):void;
  addEventListener(name:'message',listener:(event:MessageEvent<Packet>)=>void):void;
  removeEventListener(name:'message',listener:(event:MessageEvent<Packet>)=>void):void;
}

const optionalOfficeFields=['latex','bodyFont','mathFont','fontSize','layoutWidthPt',
  'paddingPt','lineSpacing','color','fillColor','borderColor','borderWidthPt'] as const;

// Only the packaged PowerPoint entry page opts in to this protocol. The SDK
// embedded in another WebView never claims the host's message channel.
export function installOfficeBridge(surface:Surface){
  const web=(window as Window&{chrome?:{webview?:WebView}}).chrome?.webview;
  const {panel,signal,renderer}=surface;
  const status=panel.querySelector<HTMLElement>('#blockStatus')!;
  const actions=panel.querySelector<HTMLElement>('.block-actions')!;
  const cancel=document.createElement('button'),write=document.createElement('button');
  cancel.id='officeCancel';cancel.textContent='关闭';cancel.style.marginLeft='auto';
  write.id='officeSave';write.textContent='写入 Office';write.disabled=true;
  if(!renderer)actions.append(cancel,write);
  let session=0,generation=0,loading=true,pending=false;
  let saveAttempt:object|undefined;
  let envelope:Record<string,unknown>={};
  function post(message:object){
    if(!web||signal.aborted)return;
    const packet={...message,session};
    if((message as Packet).type==='save'&&JSON.stringify(packet).length>12*1024*1024)
      throw Error('内容块超出写入上限。请拆分后重试。');
    web.postMessage(packet);
  }
  function lock(attempt?:object){
    saveAttempt=attempt;
    document.body.inert=!!attempt;
    write.disabled=!!attempt||loading||pending;
  }
  async function load(input:BlockSource&Record<string,unknown>){
    const current=++generation;
    loading=true;pending=equationNumberingEnabled&&!!input.equationNumberPending;lock();
    const {html,svg,vectorScene,renderOnly,formula,...normalized}=input;
    // Older Office metadata can encode omitted style fields as null.
    // Keep null mathFontSize (follow prose) and equationNumberOffset (local).
    for(const key of optionalOfficeFields)if(normalized[key]===null)delete normalized[key];
    const {equationNumberPending,...rest}=normalized;
    envelope=rest;
    surface.loadBlock(normalized);
    await surface.settle();
    if(current!==generation)return;
    loading=false;lock();
  }
  async function exportData(vector:boolean){
    const current=generation;
    if(loading)throw Error('内容块尚未加载完成。');
    const value=await surface.exportBlock(vector);
    if(current!==generation)throw Error('内容块已切换。');
    // The host may carry its own crop frame. It never changes automatic
    // editor height or the unpadded vector coordinate system.
    return {...envelope,...value,svg:null,formula:null,equationNumberPending:false};
  }
  async function save(){
    if(saveAttempt||loading)return;
    if(pending){post({type:'saveFailed'});return;}
    const attempt={};
    lock(attempt);
    try{
      post({type:'saveStarted'});status.textContent='正在生成内容块…';
      const data=await exportData(true);
      // A host error can unlock the same session and start another save
      // before this export finishes. Only the active attempt may reply.
      if(saveAttempt!==attempt)return;
      if(web){status.textContent='正在写入 Office…';post({type:'save',data});}
      else{Object.assign(window,{lastBlock:data});status.textContent='导出完成';lock();}
    }catch(error){
      if(saveAttempt!==attempt)return;
      lock();status.textContent=(error as Error).message;post({type:'saveFailed'});
    }
  }
  const receive=async({data:msg}:MessageEvent<Packet>)=>{
    if(msg.type==='fontCatalog'){if(Array.isArray(msg.fonts))surface.setFontCatalog(msg.fonts);return;}
    if(msg.type==='initialize'&&msg.session&&msg.data){
      session=msg.session;
      const current=generation+1;
      try{
        await load({...msg.data});
        if(current===generation)post({type:'initialized'});
      }catch(error){if(current===generation)post({type:'initializeFailed',message:(error as Error).message});}
      return;
    }
    if(!session||session!==msg.session||loading)return;
    if(msg.type==='equationNumberOffset'||msg.type==='equationNumberOffsetFailed'){
      const offset=msg.data?.equationNumberOffset;
      if(!equationNumberingEnabled){
        if(msg.type==='equationNumberOffset')post({type:'equationNumberOffsetApplied',data:{equationNumberOffset:offset}});
        return;
      }
      try{
        if(msg.type==='equationNumberOffsetFailed')throw Error(msg.message||'无法计算全篇公式编号。');
        if(offset==null)throw Error('公式编号偏移无效。');
        surface.setEquationNumberOffset(offset);pending=false;
        post({type:'equationNumberOffsetApplied',data:{equationNumberOffset:offset}});
      }catch(error){
        const message=(error as Error).message;pending=true;surface.setEquationNumberPending(true,message);
        if(msg.type==='equationNumberOffset')post({type:'equationNumberOffsetApplyFailed',message});
      }
      write.disabled=pending||!!saveAttempt;
    }else if(msg.type==='error'||msg.type==='typographyError'){
      if(msg.type==='error')lock();
      status.textContent=msg.message||'写入失败，请重试。';
    }
  };
  cancel.addEventListener('click',()=>post({type:'cancel'}),{signal});
  write.addEventListener('click',()=>void save(),{signal});
  const mathFont=panel.querySelector<HTMLSelectElement>('#mathFont')!;
  mathFont.addEventListener('change',()=>post({type:'typography',data:{mathFont:mathFont.value}}),{signal});
  signal.addEventListener('abort',()=>{++generation;web?.removeEventListener('message',receive);lock();},{once:true});
  Object.assign(window,{Tormulaext:{load,isDirty:surface.isDirty,save:()=>void save(),
    exportVectorBlock:()=>exportData(true),exportBlock:()=>exportData(false),
    measureEquationNumberCount:surface.measureEquationNumberCount,insertFormula:surface.insertFormula}});
  void surface.settle().then(()=>{
    if(signal.aborted)return;
    loading=false;write.disabled=!!web;
    web?.addEventListener('message',receive);
    post({type:'ready'});
  }).catch(error=>post({type:'runtimeError',message:error.message}));
}
