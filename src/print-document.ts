// SPDX-License-Identifier: GPL-3.0-or-later
import {cloneExportContent,exportAssets,type HtmlExportOptions} from './html-export';
import {currentFormula} from './layout/math-result';
import {checkFormulaWidth} from './layout/pages';
import {capturePaper} from './layout/capture';
import {readPaper} from './layout/live';
import {paintPaper,type PaperSnapshot,type PaperSettings} from './layout/paint';
import {paperUnit} from './paper-scale';
import printContentCss from '../dist/print-content.css' with {type:'text'};
import {printFrame,resourcesReady} from './print-frame';
import {mathFontOrDefault} from './document-typography';
import documentPrintCss from './document-print.css' with {type:'text'};
import {mathConfiguration} from './mathjax-setup';
import {typesetAtLineWidth} from './mathjax-layout';
import {checkBlockEquationRange} from './block/style';
import blockContentCss from './block/block-content.css' with {type:'text'};
import {officeContentHeightPt,paperViewScale} from './block/block-geometry';
import {layoutOfficeLists} from './block/list-layout';
import {renderedEquationNumber} from './references';
import {equationNumberingEnabled} from './host-features';

export interface PrintOptions {paper:'a4'|'letter';landscape:boolean;marginMm:number;pageNumbers:boolean}
export interface EmbedPage {widthPt:number;heightPt?:number}
export type PrintLayout=PrintOptions|EmbedPage;
export interface PrintRenderOptions {
  /** Preserve unsupported formulas as literal LaTeX when requested by a host. */
  invalidFormula?:'error'|'literal';
  equationNumberOffset?:number;
  lineSpacing?:number;
  textColor?:string;
  background?:'white'|'transparent';
  paragraphSpacing?:'document'|'compact';
  /** Resolved browser component URL for pages without a live MathJax editor. */
  mathJaxEntry?:URL;
}
export interface PrintLayoutFormula {
  element:HTMLElement;
  source:string;
  typesetSource:string;
  firstNumber:number;
}
export interface RenderedPrintLayout {
  /** Live, isolated print surface, valid until the capture callback returns. */
  root:HTMLElement;
  page:HTMLElement;
  widthPt:number;
  heightPt:number;
  formulas:readonly PrintLayoutFormula[];
}
export const defaultPrintOptions:PrintOptions={paper:'a4',landscape:false,marginMm:20,pageNumbers:true};
export function printGeometry(options:PrintOptions){
  if(!options||!['a4','letter'].includes(options.paper)||typeof options.landscape!=='boolean'||typeof options.pageNumbers!=='boolean'||
    !Number.isFinite(options.marginMm)||options.marginMm<5||options.marginMm>40)throw Error('Invalid PDF page settings.');
  const [short,long]=options.paper==='a4'?[210,297]:[215.9,279.4];
  const widthMm=options.landscape?long:short,heightMm=options.landscape?short:long;
  return {widthMm,heightMm,contentWidth:(widthMm-2*options.marginMm)*96/25.4,contentHeight:(heightMm-2*options.marginMm)*96/25.4};
}

/** These rules also apply on screen in the preparation frame: MathJax must see
 * the final text measure before it calculates line breaks and tag positions. */
function layoutGeometry(options:PrintLayout){
  if(!('widthPt' in options))return printGeometry(options);
  const {widthPt,heightPt=14400}=options;
  if(![widthPt,heightPt].every(n=>Number.isFinite(n)&&n>=1&&n<=14400))throw Error('Invalid page dimensions in points.');
  return {widthMm:widthPt*25.4/72,heightMm:heightPt*25.4/72,contentWidth:widthPt*96/72,contentHeight:heightPt*96/72};
}
export function printStyles(options:PrintLayout):string {
  const {widthMm,heightMm,contentWidth}=layoutGeometry(options);
  const {marginMm,pageNumbers}='paper' in options?options:{marginMm:0,pageNumbers:false};
  return `
@page{size:${widthMm}mm ${heightMm}mm;margin:${marginMm}mm;${pageNumbers?'@bottom-center{content:counter(page);font:9pt serif;color:#444}':''}}
html{--vn-print-width:${contentWidth}px}
${printContentCss}
${documentPrintCss}
${'widthPt' in options?'#plateMount{display:flow-root}':''}
`;
}

