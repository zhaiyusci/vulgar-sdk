import {equationNumberingEnabled} from './host-features';
import {flushSync} from 'react-dom';
import {mountApplicationEditor} from './application-editor';
import {elementById} from './dom';
import type {RenderedFormula} from './math-editor';
import {installLiveColumn} from './layout/live';
import type {PaperSnapshot} from './layout/paint';
import type {PrintLayout,PrintRenderOptions} from './print-document';

export interface DocumentEditorOptions {
  /** Called when the surface updates. Use isDirty() to check for unsaved content. */
  onDocumentChange?:()=>void;
}

export interface LiveDocumentLayout {
  /** Connected to the live page, with the host's current width and styling. */
  readonly root:HTMLElement;
  readonly formulas:ReadonlyMap<HTMLElement,RenderedFormula>;
  readonly equationNumberCount:number;
  readonly document:string;
  readonly latex:string;
}

export interface DocumentEditorSession {
  load(source:string):void;
  text(data:string):void;
  /** Capture native JSON. The host owns persistence. */
  save():string;
  markSaved(snapshot:string):void;
  exportLatex():string;
  print(layout:PrintLayout,options?:PrintRenderOptions):Promise<string>;
  exportLayout(layout?:PrintLayout,options?:PrintRenderOptions):Promise<PaperSnapshot>;
  /** Pass null to restore the application's normal document numbering. */
  setEquationNumberOffset(offset:number|null):void;
  /** Commit active math input and let a consumer read the settled live layout. */
  captureLayout<T>(capture:(layout:LiveDocumentLayout)=>T|Promise<T>):Promise<T>;
  settle():Promise<void>;
  isDirty():boolean;
  insertFormula(source:string,display?:boolean):void;
  dispose():void;
}

/** Mount on the packaged document editor page. Each page owns one live session. */
export function mountDocumentEditor(options:DocumentEditorOptions={}):DocumentEditorSession {
  return createDocumentEditor(options).session;
}

/** Integration entry for editor surfaces that share the same document session. */
export function createDocumentEditor(options:DocumentEditorOptions={}) {
  if(document.getElementById('plateMount'))throw Error('The document editor is already mounted.');
  const mount=elementById('textFlow',HTMLElement);
  const initial=mount.cloneNode(true) as HTMLElement;
  const restoreMount=()=>{
    for(const name of mount.getAttributeNames())mount.removeAttribute(name);
    for(const {name,value} of initial.attributes)mount.setAttribute(name,value);
    mount.replaceChildren(...initial.childNodes);
  };
  let application:ReturnType<typeof mountApplicationEditor>;
  try{
    application=mountApplicationEditor(()=>options.onDocumentChange?.(),{recovery:false});
  }catch(error){
    restoreMount();
    throw error;
  }
  const {host,math}=application;
  let disposed=false;
  let sourceRevision=0,equationNumberOffset:number|null=null;
  const column=installLiveColumn(mount);
  const checkMounted=()=>{
    if(disposed)throw Error('The document editor is no longer mounted.');
  };
  const finishComposition=()=>{
    if(math.hooks.isComposing())math.hooks.leave();
  };
  const load=(source:string)=>{
    checkMounted();host.openDocument(source);sourceRevision++;
  };
  const session:DocumentEditorSession={
    load,
    text(data){
      load(JSON.stringify({version:1,value:[{type:'p',children:[{text:data}]}]}));
    },
    save(){checkMounted();finishComposition();return host.serializeDocument();},
    markSaved(snapshot){checkMounted();host.markDocumentSaved(snapshot);},
    exportLatex(){checkMounted();finishComposition();host.syncMath();return host.exportLatex();},
    async print(layout,options){return (await session.exportLayout(layout,options)).html;},
    async exportLayout(layout,options){
      checkMounted();finishComposition();
      const numbering=equationNumberOffset===null?undefined:{equationNumberOffset};
      const revision=sourceRevision;
      const result=await host.exportLayout(layout,{...numbering,...options});
      checkMounted();
      if(sourceRevision!==revision)throw Error('The document changed during layout capture.');
      return result;
    },
    setEquationNumberOffset(offset){
      checkMounted();
      if(!equationNumberingEnabled||offset===equationNumberOffset)return;
      math.setEquationNumberOffset(offset);equationNumberOffset=offset;sourceRevision++;
    },
    async captureLayout(capture){
      checkMounted();
      const document=flushSync(()=>{math.hooks.leave();return host.serializeDocument();});
      const latex=host.exportLatex(),root=mount,revision=sourceRevision;
      const checkSnapshot=()=>{
        checkMounted();
        if(sourceRevision!==revision||host.serializeDocument()!==document){
          throw Error('The document changed during layout capture.');
        }
      };
      await host.whenViewReady();
      await math.hooks.renderForExport();
      await root.ownerDocument.fonts?.ready;
      checkSnapshot();
      const result=await capture({root,document,latex,...math.renderedLayout()});
      checkSnapshot();
      return result;
    },
    async settle(){checkMounted();await host.whenViewReady();await math.hooks.renderForExport();await mount.ownerDocument.fonts?.ready;},
    isDirty(){checkMounted();return host.hasUnsavedChanges();},
    insertFormula(source,display=false){checkMounted();host.insertFormula(display,source);},
    dispose(){
      if(disposed)return;
      disposed=true;column?.dispose();
      try{application.dispose();}finally{restoreMount();}
    },
  };
  return {session,application};
}
