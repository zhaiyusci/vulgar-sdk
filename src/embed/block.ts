// SPDX-License-Identifier: GPL-3.0-or-later
import {equationNumberingEnabled,hostFeatures} from '../host-features';
import {initLocale,locale} from '../i18n';
import {createDocumentEditor,type LiveDocumentLayout} from '../document-editor-session';
import type {PrintLayout,PrintRenderOptions} from '../print-document';
import {installPaperScale} from '../paper-scale';
import {blockDimensions} from '../block/block-geometry';
import {layoutOfficeLists} from '../block/list-layout';
import {installViewZoom} from '../block/view-zoom';
import {installLatexImport} from '../block/latex-import';
import {resetTransientUi} from '../block/reset-transient';
import {installOfficeBridge} from '../block/office-bridge';
import {installControls} from '../block/controls';
import {checkBlockEquationRange,defaults,parseStyle,readBlock,typography,type BlockSource,type BlockStyle,type BlockContext} from '../block/style';
import {readBlockLayout,paintBlock} from '../block/snapshot';
import {paintPaper} from '../layout/paint';
import {blockVectorScene} from '../layout/capture';
import '../block/document.css';
import '../block/block-content.css';

initLocale();
const renderer=new URLSearchParams(location.search).has('renderOnly');
document.body.dataset.documentView='editor';
document.body.dataset.embeddedEditor='block';
const releaseScale=installPaperScale(document);
document.getElementById('documentHome')!.hidden=true;
document.getElementById('openPreferences')?.remove();
const {session,application}=createDocumentEditor();
const {host,math}=application;
const controls=installControls();
const latexImport=installLatexImport(application);
const content=document.getElementById('plateMount')!;
const sheet=document.getElementById('preview')!;
const previewClip=document.createElement('div');
previewClip.id='blockPreviewClip';content.before(previewClip);previewClip.append(content);
const viewport=document.createElement('div');
viewport.id='blockViewport';
sheet.before(viewport);viewport.append(sheet);
const stage=document.createElement('div');
stage.id='officePaperStage';sheet.before(stage);stage.append(sheet);
const events=new AbortController();
const {signal}=events;
let context:BlockContext={},numberingWait='';
const listeners=new Set<(style:BlockStyle)=>void>();
const announce=()=>{for(const listener of listeners)listener({...style});};
const pendingText=()=>locale==='zh-CN'?'正在计算全篇公式编号…':'Waiting for equation numbering…';
let style=defaults,baseline='',revision=0,frameRequest=0,invalid:Error|undefined;
type BlockPreviewFrame={heightPt:number;verticalAlign?:'top'|'middle'|'bottom'};
let previewFrame:BlockPreviewFrame|null=null;
const dimensions=()=>blockDimensions(content,style.layoutWidthPt,style.paddingPt);
function refresh(){
  if(!content.querySelector('[data-slate-editor]'))return;
  layoutOfficeLists(content);
  const box=dimensions();
  const previewHeight=previewFrame?.heightPt??box.heightPt;
  sheet.toggleAttribute('data-fixed-preview-frame',previewFrame!==null);
  if(previewFrame){
    const free=previewHeight-box.heightPt;
    const align=previewFrame.verticalAlign;
    const offset=align==='bottom'?free:align==='middle'?free/2:0;
    previewClip.style.setProperty('--block-preview-offset',offset+'pt');
    previewClip.style.height=Math.max(0,previewHeight-2*style.paddingPt)+'pt';
  }
  stage.style.setProperty('--office-paper-height',previewHeight+'pt');
  sheet.dataset.contentHeightPt=String(box.contentHeightPt);
  sheet.style.setProperty('--block-border-size',Math.min(style.borderWidthPt,box.widthPt,previewHeight)+'pt');
  controls.dimensions(style,previewHeight,previewFrame===null);
}
function setPreviewFrame(frame:BlockPreviewFrame|null){
  if(frame===null)previewFrame=null;
  else{
    if(!frame||!Number.isFinite(frame.heightPt)||frame.heightPt<1||frame.heightPt>14400)
      throw Error('Preview frame height must be between 1 and 14400 pt.');
    const verticalAlign=frame.verticalAlign??'top';
    if(verticalAlign!=='top'&&verticalAlign!=='middle'&&verticalAlign!=='bottom')
      throw Error('Invalid preview frame vertical alignment.');
    previewFrame={heightPt:frame.heightPt,verticalAlign};
  }
  refresh();
}
function schedule(){
  if(!frameRequest&&!signal.aborted)frameRequest=requestAnimationFrame(()=>{frameRequest=0;refresh();});
}
const resize=new ResizeObserver(schedule),mutation=new MutationObserver(schedule);
resize.observe(content);
mutation.observe(content,{childList:true,characterData:true,attributes:true,attributeFilter:['style','class','role','start'],subtree:true});
document.fonts.addEventListener('loadingdone',schedule,{signal});
if(renderer){
  controls.panel.hidden=true;
  controls.get('documentZoomDock').hidden=true;
  document.body.dataset.renderOnly='true';
}else{
  const handle=document.createElement('span');
  handle.id='blockResize';
  handle.title=document.documentElement.lang==='zh-CN'?'左右拖动调整宽度，高度自动适应内容':'Drag horizontally to change width. Height follows the content.';
  stage.append(handle);
  handle.addEventListener('pointerdown',event=>{
    if(event.button!==0)return;
    event.preventDefault();event.stopPropagation();
    const start=dimensions(),rect=sheet.getBoundingClientRect();
    const ratio=start.widthPt/rect.width;
    const maxCenteredWidth=Math.max(0,viewport.clientWidth-40)*ratio;
    const startEdge=start.widthPt<=maxCenteredWidth?(maxCenteredWidth+start.widthPt)/2:start.widthPt;
    const resize=(move:PointerEvent)=>{
      if(move.pointerId!==event.pointerId)return;
      const edge=startEdge+(move.clientX-event.clientX)*ratio;
      const width=edge<=maxCenteredWidth?2*edge-maxCenteredWidth:edge;
      const value=move.clientX===event.clientX?start.widthPt:Math.min(2000,Math.max(30,2*style.paddingPt+1,Math.round(width*2)/2));
      if(value!==style.layoutWidthPt){apply(parseStyle({layoutWidthPt:value},style));announce();}
    };
    handle.setPointerCapture(event.pointerId);
    handle.addEventListener('pointermove',resize,{signal});
    handle.addEventListener('lostpointercapture',()=>handle.removeEventListener('pointermove',resize),{once:true,signal});
  },{signal});
  installViewZoom(viewport,sheet,scale=>{
    stage.style.setProperty('--office-view-scale',String(scale));
    sheet.dataset.officePaperScale=String(scale);
    sheet.style.transform=scale===1?'none':'scale('+scale+')';
    schedule();
  },signal);
}
content.addEventListener('pointerdown',event=>{
  const leaf=(event.target as Element).closest<HTMLElement>('[data-empty-text="true"]');
  if(!leaf)return;
  const before=leaf.previousElementSibling,after=leaf.nextElementSibling;
  const wrapper=before?.matches('.math-block-node')?before:after?.matches('.math-block-node')?after:null;
  const formula=wrapper?.querySelector<HTMLElement>('.inline-formula');
  if(formula){event.preventDefault();event.stopPropagation();host.exit(formula,wrapper===before?1:-1);}
},{capture:true,signal});
function apply(next:BlockStyle,update=true){
  host.setTypography(typography(next));
  session.setEquationNumberOffset(next.equationNumberOffset);
  style=next;revision++;invalid=undefined;
  if(update)controls.update(style);
  controls.status(numberingWait);
  const css=document.documentElement.style;
  css.setProperty('--block-width',style.layoutWidthPt+'pt');
  css.setProperty('--block-padding',style.paddingPt+'pt');
  css.setProperty('--block-leading',String(style.lineSpacing));
  css.setProperty('--block-color',style.color);
  css.setProperty('--block-fill',style.fillColor||'white');
  css.setProperty('--block-border-color',style.borderColor);
  refresh();schedule();
}
controls.panel.addEventListener('input',event=>{
  if(!(event.target as Element).closest('.block-controls'))return;
  try{apply(controls.read(style),false);}
  catch(error){invalid=error as Error;revision++;controls.status(invalid.message);return;}
  announce();
},{signal});
controls.get('followTextSize').addEventListener('click',()=>{
  apply(parseStyle({mathFontSize:null},style));announce();
},{signal});
for(const id of ['blockInline','blockDisplay','blockMultiline']){
  const button=controls.get(id);
  // The inline and display buttons let native focus move before the click.
  // Slate then synchronizes the latest prose selection, including Ctrl+Home.
  if(id==='blockMultiline')button.addEventListener('pointerdown',event=>event.preventDefault(),{signal});
  button.addEventListener('click',()=>{
    host.prepareTextInsertion();
    if(id==='blockMultiline')host.insertFormulaEntry(controls.get('blockMultilineKind').value);
    else host.insertFormula(id==='blockDisplay');
  },{signal});
}
function checkReady(){
  if(invalid)throw invalid;
  if(numberingWait)throw Error(numberingWait);
}
function snapshot(document:string){
  checkReady();
  return {version:1 as const,kind:'document' as const,document,...style,...structuredClone(context)};
}
// Numbering is host context. It does not affect authored changes.
function styleKey({equationNumberOffset,color,fillColor,borderColor,...authored}:BlockStyle){
  // Native color inputs return lowercase hex, including for unchanged values.
  return JSON.stringify([authored,color.toLowerCase(),fillColor.toLowerCase(),borderColor.toLowerCase()]);
}
function loadBlock(input:BlockSource){
  const next=readBlock(input);
  latexImport.reset();resetTransientUi();math.hooks.leave();
  session.load(next.document);
  if(next.latex)session.insertFormula(next.latex,true);
  context=next.context;
  numberingWait=equationNumberingEnabled&&next.pending?pendingText():'';
  apply(next.style);
  session.markSaved(session.save());baseline=styleKey(style);
}
function load(json:string){
  const parsed=JSON.parse(json);
  if(Array.isArray(parsed?.value))return loadBlock({document:json});
  // Only loadBlock() can intentionally create an empty block from options.
  // A failed file open must leave the current draft and its saved state intact.
  if(!parsed?.document&&!(typeof parsed?.latex==='string'&&parsed.latex.trim()))throw Error('Invalid content block file.');
  loadBlock(parsed);
}
async function settle(){
  await session.settle();await document.fonts.ready;
  refresh();
}
async function captureLayout<T>(fn:(view:LiveDocumentLayout)=>T|Promise<T>){
  checkReady();
  const start=revision;
  const check=()=>{if(start!==revision||signal.aborted)throw Error('The block changed during layout capture.');};
  return session.captureLayout(async view=>{
    check();checkBlockEquationRange((style.equationNumberOffset??0)+view.equationNumberCount);refresh();
    const result=await fn(view);
    check();return result;
  });
}
async function measureEquationNumberCount(){
  if(!equationNumberingEnabled)return 0;
  const before=revision;
  await settle();
  if(signal.aborted||revision!==before)throw Error('The block changed during numbering.');
  return math.renderedLayout().equationNumberCount;
}
function setEquationNumberPending(pending:boolean,message?:string){
  if(!equationNumberingEnabled)return;
  numberingWait=pending?message||pendingText():'';
  revision++;controls.status(invalid?.message||numberingWait);
}
function setEquationNumberOffset(equationNumberOffset:number|null){
  if(!equationNumberingEnabled)return;
  const next=parseStyle({equationNumberOffset},style);
  // A late host response must not overwrite a draft or invalid numeric field.
  session.setEquationNumberOffset(equationNumberOffset);
  style=next;setEquationNumberPending(false);schedule();
}
async function exportBlock(vector=false,combined=false){
  return captureLayout(async view=>{
    const data=snapshot(view.document);
    if(view.root.querySelector('mjx-container .math-invalid-source,[data-mml-node="merror"]'))
      throw Error(locale==='zh-CN'?'内容块中有 MathJax 无法排版的公式。请修改其 LaTeX 后重试。':'Correct invalid formulas before exporting the block.');
    const box=dimensions();
    if(box.heightPt>14400)throw Error('Block height exceeds 14400 pt.');
    const common={...data,...box,latex:view.latex,equationNumberCount:view.equationNumberCount};
    const paper=await readBlockLayout(view.root,style,box.contentHeightPt,host.layoutContent(true,style.equationNumberOffset??0).content);
    if(vector)return {...common,vectorScene:blockVectorScene(paper)};
    const drawn=paintBlock(paper,style);
    if(combined)return {...common,...drawn,svg:drawn.pages[0].svg};
    return {...common,html:drawn.html};
  });
}
function dispose(){
  if(signal.aborted)return;
  listeners.clear();events.abort();resize.disconnect();mutation.disconnect();cancelAnimationFrame(frameRequest);
  latexImport.dispose();session.dispose();releaseScale();
}
loadBlock({});
if(renderer){
  // A renderer owns a single off-screen layout surface. Queue requests to
  // isolate document replacement and recover after a failed render.
  let queue=Promise.resolve();
  function run<T>(input:BlockSource,operation:()=>Promise<T>){
    const source=structuredClone(input);
    const result=queue.then(async()=>{
      if(signal.aborted)throw Error('The block renderer has been disposed.');
      loadBlock(source);await settle();return operation();
    });
    queue=result.then(()=>{},()=>{});
    return result;
  }
  Object.assign(window,{vulgarBlockRenderer:{version:1,
    render:(input:BlockSource)=>run(input,()=>exportBlock()),
    renderVector:(input:BlockSource)=>run(input,()=>exportBlock(true)),
    renderLayout:(input:BlockSource)=>run(input,()=>exportBlock(false,true)),
    measureEquationNumberCount:(input:BlockSource)=>run(input,measureEquationNumberCount),dispose}});
}else{
  const setStyle=(patch:Partial<BlockStyle>)=>{
    const next=parseStyle(patch,style);
    if(hostFeatures.mathFonts==='default')next.mathFont=style.mathFont;
    if(patch.equationNumberOffset!==undefined)numberingWait='';
    apply(next);
  };
  const saveBlock=()=>snapshot(session.save());
  async function exportSheet(layout:PrintLayout,options?:PrintRenderOptions){
    checkReady();
    const contentWidth=style.layoutWidthPt-2*style.paddingPt;
    if('widthPt' in layout&&layout.widthPt>=1&&
      (layout.widthPt===style.layoutWidthPt||Math.abs(layout.widthPt-contentWidth)<1e-6)&&
      (options?.lineSpacing??style.lineSpacing)===style.lineSpacing&&
      (options?.textColor??style.color)===style.color&&
      (options?.paragraphSpacing??'compact')==='compact'&&options?.invalidFormula!=='literal'&&
      (options?.equationNumberOffset??style.equationNumberOffset)===style.equationNumberOffset){
      return captureLayout(async view=>{
        const paper=await readBlockLayout(view.root,style,dimensions().contentHeightPt,
          host.layoutContent(true,style.equationNumberOffset??0).content);
        if(layout.widthPt!==style.layoutWidthPt)return paintPaper(paper,{
          ...layout,background:options?.background==='white'?'white':undefined,
        });
        return paintBlock(paper,style,{heightPt:layout.heightPt,background:options?.background});
      });
    }
    return session.exportLayout(layout,{
      ...options,
      textColor:options?.textColor??style.color,
      lineSpacing:options?.lineSpacing??style.lineSpacing,
      paragraphSpacing:options?.paragraphSpacing??'compact',
    });
  }
  Object.assign(window,{vulgarEditor:{...session,version:1,dispose,load,loadBlock,saveBlock,settle,
    save:()=>JSON.stringify(saveBlock()),
    markSaved(json:string){
      const parsed=JSON.parse(json);
      if(!parsed?.document)throw Error('Invalid saved content block.');
      const saved=readBlock(parsed);
      session.markSaved(saved.document);
      baseline=styleKey(saved.style);
    },
    async print(layout:PrintLayout,options?:PrintRenderOptions){return (await exportSheet(layout,options)).html;},
    isDirty:()=>!!invalid||styleKey(style)!==baseline||session.isDirty(),
    text:(text:string)=>loadBlock({...context,...style,equationNumberPending:!!numberingWait,document:JSON.stringify({version:1,value:[{type:'p',children:[{text}]}]})}),
    getStyle:()=>({...style}),setStyle,setPreviewFrame,setWidth:(layoutWidthPt:number)=>setStyle({layoutWidthPt}),
    setEquationNumberOffset,setEquationNumberPending,measureEquationNumberCount,
    setFontCatalog:controls.setFontCatalog,
    onStyleChange(listener:(style:BlockStyle)=>void){
      listeners.add(listener);return ()=>{listeners.delete(listener);};
    },
    captureLayout,exportLayout:(layout?:PrintLayout,options?:PrintRenderOptions)=>layout?exportSheet(layout,options):exportBlock(false,true),
    exportBlock:()=>exportBlock(),exportVectorBlock:()=>exportBlock(true),
  }});
}
if(document.documentElement.hasAttribute('data-office-bridge')){
  installOfficeBridge({
    loadBlock,settle,measureEquationNumberCount,setEquationNumberOffset,setEquationNumberPending,
    async exportBlock(vector){
      if(!renderer){
        const next=controls.read(style);
        if(invalid||styleKey(next)!==styleKey(style))apply(next,false);
      }
      return exportBlock(vector);
    },
    setFontCatalog:controls.setFontCatalog,
    isDirty(){
      try{return !!invalid||styleKey(controls.read(style))!==baseline||session.isDirty();}
      catch{return true;}
    },
    insertFormula:session.insertFormula,signal,renderer,panel:controls.panel,
  });
}
