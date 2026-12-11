import {EditorModel} from './editor-model';
import type {MathEditorHooks} from './math-editor';
import {parseDocumentEnvelope} from './plate-document';
import {PlateMathHost} from './plate-host';
import type {PrintLayout,PrintRenderOptions,RenderedPrintLayout} from './print-document';

const passiveHooks:MathEditorHooks={
  activate(){},leave(){},change(){},
  async renderForExport(){},
  isComposing:()=>false,
  pendingMathSnapshot:()=>undefined,
};

async function renderDocument<T>(source:string,capture:(host:PlateMathHost)=>Promise<T>):Promise<T>{
  const initialDocument=parseDocumentEnvelope(source),mount=document.createElement('div');
  mount.setAttribute('aria-hidden','true');
  mount.style.cssText='position:fixed;left:-20000px;top:0;visibility:hidden;pointer-events:none';
  document.body.append(mount);
  let host:PlateMathHost|undefined;
  try{
    host=new PlateMathHost(mount,new EditorModel(),passiveHooks,{initialDocument,recovery:false,readOnly:true});
    return await capture(host);
  }finally{
    try{host?.destroy();}finally{mount.remove();}
  }
}

/** Render native document JSON without mounting an editing session or touching drafts. */
export function renderDocumentPrintHtml(source:string,layout:PrintLayout,options:PrintRenderOptions={}):Promise<string>{
  return renderDocument(source,host=>host.exportPrintHtml(layout,options));
}

export function captureDocumentPrintLayout<T>(source:string,layout:PrintLayout,options:PrintRenderOptions,capture:(view:RenderedPrintLayout)=>T|Promise<T>):Promise<T>{
  return renderDocument(source,host=>host.capturePrintLayout(layout,options,capture));
}