/** Promote only real header cells. A data row must never become a fake header. */
export function preparePrintTables(root:HTMLElement,contentWidth:number):void {
  for(const table of root.querySelectorAll<HTMLTableElement>('table')){
    for(let wrapper=table.parentElement;wrapper&&wrapper!==root&&!wrapper.matches('.document-float');wrapper=wrapper.parentElement)
      wrapper.classList.add('print-table-wrapper');
    const columns=[...table.querySelectorAll<HTMLTableColElement>(':scope>colgroup>col')];
    const widths=columns.map(col=>parseFloat(col.style.width)||0),total=widths.reduce((sum,n)=>sum+n,0);
    const original=parseFloat(table.style.width)||total;
    table.style.width=Math.min(original||contentWidth,contentWidth)+'px';
    if(total&&widths.every(n=>n>0))columns.forEach((col,i)=>{
      // Plate pins both limits to the live column size. Leaving the minimum
      // in place defeats percentage widths on a narrower sheet, so MathJax
      // would break the formula using a cell wider than its printed column.
      col.style.removeProperty('min-width');col.style.removeProperty('max-width');
      col.style.width=(100*widths[i]/total)+'%';
    });
    for(const cell of table.querySelectorAll<HTMLElement>('td,th')){
      cell.style.removeProperty('width');cell.style.removeProperty('min-width');cell.style.removeProperty('max-width');
    }
    if(!table.tHead){
      const headers:HTMLTableRowElement[]=[];
      for(const row of [...table.rows]){
        if(row.closest('table')!==table||!row.cells.length||![...row.cells].every(cell=>cell.tagName==='TH'))break;
        headers.push(row);
      }
      if(headers.length){const head=table.createTHead();headers.forEach(row=>head.append(row));}
    }
  }
}

function nextLayout(view:Window):Promise<void>{return new Promise(resolve=>view.setTimeout(resolve,30));}

