import {createMathEditor,type MathEditorElements,type MathEditorHooks,type MathEditorOptions} from './math-editor';
import {PlateMathHost} from './plate-host';
import {elementById} from './dom';
import {documentSessionId} from './platform';
import {documentMathClipboard} from './document-math-clipboard';

function bindSelectAll(host:PlateMathHost,elements:MathEditorElements,hooks:MathEditorHooks){
  // An empty math region looks fully selected even before the first press.
  let mathSelectAll=false;
  const resetSelectAll=()=>{mathSelectAll=false;};
  const events=new AbortController();
  const capture={capture:true,signal:events.signal};
  elements.input.addEventListener('blur',resetSelectAll,capture);
  elements.input.addEventListener('input',resetSelectAll,capture);
  elements.preview.addEventListener('pointerdown',resetSelectAll,capture);
  // Catch this before Plate turns Select All into a paragraph or block-ID
  // selection. Keep native fields in the surrounding UI independent.
  document.addEventListener('keydown',event=>{
    if(event.key==='Control'||event.key==='Meta')return;
    const extend=mathSelectAll;
    resetSelectAll();
    if(event.defaultPrevented||event.isComposing||event.keyCode===229||event.altKey||event.shiftKey||
      !(event.ctrlKey||event.metaKey)||event.key.toLowerCase()!=='a'||host.readOnly||document.body.dataset.renderOnly)return;
    const {input,content}=elements;
    if(event.target===input){
      if(hooks.isComposing())return;
      if(!extend||event.repeat||input.selectionStart!==0||input.selectionEnd!==input.value.length){
        mathSelectAll=true;
        return; // Let the textarea select just the current math region.
      }
    }else if(event.target===content){
      // Plate selects the current table first, then the document.
      if(host.editor.api.above({match:{type:'table'}}))return;
    }else if(event.target===document.body){
      // A freshly loaded block intentionally has no focused field.
      if(document.body.dataset.documentView!=='editor'||document.querySelector('dialog[open]'))return;
    }else if(!(event.target instanceof HTMLElement&&event.target.matches('.inline-formula')&&content.contains(event.target)))return;
    event.preventDefault();event.stopPropagation();
    host.selectDocument();
  },capture);
  return ()=>events.abort();
}

/** Connect the math editor to the prose surface in the document page. */
export function mountApplicationEditor(onDocumentChange:()=>void,{recovery=true}:{recovery?:boolean}={}){
  const elements:MathEditorElements={
    formula:elementById('formula',HTMLElement),preview:elementById('preview',HTMLElement),
    // Plate replaces the initial mount with its inner prose surface.
    get content(){return elementById('textFlow',HTMLElement);},input:elementById('mathInput',HTMLTextAreaElement),
    error:elementById('error',HTMLElement),panel:elementById('mathPanel',HTMLElement),
    toolbar:elementById('insertToolbar',HTMLElement),layout:elementById('formulaLayout',HTMLSelectElement),
    pendingFontHint:elementById('pendingFontHint',HTMLElement),structureCount:elementById('structureCount',HTMLElement),
    overlayRoot:document.body,countLabels:[...document.querySelectorAll<HTMLElement>('[data-count-category]')],
  };
  let draft:MathEditorOptions['draft'];
  if(recovery){
    const session=documentSessionId(),key='math-editor-state'+(session?':'+session:'');
    draft={
      read:()=>sessionStorage.getItem(key)||(!session?document.getElementById('recoveredEditorState')?.textContent:null),
      write:snapshot=>sessionStorage.setItem(key,snapshot),
    };
  }
  const math=createMathEditor({elements,clipboard:documentMathClipboard,draft});
  const previousLoadFailure=window.mathjaxLoadFailed;
  window.mathjaxLoadFailed=math.notifyLoadFailure;
  const releaseMath=()=>{
    try{math.dispose();}
    finally{if(window.mathjaxLoadFailed===math.notifyLoadFailure)window.mathjaxLoadFailed=previousLoadFailure;}
  };
  try{
    const host=new PlateMathHost(elements.content,math.initialModel,{
      ...math.hooks,change:scope=>{math.hooks.change(scope);onDocumentChange();},
    },{recovery});
    try{math.connect(host);}catch(error){try{host.destroy();}catch{/* Keep the original connection error. */}throw error;}
    const releaseSelectAll=bindSelectAll(host,elements,math.hooks);
    let disposed=false;
    return {host,math,dispose(){
      if(disposed)return;disposed=true;
      releaseSelectAll();
      try{host.destroy();}finally{releaseMath();}
    }};
  }catch(error){try{releaseMath();}catch{/* Keep the original construction or connection error. */}throw error;}
}
export type ApplicationEditor=ReturnType<typeof mountApplicationEditor>;
