import {createFormulaEditorSession} from './formula-editor-session';
import {convertMath} from './tex-convert';
import {decodeFormulaFile,formulaFileExtension as extension,maxFormulaFileBytes,type FormulaFileOptions} from './math-editor-file';
import {initLocale,locale,t} from './i18n';
import {createStandaloneMathInspector} from './standalone-math-inspector';

const reloadKey='vulgar-notes.formula-editor.language-reload';
interface FileHandle {
  name:string;
  getFile():Promise<File>;
  createWritable():Promise<{write(data:string):Promise<void>;close():Promise<void>;abort():Promise<void>}>;
}
interface FilePickerWindow extends Window {
  showOpenFilePicker?:(options:unknown)=>Promise<FileHandle[]>;
  showSaveFilePicker?:(options:unknown)=>Promise<FileHandle>;
}

/** A single-formula host; it does not create a prose/document editor. */
export function mountStandaloneMathEditor(){
  const get=<T extends HTMLElement>(id:string)=>{
    const element=document.getElementById(id);if(!element)throw Error('Missing formula editor element: '+id);return element as T;
  };
  initLocale();
  for(const [selector,key] of [['.formula-file-actions','Formula file'],['#formula','Formula'],['#mathInput','Edit formula'],['#textFlow','Formula']] as const)document.querySelector(selector)?.setAttribute('aria-label',t(key));
  for(const [selector,key] of [['.formula-view-actions','Formula views'],['.inspector-tabs','Formula inspector'],['#latexSource','LaTeX source'],['#closeInspector','Close inspector']] as const)document.querySelector(selector)?.setAttribute('aria-label',t(key));
  const formula=get('formula'),preview=get('preview'),input=get<HTMLTextAreaElement>('mathInput');
  const status=get('formulaStatus'),fileName=get('formulaFileName'),language=get<HTMLSelectElement>('uiLocale');
  const actions=['newFormula','openFormula','saveFormula'].map(id=>get<HTMLButtonElement>(id));
  let initial={model:convertMath(''),display:true,numbered:false},name='',handle:FileHandle|undefined;
  let savedContentKey:string|undefined,busy=false,allowUnload=false,disposed=false;
  let session:ReturnType<typeof createFormulaEditorSession>|undefined;
  const events=new AbortController();
  const on=(element:EventTarget,type:string,fn:EventListener)=>element.addEventListener(type,fn,{signal:events.signal});
  // Only an explicit language switch uses this short-lived reload handoff.
  // Opening a fresh page always starts with an empty formula.
  try{
    const saved=sessionStorage.getItem(reloadKey);sessionStorage.removeItem(reloadKey);
    if(saved){const state=JSON.parse(saved);initial=decodeFormulaFile(state.file);name=typeof state.name==='string'?state.name:'';savedContentKey=typeof state.baseline==='string'?state.baseline:'';}
  }catch{/* An unreadable language handoff leaves the editor empty. */}
  function sync(){
    if(!session)return;
    const dirty=session.dirty;
    fileName.textContent=(name||t('Untitled formula'))+(dirty?' *':'');
    document.title=(dirty?'* ':'')+(name||t('Untitled formula'))+' — '+t('Formula editor');
    inspector.update(session.model);
  }
  const inspector=createStandaloneMathInspector({math:()=>session?.math,model:()=>session?.model??initial.model,name:()=>name,focusMath:()=>session?.focus()});
  try{
    session=createFormulaEditorSession({initial,savedContentKey,onChange:sync,sourceEditor:inspector.sourceEditor,
      elements:{formula,preview,content:get('textFlow'),input,error:get('error'),panel:get('mathPanel'),toolbar:get('insertToolbar'),
        layout:get<HTMLSelectElement>('formulaLayout'),pendingFontHint:get('pendingFontHint'),structureCount:get('structureCount'),overlayRoot:document.body}});
  }catch(error){inspector.dispose();throw error;}
  const editor=session,math=editor.math;
  const previousLoadFailure=window.mathjaxLoadFailed;
  const loadFailure=()=>math.notifyLoadFailure();window.mathjaxLoadFailed=loadFailure;
  language.value=locale;
  const pickerTypes=[{description:t('Formula file'),accept:{'application/json':[extension]}}];
  const showError=(error:unknown)=>{status.textContent=t('Could not complete the action: {error}',{error:t(error instanceof Error?error.message:String(error))});};
  const abortError=(error:unknown)=>error instanceof DOMException&&error.name==='AbortError';
  function download(text:string,downloadName:string){
    const url=URL.createObjectURL(new Blob([text],{type:'application/json;charset=utf-8'}));
    const anchor=document.createElement('a');anchor.href=url;anchor.download=downloadName;document.body.append(anchor);anchor.click();anchor.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  async function save():Promise<boolean>{
    editor.commit();const text=editor.snapshot();
    let nextHandle=handle,nextName=name||'formula'+extension;
    try{
      const pick=(window as FilePickerWindow).showSaveFilePicker;
      if(pick){
        nextHandle??=await pick.call(window,{suggestedName:nextName,types:pickerTypes});
        const writer=await nextHandle.createWritable();
        try{await writer.write(text);await writer.close();}catch(error){try{await writer.abort();}catch{}throw error;}
        nextName=nextHandle.name;
      }else download(text,nextName);
      handle=nextHandle;name=nextName;editor.markSaved(text);status.textContent=t(pick?'Formula saved.':'Formula file downloaded.');return true;
    }catch(error){if(!abortError(error))showError(error);return false;}
  }
  function confirmReplacement():Promise<'save'|'discard'|'cancel'>{
    const dialog=document.createElement('dialog');dialog.className='document-unsaved-dialog';
    const heading=document.createElement('h2');heading.textContent=t('Save changes?');
    const message=document.createElement('p');message.textContent=t('Save changes to this formula before opening another file?');
    const controls=document.createElement('div');controls.className='document-unsaved-actions';
    for(const [choice,label] of [['cancel','Cancel'],['discard','Discard'],['save','Save']] as const){const button=document.createElement('button');button.type='button';button.dataset.choice=choice;button.textContent=t(label);button.addEventListener('click',()=>dialog.close(choice));controls.append(button);}
    dialog.append(heading,message,controls);document.body.append(dialog);
    return new Promise(resolve=>{dialog.addEventListener('close',()=>{const choice=dialog.returnValue;dialog.remove();resolve(choice==='save'||choice==='discard'?choice:'cancel');},{once:true});dialog.showModal();});
  }
  /** Decode before changing the live model, including before a discard decision. */
  async function openFile(file:File,nextHandle?:FileHandle){
    if(file.size>maxFormulaFileBytes)throw Error(t('The formula file is too large.'));
    const decoded=decodeFormulaFile(await file.text());
    editor.commit();
    if(editor.dirty){
      const choice=await confirmReplacement();
      if(choice==='cancel'||choice==='save'&&!await save())return;
    }
    name=file.name;handle=nextHandle;editor.replace(decoded);status.textContent='';
  }
  const fileInput=document.createElement('input');fileInput.type='file';fileInput.accept=extension+',.json';fileInput.hidden=true;document.body.append(fileInput);
  async function run(action:()=>Promise<unknown>|unknown){
    if(busy||disposed)return;busy=true;actions.forEach(button=>button.disabled=true);
    try{await action();}catch(error){if(!abortError(error))showError(error);}
    finally{busy=false;actions.forEach(button=>button.disabled=false);}
  }
  on(fileInput,'change',()=>{const file=fileInput.files?.[0];fileInput.value='';if(file)void run(()=>openFile(file));});
  on(get('openFormula'),'click',()=>void run(async()=>{
    const pick=(window as FilePickerWindow).showOpenFilePicker;
    if(pick){const [selected]=await pick.call(window,{multiple:false,types:pickerTypes});if(selected)await openFile(await selected.getFile(),selected);}
    else fileInput.click();
  }));
  on(get('saveFormula'),'click',()=>void run(save));
  on(get('newFormula'),'click',()=>{window.open(new URL(window.location.pathname,window.location.origin).href,'_blank','noopener');});
  on(language,'change',()=>{
    try{editor.commit();sessionStorage.setItem(reloadKey,JSON.stringify({file:editor.snapshot(),baseline:editor.savedContentKey,name}));localStorage.setItem('editor.locale',language.value);allowUnload=true;window.location.reload();}
    catch(error){language.value=locale;showError(error);}
  });
  // Embedded hosts own save prompts and file shortcuts.
  if (document.body.dataset.embeddedEditor !== 'formula') {
    on(window,'beforeunload',event=>{if(!allowUnload&&editor.dirty){event.preventDefault();(event as BeforeUnloadEvent).returnValue='';}});
    on(document,'keydown',event=>{
      const key=event as KeyboardEvent;if(!(key.ctrlKey||key.metaKey)||key.altKey)return;
      if(document.querySelector('dialog[open]')&&['s','o'].includes(key.key.toLowerCase())){key.preventDefault();return;}
      if(key.key.toLowerCase()==='s'){key.preventDefault();void run(save);}
      if(key.key.toLowerCase()==='o'){key.preventDefault();get('openFormula').click();}
    });
  }
  on(preview,'pointerdown',event=>{
    const pointer=event as PointerEvent;if(pointer.button===0&&event.target instanceof Element&&!event.target.closest('.inline-formula,textarea,button')){event.preventDefault();math.hooks.activate(formula,editor.model,'end');}
  });
  // The lone formula is ready for typing as soon as the page opens.
  editor.focus();
  function replace(next:ReturnType<typeof decodeFormulaFile>){name='';handle=undefined;editor.replace(next);}
  return {math,get model(){return editor.model;},get dirty(){return editor.dirty;},openFile,save,replace,
    load(data:string){replace(decodeFormulaFile(data));},
    setLatex(source:string,options?:Partial<FormulaFileOptions>){
      editor.setLatex(source,options);name='';handle=undefined;sync();
    },
    setMathFont:editor.setMathFont,
    getContent:editor.getContent,snapshot:editor.snapshot,markSaved:editor.markSaved,focus:editor.focus,commit:editor.commit,render:editor.render,
    dispose(){
      if(disposed)return;disposed=true;events.abort();fileInput.remove();
      try{editor.dispose();}finally{inspector.dispose();if(window.mathjaxLoadFailed===loadFailure)window.mathjaxLoadFailed=previousLoadFailure;}
    },
  };
}

export const standaloneEditor=mountStandaloneMathEditor();