function mathAssets(document:Document,mathJaxEntry?:URL){
  const entry=mathJaxEntry?.href??[...document.scripts].find(script=>/\/tex-svg\.js(?:[?#]|$)/.test(script.src))?.src;
  if(!entry)throw Error('The MathJax runtime is unavailable for PDF export.');
  return {entry,assets:new URL('../',entry)};
}

async function typesetPrintMath(frame:HTMLIFrameElement,owner:Document,signal:AbortSignal,options:PrintRenderOptions):Promise<void>{
  const doc=frame.contentDocument!,view=frame.contentWindow! as Window&typeof globalThis;
  const formulas=[...doc.querySelectorAll<HTMLElement>('[data-export-math-source]')];
  if(!formulas.length)return;
  const {entry,assets}=mathAssets(owner,options.mathJaxEntry);
  const block=owner.body.dataset.embeddedEditor==='block';
  const font=mathFontOrDefault(doc.querySelector('[data-math-font]')?.getAttribute('data-math-font'));
  const runtime=()=>view.MathJax as unknown as MathJaxRuntime;
  await new Promise<void>((resolve,reject)=>{
    const configuration=mathConfiguration({runtime,assets,font,office:block});
    // MathJax tests Object constructors while merging configuration. Objects
    // created in the editor's realm would fail that check in this iframe and
    // silently discard the local fonts, numbering and startup callbacks.
    const local=view.JSON.parse(JSON.stringify(configuration)) as typeof configuration;
    local.startup.ready=()=>{
      try{configuration.startup.ready();}catch(error){reject(error);}
    };
    local.startup.pageReady=()=>configuration.startup.pageReady().then(resolve,reject);
    Object.assign(local.loader,{failed:()=>reject(Error('MathJax could not be loaded for PDF export.'))});
    view.MathJax=local;
    const script=doc.createElement('script');script.src=entry;
    script.addEventListener('error',()=>reject(Error('MathJax could not be loaded for PDF export.')),{once:true});
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true});doc.head.append(script);
  });
  let nextNumber=equationNumberingEnabled?options.equationNumberOffset:undefined;
  for(const formula of formulas){
    signal.throwIfAborted();
    formula.textContent=formula.dataset.exportMathSource??'';
    const seed=equationNumberingEnabled?(nextNumber??Number(formula.dataset.printFirstNumber??0)):0;
    if(!equationNumberingEnabled)formula.dataset.printFirstNumber='0';
    runtime().texReset(Number.isSafeInteger(seed)&&seed>=0?seed:0);
    runtime().startup.output?.unknownCache?.clear();
    await typesetAtLineWidth([formula],()=>{
      formula.dataset.mathMeasure=String(formula.getBoundingClientRect().width);
      return runtime().typesetPromise([formula]);
    });
    if(formula.querySelector('[data-mml-node="merror"]')||!formula.querySelector('mjx-container')){
      if(options.invalidFormula!=='literal')throw Error('A formula could not be typeset for PDF export.');
      runtime().typesetClear([formula]);
      formula.textContent=formula.getAttribute('data-slate-tex-expression')??'';
      formula.classList.add('print-math-literal');
      delete formula.dataset.exportMathSource;
      // A literal has no tag. Keep its seed even when it is the first formula
      // and the host did not supply an explicit starting number.
      nextNumber=seed;
      continue;
    }
    if(equationNumberingEnabled){
      // Continue from the actual auto tags, including when no offset was supplied.
      formula.dataset.printFirstNumber=String(seed);
      const counter=runtime().startup.input?.[0]?.parseOptions?.tags?.allCounter;
      if(typeof counter!=='number'||!Number.isSafeInteger(counter)||counter<seed)throw Error('MathJax could not count the rendered equation numbers.');
      if(block)checkBlockEquationRange(counter);
      nextNumber=counter;
    }
  }
  for(const link of doc.querySelectorAll<HTMLAnchorElement>('a[data-print-equation-ref]')){
    const id=link.getAttribute('href')?.slice(1);
    const target=id&&doc.getElementById(id)?.querySelector('.inline-formula');
    const number=target&&renderedEquationNumber(target);
    const text=number||'??';
    link.textContent=link.dataset.printEquationRef==='eqref'?'('+text+')':text;
    delete link.dataset.printEquationRef;
    link.className='tex-reference-content '+(number?'text-blue-700':'text-red-600 underline decoration-wavy');
    if(!number)link.removeAttribute('href');
  }
}

function fitPrintBlocks(root:HTMLElement,contentHeight:number):void {
  for(const figure of root.querySelectorAll<HTMLElement>('.document-float[data-float-kind="figure"]')){
    const caption=figure.querySelector<HTMLElement>('.document-float-caption');
    const available=Math.max(48,contentHeight-(caption?.getBoundingClientRect().height??0)-48);
    for(const image of figure.querySelectorAll<HTMLImageElement>('img')){
      image.style.setProperty('height','auto','important');image.style.setProperty('max-height',available+'px','important');
      image.style.setProperty('max-width','100%','important');image.style.setProperty('width','auto','important');
    }
  }
  // A keep-together box larger than a sheet otherwise produces a blank page,
  // an overflow, or browser-dependent clipping. Permit normal fragmentation.
  for(const block of root.querySelectorAll<HTMLElement>('.document-float,.document-metadata,.document-metadata-entry,tr,[data-endnote-key]')){
    if(block.getBoundingClientRect().height>contentHeight-2)block.classList.add('print-oversize');
  }
  for(const formula of root.querySelectorAll<HTMLElement>('.math-block-node,.display-mount-wrapper')){
    if(formula.getBoundingClientRect().height>contentHeight-2)
      throw Error('A formula is taller than the printable page. Use a larger paper size or split the formula.');
  }
  const page=root.getBoundingClientRect();
  for(const part of root.querySelectorAll<HTMLElement>('.inline-formula mjx-container > svg, .inline-formula svg[data-labels]')){
    const box=part.getBoundingClientRect();
    checkFormulaWidth((box.left-page.left)*.75,box.width*.75,page.width*.75);
  }
}

function columnWidth(editor:HTMLElement){
  const style=editor.ownerDocument.defaultView!.getComputedStyle(editor);
  return editor.getBoundingClientRect().width/paperViewScale(editor)-
    parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)-parseFloat(style.borderLeftWidth)-parseFloat(style.borderRightWidth);
}

