import {isImageFile} from './image-files';
import {endnoteMarkdown} from './endnote-markdown';
import {equationNumberingEnabled} from './host-features';
import {documentSessionId,draftStorage} from './platform';
import {t} from './i18n';
import React from 'react';
import {DisplayBoundaryText} from './display-boundary-text';
import {HostContext} from './plate-editor-context';
import {createRoot,type Root} from 'react-dom/client';
import {createPortal,flushSync} from 'react-dom';
import {createPlateEditor,Plate,type PlateEditor} from 'platejs/react';
import {type TElement,type Value,NodeApi,TextApi,NodeIdPlugin,assignLegacyTransforms,KEYS} from 'platejs';
import {MarkdownPlugin} from '@platejs/markdown';
import {Range,Path,type Operation} from 'slate';
import {defaultScrollSelectionIntoView,type ReactEditor} from 'slate-react';
import {EditorKit} from './components/editor/editor-kit';
import {Editor,EditorContainer} from './components/ui/editor';
import {TooltipProvider} from './components/ui/tooltip';
import {Toaster,toast} from 'sonner';
import {EditorModel,type MathItem} from './editor-model';
import type {DocumentHost,MathHostHooks,FormulaEntry} from './document-host';
import type {MathChange} from './math-editor';
import {bodyFontCss,defaultTypography,parseTypography,mathFontOrDefault,type DocumentTypography} from './document-typography';
import {documentStorageKey,formulaNode,isFormula,newId,plateLatex,restoreDocumentEnvelope,parseDocumentEnvelope,isBlankDocument,type DocumentEnvelope,type FormulaNode} from './plate-document';
import {convertMath} from './tex-convert';
import {normalizeMathSource} from './tex-import';
import {endnoteItems,referenceTargets,renderedEquationNumber,resolveReferenceTargets,validReferenceKey,type ReferenceNode} from './references';
import {DocumentZoomSurface} from './components/ui/document-zoom-surface';
import {DocumentZoomControls} from './components/ui/document-zoom-controls';
import {DocumentContentComparison} from './document-content-comparison';
import {registerDocumentDraftProducer} from './document-draft-store';
import {hasNativeClipboard,readNativeClipboard,writeNativeClipboard,nativeClipboardHtml,captureDocumentFragment,cloneDocumentFragment,plainLegacyReferences} from './native-clipboard';
import {documentClipboardHtml,documentClipboardText,prepareClipboardHtml,restoreClipboardMath} from './document-clipboard-format';
import {documentOutline} from './document-outline';
import type {HtmlExportFormula,HtmlExportLink} from './html-export';
import type {PrintLayout,PrintRenderOptions,RenderedPrintLayout} from './print-document';
import {structuredTex} from './structured-tex';
import {formulaTypesetSource} from './formula-typeset-source';
import {equationNumbering} from './math-equation-numbering';
import {effectiveFormulaLayoutType} from './formula-layouts';
import {standaloneMathEnvironmentBounds} from './tex-display-environment';
import {formulaLocations} from './formula-locations';
import {ProofreadingController} from './proofreading-controller';
import {resetBlockColors} from './block/colors';

// Marks on text leaves have no effect on TeX, numbering or the document
// measure. Font size changes on a formula are observed by its own mount.
const textMarks=new Set(['bold','italic','underline','strikethrough','code','subscript','superscript',
  'highlight','kbd','color','backgroundColor','fontSize','fontFamily']);

/** Plate may implement a single input at a mark boundary by inserting a
 * text leaf, then merging it into the next leaf. No formula moved or changed. */
function documentChangeKind(operations:readonly Operation[]):'text'|'selection'|'other'{
  if(!operations.length)return 'other';
  let text=false;
  for(const operation of operations){
    if(operation.type==='insert_text'||operation.type==='remove_text'||
      operation.type==='set_node'&&Object.keys({...operation.properties,...operation.newProperties}).every(key=>textMarks.has(key))||
      (operation.type==='insert_node'||operation.type==='remove_node')&&TextApi.isText(operation.node)||
      (operation.type==='split_node'||operation.type==='merge_node')&&!('type' in operation.properties))text=true;
    else if(operation.type!=='set_selection')return 'other';
  }
  return text?'text':'selection';
}

/** Paragraph splits move existing math mounts but never alter the saved
 * formula trees. Check geometry after React commits without restoring models. */
function paragraphEdit(op:Operation){
  switch(op.type){
    case 'set_selection':case 'insert_text':case 'remove_text':return true;
    case 'split_node':case 'merge_node':return !('type' in op.properties)||op.properties.type==='p';
    case 'insert_node':case 'remove_node':
      return TextApi.isText(op.node)||'type' in op.node&&op.node.type==='p'&&'children' in op.node&&op.node.children.every(child=>TextApi.isText(child));
    default:return false;
  }
}

// At the start of a leaf Chromium can collapse the selection on its span
// after Backspace. The span boundary has an empty rectangle, so give Slate
// the equivalent text point for scrolling without changing the selection.
const scrollTextSelection:NonNullable<React.ComponentProps<typeof Editor>['scrollSelectionIntoView']>=(editor,range)=>{
  const node=range.startContainer;
  if(range.collapsed&&node.nodeType===Node.ELEMENT_NODE&&range.startOffset===0&&node.firstChild?.nodeType===Node.TEXT_NODE){
    range=range.cloneRange();
    range.setStart(node.firstChild,0);
    range.collapse(true);
  }
  // Plate types this callback with its base Editor interface. The live
  // editor passed by Editable also implements Slate's React extensions.
  defaultScrollSelectionIntoView(editor as unknown as ReactEditor,range);
};

function hasEmptyTrailingParagraph(value:Value):boolean {
  const last=value.at(-1);
  return last?.type==='p'&&last.children.length===1&&last.children[0].text==='';
}

interface PlateHostOptions {
  recovery?:boolean;
  readOnly?:boolean;
  initialDocument?:DocumentEnvelope;
}

