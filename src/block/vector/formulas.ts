// SPDX-License-Identifier: GPL-3.0-or-later
import {equationNumberingEnabled,hostFeatures} from '../../host-features';
import type {LiveDocumentLayout} from '../../document-editor-session';
import type {RenderedFormula} from '../../math-editor';
import type {BlockVectorBox,BlockVectorSvg} from './index';

export interface BlockFormulaRequest extends RenderedFormula {
  fontSize:string;
  fontFamily:string;
  color:string;
}
export interface BlockFormulaResult {
  svg:string;width:number;height:number;
  /** Native MathJax coordinates in thousandths of an em, with the baseline at y=0. */
  inlineBox?:{y:number;width:number;height:number};
}
export type RenderBlockFormulas=(requests:readonly BlockFormulaRequest[])=>Promise<BlockFormulaResult[]>;
type RendererWindow=Window&{renderBlockFormulas?:RenderBlockFormulas};
const renderers=new WeakMap<Document,Promise<RenderBlockFormulas>>();

/** The SVG output processor must not replace the editor's live CHTML processor.
 * A frame is shared only by captures from the same mounted editor page. */
function renderer(doc:Document):Promise<RenderBlockFormulas>{
  const existing=renderers.get(doc);
  if(existing)return existing;
  const frame=doc.createElement('iframe');
  const url=new URL('block-svg.html',doc.baseURI);
  if(!equationNumberingEnabled)url.searchParams.set('equationNumbering','0');
  if(hostFeatures.mathFonts==='default')url.searchParams.set('mathFonts','default');
  frame.src=url.href;
  frame.setAttribute('aria-hidden','true');
  frame.tabIndex=-1;
  frame.style.cssText='position:fixed;left:-20000px;top:0;width:1px;height:1px;visibility:hidden;pointer-events:none;border:0';
  const pending=new Promise<RenderBlockFormulas>((resolve,reject)=>{
    const fail=()=>{
      clearTimeout(timer);
      reject(Error('Could not load the block SVG renderer.'));
    };
    const timer=setTimeout(fail,30000);
    frame.addEventListener('load',()=>{
      try{
        const render=(frame.contentWindow as RendererWindow|null)?.renderBlockFormulas;
        if(!render){fail();return;}
        clearTimeout(timer);
        resolve(render);
      }catch{fail();}
    },{once:true});
    frame.addEventListener('error',fail,{once:true});
    doc.body.append(frame);
  }).catch(error=>{
    frame.remove();
    renderers.delete(doc);
    throw error;
  });
  renderers.set(doc,pending);
  return pending;
}

export async function captureFormulas(
  sources:LiveDocumentLayout['formulas'],elements:readonly HTMLElement[],
  box:(rect:BlockVectorBox)=>BlockVectorBox,
):Promise<Map<HTMLElement,BlockVectorSvg>>{
  if(!elements.length)return new Map();
  const doc=elements[0].ownerDocument,view=doc.defaultView!;
  // Read geometry and computed styles before yielding. Rendering may need to
  // load fonts, and must never mix those results with a later editor layout.
  const entries=elements.map(element=>{
    const source=sources.get(element);
    const math=element.querySelector<HTMLElement>('mjx-container > mjx-math');
    if(!source||!math)throw Error('A formula has not finished typesetting.');
    const mark=source.display?null:doc.createElement('span');
    if(mark)mark.style.cssText='display:inline-block;width:0;height:0;line-height:0;vertical-align:baseline';
    return {element,math,source,mark};
  });
  // A CHTML box includes CSS struts and rounded padding. Measure the actual
  // line baseline instead, batching the probes into a single layout pass.
  function measure({element,math,source,mark}:typeof entries[number]){
    const position=box(math.getBoundingClientRect());
    const {fontSize,fontFamily}=view.getComputedStyle(element);
    const {color,paddingTop,paddingBottom,fontSize:mathSize}=view.getComputedStyle(math);
    // Browser CHTML padding contributes to line metrics, outside the SVG ink.
    const top=parseFloat(paddingTop)*0.75,bottom=parseFloat(paddingBottom)*0.75;
    const geometry={...position,y:position.y+top,height:position.height-top-bottom};
    const request:BlockFormulaRequest={...source,fontSize,fontFamily,color};
    const baseline=mark?box(mark.getBoundingClientRect()).y:undefined;
    return {element,geometry,request,baseline,em:parseFloat(mathSize)*0.75};
  }
  let formulas;
  try{
    for(const {math,mark} of entries)if(mark)math.after(mark);
    formulas=entries.map(measure);
  }finally{
    for(const {mark} of entries)mark?.remove();
  }
  const render=await renderer(doc);
  const vectors=await render(formulas.map(formula=>formula.request));
  if(vectors.length!==formulas.length)throw Error('Incomplete block formula batch.');
  return new Map(formulas.map(({element,geometry,baseline,em},index)=>{
    const {svg,width,height,inlineBox}=vectors[index];
    if(inlineBox && baseline!==undefined){
      // Use the same scale on both axes, independent of surrounding scripts.
      const unit=em/1000;
      return [element,{kind:'svg',svg,x:geometry.x,y:baseline+inlineBox.y*unit,
        width:inlineBox.width*unit,height:inlineBox.height*unit}];
    }
    // Zero-width TeX boxes can still paint visible overhangs.
    const scale=geometry.width>0?geometry.width/width:geometry.height>0?geometry.height/height:0.75;
    const item:BlockVectorSvg={...geometry,kind:'svg',svg,
      width:geometry.width>0?geometry.width:width*scale,
      height:geometry.height>0?geometry.height:height*scale};
    return [element,item];
  }));
}