/** Only new layout constraints require a measurement surface. All outputs
 * with matching constraints consume the mounted document as it stands. */
function matchesLive(source:HTMLElement,content:HtmlExportOptions,width:number|undefined,options:PrintRenderOptions){
  const editor=source.querySelector<HTMLElement>('[data-slate-editor]')??(source.id==='textFlow'?source:null);
  if(!source.ownerDocument.body.dataset.embeddedEditor||!editor?.isConnected||options.invalidFormula==='literal'||
     options.textColor!==undefined||options.lineSpacing!==undefined||options.paragraphSpacing!==undefined)return false;
  if(content.formulas?.some(item=>!currentFormula(item.element)))return false;
  const first=content.formulas?.[0];
  if(first&&options.equationNumberOffset!==undefined&&equationNumberingEnabled&&
     currentFormula(first.element)?.firstNumber!==options.equationNumberOffset)return false;
  return width===undefined||Math.abs(columnWidth(editor)-width)<.04;
}

export async function preparePaperSnapshot(source:HTMLElement,content:HtmlExportOptions,options?:PrintLayout,renderOptions:PrintRenderOptions={}):Promise<PaperSnapshot>{
  const geometry=options&&layoutGeometry(options);
  const sheet:PaperSettings={background:renderOptions.background==='white'?'white':''};
  if(options&&'paper' in options&&geometry){
    sheet.widthPt=geometry.widthMm*72/25.4;
    sheet.heightPt=geometry.heightMm*72/25.4;
    sheet.marginPt=options.marginMm*72/25.4;
    sheet.pageNumbers=options.pageNumbers;
  }else if(options&&'widthPt' in options){
    sheet.widthPt=options.widthPt;
    sheet.heightPt=options.heightPt;
  }
  const specified=source.ownerDocument.documentElement.style.getPropertyValue('--vn-embed-width');
  const widthPt=geometry?geometry.contentWidth*72/96:specified.endsWith('pt')?parseFloat(specified):undefined;
  const implicit=!options&&!source.ownerDocument.body.dataset.embeddedEditor;
  if(implicit||matchesLive(source,content,geometry?.contentWidth,renderOptions)){
    await resourcesReady(source.ownerDocument,source);
    const layout=await readPaper(source,{content,widthPt});
    return paintPaper(layout,sheet);
  }
  // A new paper width, different numbering or a headless input creates
  // exactly one layout. Capture it before removing the measurement frame.
  const page=options??{widthPt:widthPt??columnWidth(source.querySelector<HTMLElement>('[data-slate-editor]')??source)*.75};
  return preparePrintLayout(source,content,page,renderOptions,async({root,formulas},_,assets)=>{
    const layout=await capturePaper(root,{content:{title:content.title,lang:content.lang,formulas},
      widthPt,embed:assets.embed,office:source.ownerDocument.body.dataset.embeddedEditor==='block'});
    return paintPaper(layout,sheet);
  });
}

export async function preparePrintHtml(source:HTMLElement,content:HtmlExportOptions,options:PrintLayout,renderOptions:PrintRenderOptions={}):Promise<string>{
  return (await preparePaperSnapshot(source,content,options,renderOptions)).html;
}

export function withPrintLayout<T>(source:HTMLElement,content:HtmlExportOptions,layout:PrintLayout,options:PrintRenderOptions,
    capture:(view:RenderedPrintLayout)=>T|Promise<T>):Promise<T>{
  return preparePrintLayout(source,content,layout,options,capture);
}