export class PlateMathHost implements DocumentHost {
  readonly editor:PlateEditor;
  readonly models=new Map<string,EditorModel>();
  readonly mounts=new Map<string,HTMLElement>();
  readonly root:Root;
  readonly proofreader:ProofreadingController;
  private renderFailure:unknown;
  private syncing=false;
  private initialized=false;
  private pendingChange:MathChange|undefined;
  private savedDocument='';
  private savedContent:DocumentContentComparison|undefined;
  private recoveryTimer:ReturnType<typeof setTimeout>|undefined;
  private recoverySuspended=false;
  private unregisterDraftProducer:(()=>void)|undefined;
  private serializedCache:{value:Value;legacyFields?:Record<string,unknown>;envelope:ReturnType<PlateMathHost['envelope']>;compact:string;pretty?:string}|undefined;
  private snapshotRoots=new Map<string,string>();
  private checkedFormulaSources=new Set<string>();
  private objectIds=new WeakMap<Value,Map<string,number[]>>();
  private lastLocation?:{id:string;path:number[]};
  private emptyEndnoteTail=false;
  private formulaMigrations=new Map<string,{before?:string;source:string;after:string;id:string;numbered:boolean;afterSource?:string;display?:boolean}[]>();
  private activeFormula:HTMLElement|undefined;
  private selectedMath=new Set<string>();
  private wholeSelection:Range|null=null;
  private pendingActivation=new Set<string>();
  private legacyFields:Record<string,unknown>|undefined;
  private equationNumbers:ReadonlyMap<string,string>=new Map();
  private numberListeners=new Set<()=>void>();
  subscribeEquationNumbers=(listener:()=>void)=>{this.numberListeners.add(listener);return ()=>{this.numberListeners.delete(listener);};};
  getEquationNumbers=()=>this.equationNumbers;
  // Keep host offsets and TeX tags out of the editable document and its undo stack.
  updateEquationNumbers(){
    const next=new Map<string,string>();
    for(const [id,element] of this.mounts){
      if(element.dataset.texLabel)next.set(id,renderedEquationNumber(element));
    }
    if(next.size===this.equationNumbers.size&&[...next].every(([id,number])=>this.equationNumbers.get(id)===number))return;
    this.equationNumbers=next;
    flushSync(()=>{for(const notify of this.numberListeners)notify();});
  }
  typography:DocumentTypography=defaultTypography;
  private typeListeners=new Set<()=>void>();
  subscribeTypography=(listener:()=>void)=>{this.typeListeners.add(listener);return ()=>{this.typeListeners.delete(listener);};};
  getTypography=()=>this.typography;
  setTypography(value:DocumentTypography){
    if(this.readOnly||!this.applyTypography(value))return;
    this.save();this.scheduleChange();
  }
  private applyTypography(value:DocumentTypography){
    const next=parseTypography(value);
    if(JSON.stringify(next)===JSON.stringify(this.typography))return false;
    this.typography=next;this.serializedCache=undefined;
    this.styleDocument();for(const listener of this.typeListeners)listener();return true;
  }
  private styleDocument(){
    const surface=this.mount.querySelector<HTMLElement>('.document-zoom-surface');
    if(!surface)return;
    const {bodyFont,bodyPt,mathFont,mathPt}=this.typography;
    surface.dataset.mathFont=mathFontOrDefault(mathFont);surface.dataset.typeSizes=bodyPt+'-'+mathPt;
    surface.style.setProperty('--vn-body-font',bodyFontCss(bodyFont));
    surface.style.setProperty('--vn-body-size',bodyPt===12?'':bodyPt+'pt');
    surface.style.setProperty('--vn-math-size',mathPt===null?'':mathPt+'pt');
  }
  private clipboardDocumentId=newId();
  private clipboardCopySucceeded=false;
  private envelope(){
    const typography=JSON.stringify(this.typography)===JSON.stringify(defaultTypography)?{}:{typography:this.typography};
    return {version:1,...typography,value:this.editor.children,...this.legacyFields};
  }
  get readOnlyView(){return this.options.readOnly===true;}
  get blockEditor(){return this.mount.ownerDocument.body.dataset.embeddedEditor==='block';}
  get readOnly(){return this.readOnlyView||this.mount.querySelector('[data-slate-editor]')?.getAttribute('contenteditable')==='false';}
  constructor(readonly mount:HTMLElement,initial:EditorModel,private hooks:MathHostHooks,private options:PlateHostOptions={}){
    const recover=options.recovery!==false;
    const restored=options.initialDocument??(recover?restoreDocumentEnvelope(initial):parseDocumentEnvelope('{"version":1,"value":[{"type":"p","children":[{"text":""}]}]}'));
    this.typography=restored.typography??defaultTypography;this.legacyFields=restored.legacyFields;
    this.editor=createPlateEditor({plugins:EditorKit,value:restored.value,navigationFeedback:false,chunking:{chunkSize:32}});
    // List normalization probes the next sibling after every insertion.
    // Plate catches a missing path, but Slate first stringifies the entire
    // editor for the exception. Avoid quadratic work on loads and appends.
    const nodeAt=this.editor.api.node;
    this.editor.api.node=(at,options)=>{
      if(!options&&Path.isPath(at)&&at.length===1&&at[0]>=this.editor.children.length)return;
      return nodeAt(at,options);
    };
    this.ensureFormulas();
    const originalNormalize=this.editor.tf.normalizeNode.bind(this.editor);
    this.editor.tf.normalizeNode=entry=>{
      const [node,path]=entry;
      if(path.length===0){
        const emptyTail=hasEmptyTrailingParagraph(this.editor.children);
        const tailChanged=emptyTail!==this.emptyEndnoteTail;
        this.emptyEndnoteTail=emptyTail;
        // Typing into the trailing empty paragraph makes it ordinary prose;
        // references must move after it. The normalized reference group, if
        // present, is immediately before that paragraph; no full scan is needed
        // for the first keystroke in a document without editable references.
        const beforeTail=this.editor.children.at(-2);
        const referenceTail=beforeTail?.type===KEYS.footnoteDefinition;
        if(!this.syncing&&(tailChanged&&referenceTail||documentChangeKind(this.editor.operations)==='other')&&this.groupEndnotes())return;
      }
      if(!this.syncing&&'type' in node&&(isFormula(node)||node.type==='float')){
        const n=node as FormulaNode;
        if(!n.id||this.duplicateObject(n.id,path)){this.editor.tf.setNodes({id:newId()},{at:path});return;}
      }
      originalNormalize(entry);
    };
    // Slate's normalization loop also calls its legacy entry point.
    assignLegacyTransforms(this.editor,{normalizeNode:this.editor.tf.normalizeNode});
    if(!this.readOnlyView)this.installClipboard();
    this.editor.tf.withoutSaving(()=>this.editor.tf.normalize({force:true}));
    // Recovery is not a file save. The lifecycle restores a real saved baseline
    // after construction; otherwise restored content remains unsaved.
    this.savedDocument=(!restored.typography&&!restored.legacyFields&&isBlankDocument(this.editor.children))?JSON.stringify(this.envelope(),null,2):JSON.stringify({version:1,value:[{type:'p',children:[{text:''}]}]},null,2);
    this.proofreader=new ProofreadingController(this.editor,mount,()=>this.readOnly);
    mount.removeAttribute('contenteditable');mount.removeAttribute('role');mount.removeAttribute('aria-label');
    if(!this.readOnlyView)mount.id='plateMount';
    this.root=createRoot(mount,{onUncaughtError:error=>{
      this.renderFailure=error;this.initialized=false;
      if(recover){
        try{draftStorage().setItem(documentStorageKey+'-render-recovery',JSON.stringify(this.envelope()));}catch{}
        queueMicrotask(()=>window.dispatchEvent(new CustomEvent('vulgar-document-render-error',{detail:{error:String(error),stack:error instanceof Error?error.stack:undefined}})));
      }
    }});
    const zoomDock=this.readOnlyView?null:document.getElementById('documentZoomDock');
    flushSync(()=>this.root.render(<HostContext.Provider value={this}><TooltipProvider><Plate editor={this.editor} readOnly={this.readOnlyView} onChange={()=>this.changed()}>
      <EditorContainer><DocumentZoomSurface><Editor autoFocus={!this.readOnlyView&&recover&&documentSessionId()!==null} scrollSelectionIntoView={this.scrollSelection} renderText={props=><DisplayBoundaryText {...props} />} id={this.readOnlyView?undefined:"textFlow"} aria-label={t("Body")} placeholder={t("Type here…")}
        onPointerDown={e=>{if(!(e.target as Element).closest('.inline-formula')){this.activeFormula=undefined;this.hooks.leave();}}}
        onFocus={()=>{this.activeFormula=undefined;this.hooks.leave();}}
        onKeyDownCapture={e=>this.captureKey(e)} onKeyUpCapture={e=>this.finishNavigation(e)}
        onKeyDown={e=>this.keyDown(e)} onCut={e=>this.cut(e)} /></DocumentZoomSurface></EditorContainer>
      {zoomDock&&createPortal(<DocumentZoomControls />,zoomDock)}
    </Plate>{!this.readOnlyView&&<Toaster />}</TooltipProvider></HostContext.Provider>));
    if(this.renderFailure!==undefined){this.proofreader.destroy();this.root.unmount();throw this.renderFailure;}
    this.styleDocument();this.initialized=true;this.persist();
    if(recover)this.unregisterDraftProducer=registerDocumentDraftProducer(()=>{
      if(this.recoveryTimer!==undefined)this.saveNow();
    });
  }
  /** Keep Slate's fragment selection and history, without copying rendered math DOM. */
  private installClipboard(){
    const editor=this.editor,insertData=editor.tf.insertData.bind(editor);
    editor.tf.setFragmentData=(data)=>{
      this.clipboardCopySucceeded=false;
      if(!editor.selection||Range.isCollapsed(editor.selection)&&!editor.api.above({match:node=>'type' in node&&editor.api.isVoid(node as TElement),voids:true}))return;
      try{
        this.syncMath();
        const value=editor.api.getFragment() as Value;
        if(!value.length)return;
        const fragment=captureDocumentFragment(value,editor.children,this.clipboardDocumentId);
        // Native data is the authority; these two standard formats are portable
        // fallbacks for other applications and browsers that remove custom MIME.
        const html=nativeClipboardHtml(fragment,documentClipboardHtml(value));
        data.setData('text/plain',documentClipboardText(value));
        data.setData('text/html',html);
        writeNativeClipboard(data,fragment);this.clipboardCopySucceeded=true;
      }catch{toast.error(t('This selection could not be copied safely. The document has not been changed.'));}
    };
    const insert=(value:Value,endnoteDefinitions:Value=[])=>{
      editor.tf.withNewBatch(()=>editor.tf.withoutNormalizing(()=>{
        if(!editor.selection)editor.tf.select(editor.api.end([]));
        editor.tf.insertFragment(plainLegacyReferences(value));
        if(endnoteDefinitions.length)editor.tf.insertNodes(plainLegacyReferences(endnoteDefinitions),{at:[editor.children.length]});
      }));
    };
    const plain=(data:DataTransfer)=>{
      const source=data.getData('text/plain');
      if(source)insert(source.split(/\r\n|\r|\n/).map(text=>({type:'p',children:[{text}]})));
    };
    editor.tf.insertData=(data)=>{
      if(this.readOnly)return;
      const fragment=readNativeClipboard(data);
      if(fragment?.kind==='document'){
        // Prepare a detached fragment before modifying the editor.
        let cloned;
        try{cloned=cloneDocumentFragment(fragment,editor.children,{sameDocument:fragment.sourceDocumentId===this.clipboardDocumentId});}
        catch{toast.error(t('This clipboard fragment could not be pasted safely. The document has not been changed.'));return;}
        insert(cloned.value,cloned.endnoteDefinitions);return;
      }
      if(fragment?.kind==='math'){
        const model=new EditorModel();model.restore(fragment.snapshot);
        insert([{type:'p',children:[{text:''},formulaNode(model),{text:''}]}]);return;
      }
      // A corrupt native payload must never partially enter Slate or silently
      // fall through to a stale HTML rendition of the same clipboard content.
      if(hasNativeClipboard(data)){plain(data);return;}
      const html=data.getData('text/html');
      if(html){
        const prepared=prepareClipboardHtml(html);
        const value=restoreClipboardMath(editor.api.html.deserialize({element:prepared.html}) as Value,prepared.math,(source,display)=>formulaNode(this.sourceModel(source),display));
        if(value.length){insert(value);return;}
      }
      if(data.getData('text/plain')){plain(data);return;}
      // A browser can deliver files via beforeinput without a paste event.
      // Keep the image handler, including for a mixed clipboard.
      if(data.files?.length){
        const files=Array.from(data.files).filter(isImageFile);
        if(!files.length)return;
        if(files.length!==data.files.length){
          const images=new DataTransfer();
          for(const file of files)images.items.add(file);
          insertData(images);
          return;
        }
      }
      insertData(data);
    };
    // React/Slate clipboard events call the legacy entry points as well.
    assignLegacyTransforms(editor,{setFragmentData:editor.tf.setFragmentData,insertData:editor.tf.insertData});
  }
  private sourceModel(source:string):EditorModel {
    return convertMath(source);
  }
  private cut(event:React.ClipboardEvent){
    const selection=this.editor.selection;if(this.readOnly||!selection)return;
    const object=Range.isCollapsed(selection)?this.editor.api.above({match:node=>'type' in node&&this.editor.api.isVoid(node as TElement),voids:true}):undefined;
    if(Range.isCollapsed(selection)&&!object)return;
    // Plate's handler pipe treats propagation, rather than preventDefault
    // alone, as handled. Stop it even when clipboard writing fails, otherwise
    // Slate's default cut would still delete the original selection.
    event.preventDefault();event.stopPropagation();
    this.editor.tf.setFragmentData(event.clipboardData,'cut');
    if(!this.clipboardCopySucceeded)return;
    this.editor.tf.withNewBatch(()=>{
      if(object)this.editor.tf.removeNodes({at:object[1]});
      else this.editor.tf.deleteFragment();
    });
  }
  /** Endnotes follow the body in first-reference order. */
  private groupEndnotes():boolean {
    const entries=endnoteItems(this.editor.children);
    if(!entries.length)return false;
    const trailing=()=>hasEmptyTrailingParagraph(this.editor.children);
    const start=this.editor.children.length-(trailing()?1:0)-entries.length;
    if(entries.every(({path},index)=>path.length===1&&path[0]===start+index))return false;
    const refs=entries.map(({path})=>this.editor.api.pathRef(path));
    try{
      this.editor.tf.withoutNormalizing(()=>{
        for(const ref of refs){
          if(!ref.current)continue;
          // move_node's destination is measured after removing its source.
          const destination=this.editor.children.length-(trailing()?1:0)-(ref.current.length===1?1:0);
          if(!Path.equals(ref.current,[destination]))this.editor.tf.moveNodes({at:ref.current,to:[destination]});
        }
      });
    }finally{refs.forEach(ref=>ref.unref());}
    return true;
  }
  private duplicateObject(id:string,path:number[]){
    // A forced normalization visits every equation. Index this immutable
    // Slate value once, including floats which share the same ID namespace.
    const value=this.editor.children;
    let first=this.objectIds.get(value);
    if(!first){
      first=new Map<string,number[]>();
      for(const [other,at] of NodeApi.nodes(this.editor)){
        if('type' in other&&(isFormula(other)||other.type==='float')&&typeof other.id==='string'&&!first.has(other.id))first.set(other.id,at);
      }
      this.objectIds.set(value,first);
    }
    const earlier=first.get(id);
    return !!earlier&&Path.compare(earlier,path)<0;
  }
  private ensureFormulas(){
    // A batch of derived snapshots does not need an endnote and identity
    // pass after each individual equation.
    this.editor.tf.withoutNormalizing(()=>this.migrateFormulas());
  }
  private migrateFormulas(){
    for(const [raw,path] of NodeApi.nodes(this.editor)){
      if(!('type' in raw)||!isFormula(raw))continue;
      const node=raw as FormulaNode;
      const id=node.id||newId();
      // Raw components are retried once per loaded/new formula, never for
      // every caret move or keystroke in a large document.
      if(node.snapshot&&this.checkedFormulaSources.has(id))continue;
      this.checkedFormulaSources.add(id);
      let model:EditorModel,upgraded=false,layoutMigrated=false;
      if(!node.snapshot){model=this.sourceModel(node.texExpression||'');upgraded=true;}
      else{
        model=new EditorModel();model.restore(node.snapshot);
        layoutMigrated=this.snapshotContent(model.snapshot())!==this.snapshotContent(node.snapshot);
        upgraded=layoutMigrated;
        const raw=[...model.nodes.values()].filter(item=>item.type==='source-tex');
        const comparable=(items:MathItem[])=>JSON.stringify(items,(key,value)=>key==='id'||key==='label'?undefined:value);
        for(const item of raw){
          const parent=model.parents.get(item.regions[0].id);if(!parent)continue;
          const parsed=this.sourceModel(item.regions[0].items.join(''));
          // An opaque fallback alone is no progress. Retain its IDs and source
          // cursor rather than repeatedly replacing it with another fallback.
          if(comparable([item])===comparable(parsed.root.items))continue;
          // A whole display environment can replace the whole formula only.
          // Keep an embedded source fragment intact instead of nesting it.
          if((parsed.formulaLayout()||standaloneMathEnvironmentBounds(item.regions[0].items.join('')))&&
            (parent.region!==model.root||parent.region.items.length!==1))continue;
          const cursor={...model.cursor};
          model.setCursor(parent.region.id,parent.index+1,parent.index);
          model.replaceFragment(parsed.root.items);upgraded=true;
          if(model.regions.has(cursor.region))model.setCursor(cursor.region,cursor.offset,cursor.anchor);
        }
      }
      // Older files may contain just the editable snapshot. The print and
      // reference paths read texExpression, so recover missing source once.
      const generated=model.exportLatex();
      const restoreSource=!!node.snapshot&&!node.texExpression?.trim()&&!!generated.trim();
      const standalone=!!model.formulaLayout()||!!standaloneMathEnvironmentBounds(generated);
      const display=standalone?true:node.display;
      if(display!==node.display||restoreSource)upgraded=true;
      if(!upgraded)continue;
      model.undoStack=[];model.redoStack=[];
      const snapshot=model.snapshot();
      const key=node.id||'path:'+path.join('.');
      const afterSource=layoutMigrated||restoreSource?generated:node.texExpression;
      this.formulaMigrations.set(key,[...(this.formulaMigrations.get(key)??[]),{before:node.snapshot,source:node.texExpression,after:snapshot,id,numbered:node.numbered!==false,afterSource,display}]);
      this.models.set(id,model);
      if(this.initialized&&!afterSource)this.pendingActivation.add(id);
      // This is a derived editing representation, not an edit to the source.
      this.editor.tf.withoutSaving(()=>this.editor.tf.setNodes({id,snapshot,texExpression:afterSource,numbered:node.numbered!==false,...(display!==undefined?{display}:{})},{at:path}));
    }
  }
  // Apply selection paint to existing math mounts. A single range update
  // avoids rendering an entire React subtree for every selected equation.
  private updateMathSelection(){
    const selection=this.editor.selection;
    if(!selection&&!this.selectedMath.size)return;
    const next=new Set<string>();
    if(selection&&this.mounts.size){
      if(selection===this.wholeSelection){
        for(const id of this.mounts.keys())next.add(id);
      }else{
        for(const [node] of this.editor.api.nodes<FormulaNode>({at:selection,match:isFormula,voids:true}))next.add(node.id);
      }
    }
    for(const id of next)if(!this.selectedMath.has(id))this.mounts.get(id)?.setAttribute('data-formula-selected','true');
    for(const id of this.selectedMath)if(!next.has(id))this.mounts.get(id)?.removeAttribute('data-formula-selected');
    this.selectedMath=next;
  }
  attach(node:FormulaNode,element:HTMLElement){
    this.mounts.set(node.id,element);
    if(this.selectedMath.has(node.id))element.dataset.formulaSelected='true';
    else delete element.dataset.formulaSelected;
    if(this.readOnlyView)return;
    if(node.snapshot){
      let model=this.models.get(node.id);
      if(!model){model=new EditorModel();this.models.set(node.id,model);}
      const unchanged=model.snapshot()===node.snapshot;
      if(!unchanged)model.restore(node.snapshot);
      if(this.pendingActivation.delete(node.id))queueMicrotask(()=>{if(element.isConnected)this.enter(element,'start');});
      else if(unchanged&&this.hooks.remount?.(element,model))return;
    }else{
      // Unsupported imported TeX is retained verbatim, never silently rewritten.
      element.textContent='\\('+node.texExpression+'\\)';
      element.title='此导入公式保留原始 LaTeX；尚不能转换为结构化编辑。';
      if(window.ready)void MathJax.typesetPromise([element]).finally(()=>MathJax.typesetClear([element]));
    }
    this.scheduleChange();
  }
  detach(element:HTMLElement){if(element&&this.mounts.get(element.dataset.mathId!)===element)this.mounts.delete(element.dataset.mathId!);}
  private scheduleChange(scope:MathChange='document'){
    const pending=this.pendingChange;
    if(pending){
      if(pending==='prose')this.pendingChange=scope;
      else if(scope!=='prose'&&scope!==pending)this.pendingChange='document';
      return;
    }
    this.pendingChange=scope;
    queueMicrotask(()=>{
      const change=this.pendingChange;
      this.pendingChange=undefined;
      if(this.initialized)this.hooks.change(change);
    });
  }
  private editedFormula(operations:readonly Operation[]){
    let path:number[]|undefined;
    for(const op of operations){
      if(op.type==='set_selection')continue;
      if(op.type!=='set_node'||path&&!Path.equals(path,op.path)||
        !('snapshot' in op.newProperties)||!Object.keys({...op.properties,...op.newProperties})
          .every(key=>key==='snapshot'||key==='texExpression'))return;
      path=op.path;
    }
    const node=path&&this.editor.api.node<FormulaNode>(path)?.[0];
    if(!node||!isFormula(node)||!node.snapshot||!this.checkedFormulaSources.has(node.id))return;
    const model=this.models.get(node.id),element=this.mounts.get(node.id);
    if(!model||!element?.isConnected)return;
    // Slate may replay the exact same operation object during redo. Compare
    // the resulting content, never the identity of a previously seen write.
    const snapshot=model.snapshot();
    if(snapshot!==node.snapshot&&this.snapshotContent(snapshot)!==this.snapshotContent(node.snapshot))model.restore(node.snapshot);
    return element;
  }
  private changed(){
    if(this.initialized&&!this.readOnlyView)this.updateMathSelection();
    if(this.initialized)this.proofreader.changed(this.editor.operations);
    if(!this.initialized||this.syncing)return;
    const operations=this.editor.operations;
    const kind=documentChangeKind(operations);
    if(kind!=='selection')this.save();
    if(kind!=='other'){this.scheduleChange('prose');return;}
    const formula=this.editedFormula(operations);
    if(formula){this.scheduleChange(formula);return;}
    const paragraph=operations.length>0&&operations.every(paragraphEdit);
    if(!paragraph){
      this.ensureFormulas();
      // Document undo/redo is authoritative before the next math repaint.
      for(const [n] of formulaLocations(this.editor.children)){
        const m=this.models.get(n.id);
        // Cursor/selection belongs to the live math editor. A prose selection or
        // repaint must not restore an older cursor from the saved node snapshot.
        if(m&&n.snapshot&&this.snapshotContent(m.snapshot())!==this.snapshotContent(n.snapshot))m.restore(n.snapshot);
      }
    }
    // A plain top-level paragraph preserves document order and measure.
    // React reattaches any moved mounts, where their metrics are checked.
    const plain=paragraph&&!this.blockEditor&&operations.every(op=>{
      if(op.type!=='split_node'&&op.type!=='merge_node'||!('type' in op.properties))return true;
      return op.path.length===1&&Object.keys(op.properties).every(key=>key==='id'||key==='type');
    });
    this.scheduleChange(plain?'prose':'document');
  }
  entries():FormulaEntry[]{
    if(!this.models.size)return [];
    return formulaLocations(this.editor.children).flatMap(([node])=>{
      const element=this.mounts.get(node.id),model=this.models.get(node.id);
      return model&&element?.isConnected&&this.mount.contains(element)?[{element,model}]:[];
    });
  }
  private locate(element:HTMLElement):[FormulaNode,number[]]|undefined {
    const id=element.dataset.mathId;if(!id)return;
    const last=this.lastLocation;
    if(last?.id===id&&this.editor.api.hasPath(last.path)){
      const node=this.editor.api.node<FormulaNode>(last.path)?.[0];
      if(node&&isFormula(node)&&node.id===id)return [node,[...last.path]];
    }
    const found=formulaLocations(this.editor.children).find(([node])=>node.id===id);
    if(!found)return;
    this.lastLocation={id,path:[...found[1]]};
    return [found[0],[...found[1]]];
  }
  private save(){
    if(this.options.recovery===false||this.recoveryTimer!==undefined||!this.initialized||this.recoverySuspended)return;
    // A bounded batch: continuous typing cannot postpone recovery indefinitely.
    this.recoveryTimer=setTimeout(()=>{this.recoveryTimer=undefined;if(this.initialized)this.saveNow();},250);
  }
  private serialized(pretty=false):string {
    let cached=this.serializedCache;
    if(!cached||cached.value!==this.editor.children||cached.legacyFields!==this.legacyFields){
      const envelope=this.envelope();
      cached=this.serializedCache={value:this.editor.children,legacyFields:this.legacyFields,envelope,compact:JSON.stringify(envelope)};
    }
    return pretty?(cached.pretty??=JSON.stringify(cached.envelope,null,2)):cached.compact;
  }
  private saveNow(){
    if(this.options.recovery===false)return;
    if(this.recoveryTimer!==undefined){clearTimeout(this.recoveryTimer);this.recoveryTimer=undefined;}
    try{
      const storage=draftStorage(),source=this.serialized();
      if(storage.getItem(documentStorageKey)!==source){storage.setItem(documentStorageKey,source);storage.setItem(documentStorageKey+'-updated-at',String(Date.now()));}
    }catch{const error=document.getElementById('error');if(error)error.textContent=t('Recovery storage is full. Please save the document to a file.');}
  }
  cancelPendingRecovery(){
    this.recoverySuspended=true;
    if(this.recoveryTimer!==undefined){clearTimeout(this.recoveryTimer);this.recoveryTimer=undefined;}
  }
  private snapshotContent(snapshot:string):string {
    let content=this.snapshotRoots.get(snapshot);
    if(content===undefined){
      content=JSON.stringify(JSON.parse(snapshot).root);
      if(this.snapshotRoots.size>=256)this.snapshotRoots.clear();
      this.snapshotRoots.set(snapshot,content);
    }
    return content;
  }
  private synchronizeMath(includeCursor:boolean,element?:HTMLElement):boolean {
    if(this.syncing||!this.initialized)return false;
    if(!this.models.size)return false;
    this.syncing=true;
    let changed=false;
    try{
      const target=element&&this.locate(element);
      if(element&&!target)return false;
      for(const [node,path] of target?[target]:formulaLocations(this.editor.children)){
        const model=this.models.get(node.id);if(!model)continue;
        const snapshot=model.snapshot();if(snapshot===node.snapshot)continue;
        const contentChanged=!node.snapshot||this.snapshotContent(snapshot)!==this.snapshotContent(node.snapshot);
        if(!contentChanged&&!includeCursor)continue;
        const texExpression=contentChanged?model.exportLatex():node.texExpression;
        const display=contentChanged&&(!!model.formulaLayout()||!!standaloneMathEnvironmentBounds(texExpression));
        const set=()=>this.editor.tf.setNodes({snapshot,...(contentChanged?{texExpression,...(display?{display:true}:{})}:{})},{at:[...path]});
        if(!contentChanged)this.editor.tf.withoutSaving(set);
        else this.editor.tf.withNewBatch(set);
        changed=true;
      }
    }finally{this.syncing=false;}
    return changed;
  }
  syncMath(element?:HTMLElement){
    if(this.synchronizeMath(false,element))this.save();
  }
  persist(element?:HTMLElement){
    if(this.syncing||!this.initialized)return;
    this.recoverySuspended=false;
    this.synchronizeMath(true,element);this.saveNow();
  }
  exportLatex(){return plateLatex(this.editor.children as Value);}
  serializeDocument(){this.persist();return this.serialized(true);}
  hasUnsavedChanges(){
    this.syncMath();
    this.savedContent??=new DocumentContentComparison(this.savedDocument);
    return !this.savedContent.isEqual(this.envelope());
  }
  markDocumentSaved(source:string){
    // The usual acknowledgement is our own serialization. Validate an
    // older or external one before changing either part of the baseline.
    if(source!==this.serializedCache?.pretty&&source!==this.serializedCache?.compact)parseDocumentEnvelope(source);
    // Recovery can restore a saved baseline from an older converter version.
    // Upgrade only the exact old state we just migrated; unsaved source/tree
    // edits keep comparing against their actual saved original.
    const baseline=JSON.parse(source);
    const visit=(nodes:any[],parent:number[]=[])=>nodes.forEach((node,index)=>{
      const path=[...parent,index];
      if(isFormula(node)){
        for(const migration of this.formulaMigrations.get(node.id||'path:'+path.join('.'))??[]){
          const sameSnapshot=migration.before===undefined?node.snapshot===undefined:typeof node.snapshot==='string'&&this.snapshotContent(node.snapshot)===this.snapshotContent(migration.before);
          if(node.texExpression===migration.source&&sameSnapshot){node.snapshot=migration.after;node.id=migration.id;node.numbered=migration.numbered;if(migration.afterSource!==undefined)node.texExpression=migration.afterSource;if(migration.display!==undefined)node.display=migration.display;}
        }
      }
      if(Array.isArray(node.children))visit(node.children,path);
    });visit(baseline.value);
    const saved=JSON.stringify(baseline),comparison=new DocumentContentComparison(saved);
    this.savedDocument=saved;this.savedContent=comparison;
  }
  private loadNodes(value:Value){
    // A replacement removes all prior nodes. For unique imported IDs a
    // single pass is enough. Plate's normal insertion path checks every
    // inserted ID against all previously inserted paragraphs.
    const ids=new Set<string>();
    const unique=(nodes:TElement['children']):boolean=>{
      for(const node of nodes){
        if('_id' in node)return false;
        if(node.id!==undefined){
          if(typeof node.id!=='string'||!node.id||ids.has(node.id))return false;
          ids.add(node.id);
        }
        if(Array.isArray(node.children)&&!unique(node.children))return false;
      }
      return true;
    };
    const editor=this.editor;
    const {filter,disableInsertOverrides,idKey}=editor.getOptions(NodeIdPlugin);
    if(idKey!=='id'||!unique(value)||!ids.size){editor.tf.setValue(value);return;}
    editor.tf.withoutNormalizing(()=>{
      // Keep generation of missing IDs, and restore ordinary duplicate
      // checks before any normalization, paste or subsequent edit.
      editor.setOptions(NodeIdPlugin,{
        disableInsertOverrides:true,
        filter:entry=>!ids.has(entry[0].id as string)&&(filter?.(entry)??true),
      });
      try{editor.tf.setValue(value);}
      finally{editor.setOptions(NodeIdPlugin,{filter,disableInsertOverrides});}
    });
  }
  openDocument(source:string){
    const opened=parseDocumentEnvelope(source);
    if(this.blockEditor){
      // A legacy top-level void makes Plate append a non-removable paragraph.
      // Use the same inline display and real caret boundaries as insertFormula.
      // Keep every authored paragraph, including any empty one in an old file.
      opened.value=opened.value.map(node=>node.type==='equation'
        ?{type:'p',children:[{text:''},{...node,type:'inline_equation',display:true},{text:''}]}
        :node);
    }
    this.proofreader.reset();
    this.persist();
    if(this.options.recovery!==false)draftStorage().setItem(documentStorageKey+'-before-open',this.serializeDocument());
    // A toolbar popup must never apply its captured range to a replacement document.
    resetBlockColors();
    this.clipboardDocumentId=newId();
    this.hooks.leave();this.activeFormula=undefined;this.pendingActivation.clear();this.models.clear();
    this.checkedFormulaSources.clear();this.formulaMigrations.clear();
    flushSync(()=>{
      this.applyTypography(opened.typography??defaultTypography);this.legacyFields=opened.legacyFields;
      // Loading replaces the undo baseline. Otherwise every derived formula
      // snapshot rebases the entire import batch just before it is discarded.
      this.editor.history={undos:[],redos:[]};
      this.editor.tf.withoutSaving(()=>{
        this.loadNodes(opened.value);
        this.ensureFormulas();
        this.editor.tf.normalize({force:true});
      });
      // A reused block can change typography in this same React flush. Publish
      // the new Slate tree before a render can see stale leaves from the last block.
      if(this.blockEditor)this.editor.api.onChange();
    });
    for(const [raw] of NodeApi.nodes(this.editor)){
      if(!isFormula(raw))continue;
      const node=raw as FormulaNode;
      if(node.snapshot&&!this.models.has(node.id)){const model=new EditorModel();model.restore(node.snapshot);this.models.set(node.id,model);}
    }
    this.proofreader.reset();
    this.persist();this.markDocumentSaved(this.serializeDocument());this.scheduleChange();
  }
  exportMarkdown(){
    return endnoteMarkdown(this.editor.children,value=>this.editor.getApi(MarkdownPlugin).markdown.serialize({value}));
  }
  async whenViewReady():Promise<void>{
    const ready=()=>this.initialized&&this.editor.children.every(node=>{
      const element=this.editor.api.toDOMNode(node);
      return !!element&&this.mount.contains(element);
    })&&formulaLocations(this.editor.children).every(([node])=>{
      const element=this.mounts.get(node.id);
      return !!element&&this.mount.contains(element);
    });
    if(ready())return;
    const view=this.mount.ownerDocument.defaultView!;
    await new Promise<void>((resolve,reject)=>{
      // Slate can publish a new value before React commits its content.
      const observer=new view.MutationObserver(()=>{
        if(ready()){observer.disconnect();view.clearTimeout(timeout);resolve();}
      });
      const timeout=view.setTimeout(()=>{
        observer.disconnect();reject(this.renderFailure??Error(t('The document is not ready to export.')));
      },5000);
      observer.observe(this.mount,{childList:true,subtree:true});
    });
  }
  async exportHtml():Promise<string> {return (await this.exportLayout()).html;}
  async exportPrintHtml(options:PrintLayout,renderOptions?:PrintRenderOptions):Promise<string> {
    return (await this.exportLayout(options,renderOptions)).html;
  }
  async exportLayout(print?:PrintLayout,renderOptions?:PrintRenderOptions){
    const {root,content}=await this.exportSnapshot(!!print||!!renderOptions,renderOptions);
    const {preparePaperSnapshot}=await import('./print-document');
    return preparePaperSnapshot(root,content,print,renderOptions);
  }
  async capturePrintLayout<T>(layout:PrintLayout,options:PrintRenderOptions,capture:(view:RenderedPrintLayout)=>T|Promise<T>):Promise<T>{
    const {root,content}=await this.exportSnapshot(true,options);
    const {withPrintLayout}=await import('./print-document');
    return withPrintLayout(root,content,layout,options,capture);
  }
  private async exportSnapshot(print:boolean,{equationNumberOffset=0,invalidFormula}:PrintRenderOptions={}){
    if(!Number.isSafeInteger(equationNumberOffset)||equationNumberOffset<0)throw Error('Invalid equation number offset.');
    // Flush mounted React content and await only the current math repaint.
    // HTML export never reinterprets the document through Markdown or TeX.
    flushSync(()=>this.syncMath());
    await this.whenViewReady();
    if(!print||invalidFormula!=='literal')await this.hooks.renderForExport?.();
    return this.layoutContent(print,equationNumberOffset);
  }
  layoutContent(print=false,equationNumberOffset=0){
    const root=this.mount.querySelector<HTMLElement>('.document-zoom-surface');
    if(!root)throw Error(t('The document is not ready to export.'));
    const value=this.editor.children,index=referenceTargets(value,this.equationNumbers);
    const targets=new Map<Element,string>(),links:HtmlExportLink[]=[],formulas:HtmlExportFormula[]=[];
    const mark=(element:Element|undefined|null,id:string):string|undefined=>{
      if(!element||!root.contains(element))return;
      if(!targets.has(element))targets.set(element,id);return targets.get(element);
    };
    for(const entry of documentOutline(value))mark(this.editor.api.toDOMNode(entry.node),entry.anchor);
    const references=new Map<typeof index[number],string>();
    index.forEach((target,order)=>{
      const element=this.editor.api.toDOMNode(target.node);
      const anchor=mark(element,'vn-target-'+order);if(anchor)references.set(target,anchor);
    });
    let equationNumber=equationNumberingEnabled?equationNumberOffset:0;
    for(const [node] of NodeApi.nodes(this.editor)){
      if(isFormula(node)){
        const formula=node as FormulaNode,element=this.mounts.get(formula.id),source=String(formula.texExpression??'');
        const intrinsic=standaloneMathEnvironmentBounds(source);
        const display=formula.type==='equation'||formula.display===true||!!intrinsic;
        const numbered=equationNumberingEnabled&&(intrinsic?intrinsic.numbered!==false:display&&formula.numbered!==false);
        const firstNumber=equationNumber;
        if(numbered)equationNumber+=intrinsic?equationNumbering(source).count:1;
        if(element&&(source.trim()||print)){
          // Only a different measure needs a new TeX input. A passive
          // document may have a saved snapshot without a mounted model.
          const typesetSource=()=>{
            let model=this.models.get(formula.id);
            if(!model&&formula.snapshot){model=new EditorModel();model.restore(formula.snapshot);}
            model??=this.sourceModel(source);
            const body=structuredTex(model,{dinish:root.dataset.mathFont==='mathjax-dinish'});
            return formulaTypesetSource(body,display,numbered,print,!!intrinsic);
          };
          formulas.push({element,source,typesetSource,...(print?{firstNumber}:{})});
        }
        continue;
      }
      if(!('type' in node)||node.type!=='tex_reference'&&node.type!==KEYS.footnoteReference)continue;
      const element=this.editor.api.toDOMNode(node)?.querySelector('.tex-reference-content');if(!element)continue;
      const matches=node.type==='tex_reference'
        ?resolveReferenceTargets(index,node as ReferenceNode)
        :(()=>{const items=index.filter(item=>item.kind==='endnote'&&item.identifier===node.identifier);return {invalid:items.length!==1||!items[0].number,targets:items};})();
      const target=matches.targets[0];
      // Print can use a different offset and has its own MathJax instance.
      // Resolve a unique equation's text once that instance finishes.
      const equation=print&&target?.kind==='equation'?(node as ReferenceNode).command:undefined;
      const anchor=(!matches.invalid||equation)&&references.get(target);
      if(anchor)links.push({element,href:'#'+anchor,equation});
    }
    const title=root.querySelector('[data-metadata-role="title"] .metadata-entry-body')?.textContent?.trim()||undefined;
    const content={title,lang:document.documentElement.lang,targets:[...targets].map(([element,id])=>({element,id})),links,formulas};
    return {root,content};
  }
  get activeFormulaId(){return this.activeFormula?.dataset.mathId;}
  getFormulaSource(element:HTMLElement):string|undefined {
    this.syncMath();return this.locate(element)?.[0].texExpression;
  }
  replaceFormulaSource(element:HTMLElement,source:string):void {
    if(this.readOnly)return;
    this.syncMath();const entry=this.locate(element);if(!entry)return;
    source=normalizeMathSource(source)?.source??source;
    const [node,path]=entry,model=this.models.get(node.id)??new EditorModel();
    const unchanged=source===node.texExpression;
    // Editing an opaque fragment updates texExpression before it has a native
    // tree. Apply must retry that conversion even when the dialog's text itself
    // was left unchanged; only an unchanged representation is a no-op.
    if(unchanged&&![...model.nodes.values()].some(item=>item.type==='source-tex'))return;
    const next=this.sourceModel(source);
    if(unchanged){
      const shape=(root:typeof model.root)=>JSON.stringify(root,(key,value)=>key==='id'||key==='label'?undefined:value);
      if(shape(next.root)===shape(model.root))return;
    }
    model.record();model.restore(next.snapshot());this.models.set(node.id,model);
    this.checkedFormulaSources.add(node.id);
    flushSync(()=>this.editor.tf.withNewBatch(()=>this.editor.tf.setNodes({snapshot:model.snapshot(),texExpression:source,...(next.formulaLayout()||standaloneMathEnvironmentBounds(source)?{display:true}:{})},{at:path})));
    this.save();this.scheduleChange();
  }
  prepareTextInsertion(){
    if(this.activeFormula?.isConnected)this.exit(this.activeFormula,1,false);
    this.hooks.leave();this.persist();
    if(!this.editor.selection)this.editor.tf.select(this.editor.api.end([]));
  }
  isDisplay(element:HTMLElement){return element.dataset.display==='true';}
  isNumbered(element:HTMLElement){return equationNumberingEnabled&&element.dataset.numbered!=='false';}
  setNumbered(element:HTMLElement,numbered:boolean){if(this.readOnly||!equationNumberingEnabled)return;const entry=this.locate(element);if(entry)this.editor.tf.withNewBatch(()=>this.editor.tf.setNodes({numbered},{at:entry[1]}));}
  setDisplay(element:HTMLElement,display:boolean){
    if(this.readOnly)return;
    if(!display){
      const entry=this.locate(element);
      if(entry&&(this.models.get(entry[0].id)?.formulaLayout()||standaloneMathEnvironmentBounds(entry[0].texExpression)))return;
    }
    this.hooks.leave();this.persist();const entry=this.locate(element);if(!entry||this.isDisplay(element)===display)return;
    const [node,path]=entry;
    flushSync(()=>this.editor.tf.withNewBatch(()=>this.editor.tf.withoutNormalizing(()=>{
      if(node.type==='equation'){
        // Older block equations keep their paragraph boundary when converted.
        this.editor.tf.removeNodes({at:path});
        this.editor.tf.insertNodes({type:'p',children:[{text:''},{...node,type:'inline_equation',display},{text:''}]},{at:path,select:true});
      }else this.editor.tf.setNodes({display},{at:path});
      this.editor.api.onChange();
    })));
    const elementNext=this.mounts.get(node.id);if(elementNext)this.enter(elementNext,'end');
  }
  private selectedFormulaText():string {
    const selection=this.editor.selection;
    if(!selection||Range.isCollapsed(selection))return '';
    return this.editor.api.fragment(selection).map(node=>NodeApi.string(node)).join('\n');
  }
  insertFormula(display=false,source=this.selectedFormulaText()):FormulaEntry{
    const normalized=normalizeMathSource(source);
    const model=this.sourceModel(normalized?.source??source);
    const wrappedDisplay=normalized?.display===true;
    return this.insertFormulaModel(model,display||wrappedDisplay,model.root.items.length?'end':'start',!wrappedDisplay);
  }
  insertFormulaEntry(type:string):FormulaEntry{
    if(type==='formula-equation'){
      const selected=this.selectedFormulaText();
      if(selected)return this.insertFormula(true,selected);
    }
    const model=this.sourceModel('');
    if(!model.initializeFormula(effectiveFormulaLayoutType(type)))throw Error('Unknown formula entry');
    return this.insertFormulaModel(model,true,'start');
  }
  private insertFormulaModel(model:EditorModel,display:boolean,edge:'start'|'end',numbered=true):FormulaEntry{
    if(this.readOnly)throw Error('Document is read-only');
    if(this.activeFormula?.isConnected)this.exit(this.activeFormula,1,false);
    this.hooks.leave();this.persist();
    model.setCursor(model.root.id,edge==='end'?model.root.items.length:0);
    const node=formulaNode(model,display||!!model.formulaLayout());node.numbered=equationNumberingEnabled&&numbered;this.models.set(node.id,model);
    flushSync(()=>this.editor.tf.withNewBatch(()=>{
      if(!this.editor.selection)this.editor.tf.select(this.editor.api.end([]));
      const marks=this.editor.api.marks();
      if(this.blockEditor&&marks?.fontSize!==undefined)node.children[0].fontSize=marks.fontSize;
      if(typeof marks?.color==='string')node.children[0].color=marks.color;
      if(typeof marks?.backgroundColor==='string')node.children[0].backgroundColor=marks.backgroundColor;
      this.editor.tf.insertNodes(node,{select:true});
      this.editor.api.onChange();
    }));
    const element=this.mounts.get(node.id);if(!element)throw Error('Unable to mount formula');
    this.enter(element,edge);return {element,model};
  }
  enter(element:HTMLElement,edge:'start'|'end'){
    if(this.readOnly)return;
    const entry=this.locate(element),model=this.models.get(element.dataset.mathId!);if(!entry||!model)return;
    // Deselecting while Slate synchronizes selection can suppress its native
    // blur handler. Explicitly release focus before activating the math input,
    // otherwise a later Slate render clears the textarea's native caret.
    this.editor.tf.blur();
    flushSync(()=>{this.editor.tf.deselect();this.editor.api.onChange();});this.activeFormula=element;this.hooks.activate(element,model,edge);
  }
  // Select All keeps the current viewport. Cursor navigation, including
  // Shift+Ctrl+End, creates a different selection and still follows its focus.
  private scrollSelection:typeof scrollTextSelection=(editor,range)=>{
    if(!this.wholeSelection||this.wholeSelection!==editor.selection)scrollTextSelection(editor,range);
  };
  selectDocument(){
    // A normal formula exit can insert a paragraph at a document edge.
    // Select the original document, including boundary voids, without editing it.
    this.activeFormula=undefined;
    this.hooks.leave();
    this.editor.tf.focus();
    flushSync(()=>{
      // A click can collapse the DOM range while Slate still holds the
      // previous whole-document selection. Re-selecting an identical
      // range would be a no-op and the pending click could overwrite it.
      const range=this.editor.api.range([])!;
      if(this.editor.selection&&Range.equals(this.editor.selection,range))this.editor.tf.deselect();
      this.editor.tf.select(range);
      this.wholeSelection=this.editor.selection;
      this.editor.api.onChange();
    });
  }
  exit(element:HTMLElement,direction:-1|1,focus=true){
    this.activeFormula=undefined;
    // Crossing back to prose only commits the formula we just left.
    this.hooks.leave();this.persist(element);const entry=this.locate(element);if(!entry)return;
    const [node,path]=entry;
    flushSync(()=>{
      let point=direction<0?this.editor.api.before(path):this.editor.api.after(path);
      if(node.type==='equation'){
        const adjacent=path.slice();adjacent[adjacent.length-1]+=direction;
        if(!this.editor.api.hasPath(adjacent)||isFormula(NodeApi.get(this.editor,adjacent) as TElement)){
          const at=direction<0?path:Path.next(path);this.editor.tf.insertNodes({type:'p',children:[{text:''}]},{at});point=this.editor.api.start(at);
        }
      }
      if(point)this.editor.tf.select(point);
      if(this.blockEditor)this.editor.api.onChange();
    });
    if(focus){
      // Slate publishes the new selection in a microtask. Calling focus
      // before that schedules a timer, leaving a gap where typing is lost.
      const resume=()=>{
        if(this.initialized&&this.mount.isConnected&&!this.activeFormula)this.editor.tf.focus();
      };
      if(this.editor.operations.length)queueMicrotask(resume);else resume();
    }
  }
  private objectRange(path:number[]):Range{
    const previous=[...path.slice(0,-1),path[path.length-1]-1],next=Path.next(path);
    const a=NodeApi.get(this.editor,previous),b=NodeApi.get(this.editor,next);
    if(typeof a?.text==='string'&&typeof b?.text==='string')return {anchor:{path:previous,offset:a.text.length},focus:{path:next,offset:0}};
    const anchor=this.editor.api.before(path,{voids:true}),focus=this.editor.api.after(path,{voids:true});
    return anchor&&focus?{anchor,focus}:this.editor.api.range(path)!;
  }
  removeEmpty(element:HTMLElement){
    this.hooks.leave();const entry=this.locate(element);if(!entry)return;
    this.activeFormula=undefined;
    this.editor.tf.focus();
    flushSync(()=>{this.editor.tf.select(this.objectRange(entry[1]));this.editor.api.onChange();});
  }
  private deleteBlankAfterDisplay(event:React.KeyboardEvent,point:{path:number[];offset:number}):boolean{
    if(!this.blockEditor||point.path.length!==2||point.offset!==0||event.ctrlKey||event.altKey||event.metaKey||event.shiftKey)return false;
    const [index,leaf]=point.path;
    const blocks=this.editor.children;
    // Backspace in the blank line, Delete at the previous boundary, or
    // Delete on the very last blank line. Never treat a void as empty text.
    const blankIndex=event.key==='Delete'&&index<blocks.length-1?index+1:index;
    const blank=blocks[blankIndex],previous=blocks[blankIndex-1];
    if(blank?.type!=='p'||blank.children.length!==1||blank.children[0].text!==''||blank.listStyleType||blank.indent)return false;
    if(previous?.type!=='p'||previous.children.at(-1)?.text!=='')return false;
    const formula=previous.children.at(-2);
    if(formula?.type!=='inline_equation'||formula.display!==true)return false;
    const end=previous.children.length-1;
    if(index===blankIndex?leaf!==0:leaf!==end)return false;
    event.preventDefault();event.stopPropagation();
    flushSync(()=>{
      this.editor.tf.withNewBatch(()=>{
        this.editor.tf.removeNodes({at:[blankIndex]});
        this.editor.tf.select({path:[blankIndex-1,end],offset:0});
      });
      this.editor.api.onChange();
    });
    this.editor.tf.focus();return true;
  }
  private syncNativeRange(){
    const dom=this.mount.ownerDocument.getSelection();
    if(!dom?.rangeCount||!this.mount.contains(dom.anchorNode)||!this.mount.contains(dom.focusNode))return;
    const range=this.editor.api.toSlateRange(dom,{exactMatch:false,suppressThrow:true});
    if(range&&(!this.editor.selection||!Range.equals(range,this.editor.selection)))this.editor.tf.select(range);
  }
  private captureKey(event:React.KeyboardEvent){
    // Slate throttles selectionchange. A second key can otherwise act on
    // the caret from before Shift+Arrow, rather than the highlighted text.
    if(!event.nativeEvent.isComposing){
      const mark=(event.ctrlKey||event.metaKey)&&!event.altKey&&
        (event.shiftKey?/^[xh]$/i:/^[biue,.]$/i).test(event.key);
      const navigate=event.key==='ArrowLeft'||event.key==='ArrowRight';
      const del=event.key==='Backspace'||event.key==='Delete';
      if(mark||navigate||del&&(this.selectedMath.size||!this.mount.ownerDocument.getSelection()?.isCollapsed))this.syncNativeRange();
    }
    this.handleObjectDelete(event);
  }
  private finishNavigation(event:React.KeyboardEvent){
    // The browser updates these ranges after keydown. Commit on keyup as
    // well so releasing a selection clears its formula highlights promptly.
    if(!event.nativeEvent.isComposing&&/^(Home|End|PageUp|PageDown|ArrowUp|ArrowDown)$/.test(event.key))this.syncNativeRange();
  }
  private handleObjectDelete(event:React.KeyboardEvent):boolean{
    if((event.key==='Backspace'||event.key==='Delete')&&!event.nativeEvent.isComposing){
      const selection=this.editor.selection;
      if(selection&&!Range.isCollapsed(selection)){
        const forward=Range.isBackward(selection)?{anchor:selection.focus,focus:selection.anchor}:selection;
        for(const [node,path] of this.editor.api.nodes({at:selection,voids:true})){
          if(!isFormula(node)&&node.type!=='tex_reference'&&node.type!==KEYS.footnoteReference)continue;
          if(!Range.equals(forward,this.objectRange(path)))continue;
          event.preventDefault();event.stopPropagation();
          if(!event.repeat)this.editor.tf.withNewBatch(()=>this.editor.tf.removeNodes({at:path}));
          return true;
        }
      }
      if(selection&&Range.isCollapsed(selection)){
        if(this.deleteBlankAfterDisplay(event,selection.anchor))return true;
        const match=(n:TElement)=>isFormula(n)||n.type==='tex_reference'||n.type===KEYS.footnoteReference;
        const selected=this.editor.api.above({at:selection.anchor,match,voids:true});
        if(selected){
          event.preventDefault();event.stopPropagation?.();
          // Holding a key must not turn the selection preview into deletion.
          if(!event.repeat)this.editor.tf.withNewBatch(()=>this.editor.tf.removeNodes({at:selected[1]}));
          return true;
        }
        const point=event.key==='Backspace'?this.editor.api.before(selection.anchor,{voids:true}):this.editor.api.after(selection.anchor,{voids:true});
        const adjacent=point&&this.editor.api.above({at:point,match,voids:true});
        if(adjacent){
          event.preventDefault();event.stopPropagation?.();
          flushSync(()=>this.editor.tf.select(this.objectRange(adjacent[1])));
          this.editor.tf.focus();return true;
        }
      }
    }
    return false;
  }
  private keyDown(event:React.KeyboardEvent){
    if(this.handleObjectDelete(event))return;
    if(this.blockEditor&&event.key==='Enter'&&!event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.nativeEvent.isComposing){
      const selection=this.editor.selection;
      const point=selection&&Range.isCollapsed(selection)?selection.anchor:undefined;
      if(point?.offset===0&&point.path.length>1&&point.path.at(-1)===0){
        const nextPath=Path.next(point.path),paragraphPath=Path.parent(point.path);
        const next=this.editor.api.hasPath(nextPath)?NodeApi.get(this.editor,nextPath):undefined;
        const leaf=NodeApi.get(this.editor,point.path),paragraph=NodeApi.get(this.editor,paragraphPath);
        if(leaf?.text===''&&paragraph?.type==='p'&&next&&isFormula(next)&&next.display){
          // Splitting the empty boundary leaf would keep the caret inside the
          // formula paragraph. Insert a new preceding paragraph in one undo step.
          event.preventDefault();event.stopPropagation();
          flushSync(()=>{
            this.editor.tf.withNewBatch(()=>this.editor.tf.insertNodes({...paragraph,type:'p',id:undefined,children:[{text:''}]},{at:paragraphPath,select:true}));
            this.editor.api.onChange();
          });
          this.editor.tf.focus();return;
        }
      }
    }
    if(event.key==='Enter'&&!event.shiftKey&&!event.nativeEvent.isComposing){
      const note=this.editor.api.above({match:n=>n.type===KEYS.footnoteDefinition});
      if(note){
        event.preventDefault();
        const first=this.editor.children.findIndex(node=>node.type===KEYS.footnoteDefinition);
        this.editor.tf.insertNodes({type:'p',children:[{text:''}]},{at:[first<0?note[1][0]:first],select:true});return;
      }
    }
    if(event.key==='}'&&!event.nativeEvent.isComposing&&this.editor.selection&&Range.isCollapsed(this.editor.selection)){
      const point=this.editor.selection.anchor,leaf=NodeApi.get(this.editor,point.path);
      const match=typeof leaf?.text==='string'?leaf.text.slice(0,point.offset).match(/\\(ref|eqref|label)\{([^{}]+)$/):null;
      const code=this.editor.api.above({match:n=>n.type==='code_block'});
      if(match&&!code&&(equationNumberingEnabled||match[1]!=='eqref')){
        const keys=match[2].split(',').map(key=>key.trim());
        if(keys.length===1&&validReferenceKey(keys[0])){
          event.preventDefault();this.editor.tf.withNewBatch(()=>{
            this.editor.tf.select({anchor:{...point,offset:point.offset-match[0].length},focus:point});
            this.editor.tf.insertNodes(match[1]==='label'?{type:'tex_label',id:newId(),texLabel:keys[0],children:[{text:''}]}:{type:'tex_reference',id:newId(),command:match[1],keys,children:[{text:''}]},{select:true});
            this.editor.tf.move({distance:1,unit:'offset'});
          });return;
        }
      }
    }
    if((event.ctrlKey||event.metaKey)&&event.key==='Enter'){event.preventDefault();this.insertFormula(event.shiftKey);return;}
    if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;
    const selection=this.editor.selection;if(!selection||!Range.isCollapsed(selection))return;
    const dir=event.key==='ArrowLeft'?-1:1;
    const point=dir<0?this.editor.api.before(selection.anchor,{voids:true}):this.editor.api.after(selection.anchor,{voids:true});
    if(!point)return;
    const above=this.editor.api.above({at:point,match:n=>'type' in n&&isFormula(n),voids:true});
    if(above){const el=this.mounts.get((above[0] as FormulaNode).id);if(el){event.preventDefault();this.enter(el,dir<0?'end':'start');}}
  }
  destroy(){if(!this.recoverySuspended)this.persist();this.proofreader.destroy();this.initialized=false;this.unregisterDraftProducer?.();if(this.recoveryTimer!==undefined)clearTimeout(this.recoveryTimer);this.root.unmount();}
}