function blockPrintStyles({lineSpacing,textColor,background,paragraphSpacing}:PrintRenderOptions):string {
  if(lineSpacing!==undefined&&(!Number.isFinite(lineSpacing)||lineSpacing<0.5||lineSpacing>4))throw Error('Invalid print line spacing.');
  if(textColor!==undefined&&!/^#[0-9a-f]{6}$/i.test(textColor))throw Error('Invalid print text color.');
  return (lineSpacing===undefined?'':'\n#plateMount [data-slate-editor]{line-height:'+lineSpacing+'}')+
    (textColor===undefined?'':'\n#plateMount{color:'+textColor+'}')+
    (background==='transparent'?'\nhtml,body{background:transparent!important}':'')+
    (paragraphSpacing==='compact'?'\n#plateMount :where(.slate-p){margin-block:0;padding-block:0}':'');
}

async function preparePrintLayout<T>(source:HTMLElement,content:HtmlExportOptions,options:PrintLayout,renderOptions:PrintRenderOptions,
    capture:(view:RenderedPrintLayout,sheet:HTMLStyleElement,assets:ReturnType<typeof exportAssets>)=>T|Promise<T>):Promise<T>{
  const document=source.ownerDocument;
  const geometry=layoutGeometry(options),owner=document.defaultView!;
  const block=document.body.dataset.embeddedEditor==='block';
  const styles=printStyles(options)+(block?blockContentCss:'')+blockPrintStyles(renderOptions);
  const frame=printFrame(document,geometry.contentWidth,geometry.contentHeight);
  document.body.append(frame);
  const abort=new AbortController();
  let timer:ReturnType<typeof setTimeout>|undefined;
  const timeout=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{const error=Error('PDF preparation timed out.');abort.abort(error);reject(error);},120000);});
  const prepare=async()=>{
    const settings:HtmlExportOptions={...content,mathRuntime:'none'};
    const assets=exportAssets(document.baseURI,settings);
    const {clone:root}=await cloneExportContent(source,settings,assets);
    abort.signal.throwIfAborted();
    const doc=frame.contentDocument!;
    doc.open();doc.write('<!doctype html><html><head></head><body></body></html>');doc.close();
    doc.documentElement.lang=content.lang||document.documentElement.lang||'en';
    const sheet=doc.createElement('style');
    sheet.textContent=styles;
    doc.head.append(sheet);
    const main=doc.createElement('main');main.id='plateMount';
    doc.body.append(main);main.append(root);
    const unit=paperUnit(doc);
    if(unit!==1){
      main.style.setProperty('zoom',String(unit),'important');
      main.style.setProperty('max-width','none','important');
      main.style.setProperty('max-inline-size','none','important');
      main.style.transformOrigin='top left';main.style.transform='scale('+(1/unit)+')';
    }
    preparePrintTables(root,geometry.contentWidth);
    await resourcesReady(doc);abort.signal.throwIfAborted();
    // Measure marker gutters in the print frame even on an immediate print
    // following load, before the live view's first resize notification.
    if(block)layoutOfficeLists(root);
    await typesetPrintMath(frame,document,abort.signal,renderOptions);
    await resourcesReady(doc);await nextLayout(owner);abort.signal.throwIfAborted();
    fitPrintBlocks(root,geometry.contentHeight);
    await nextLayout(owner);abort.signal.throwIfAborted();
    let heightPt=geometry.heightMm*72/25.4;
    if('widthPt' in options){
      heightPt=options.heightPt??officeContentHeightPt(main);
      if(heightPt>14400)throw Error('Content exceeds the single-sheet limit. Supply a PDF page height to paginate.');
      sheet.textContent+='\n@page{size:'+options.widthPt+'pt '+heightPt+'pt;margin:0}';
    }
    const formulas=[...root.querySelectorAll<HTMLElement>('[data-export-math-source]')].map(element=>({
      element,source:element.getAttribute('data-slate-tex-expression')??'',
      typesetSource:element.dataset.exportMathSource??'',
      firstNumber:Number(element.dataset.printFirstNumber??0),
    }));
    return capture({root,page:main,widthPt:'widthPt' in options?options.widthPt:geometry.widthMm*72/25.4,heightPt,formulas},sheet,assets);
  };
  try{return await Promise.race([prepare(),timeout]);}
  finally{if(timer!==undefined)clearTimeout(timer);abort.abort();frame.remove();}
}
