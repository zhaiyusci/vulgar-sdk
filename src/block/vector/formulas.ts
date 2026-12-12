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
export interface BlockFormulaResult {svg:string;width:number;height:number}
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
  const formulas=elements.map(element=>{
    const source=sources.get(element);
    const math=element.querySelector<HTMLElement>('mjx-container > mjx-math');
    if(!source||!math)throw Error('A formula has not finished typesetting.');
    const position=box(math.getBoundingClientRect());
    const {fontSize,fontFamily}=view.getComputedStyle(element);
    const {color,paddingTop,paddingBottom}=view.getComputedStyle(math);
    // Browser CHTML padding contributes to line metrics, outside the SVG ink.
    const top=parseFloat(paddingTop)*0.75,bottom=parseFloat(paddingBottom)*0.75;
    const geometry={...position,y:position.y+top,height:position.height-top-bottom};
    const request:BlockFormulaRequest={...source,fontSize,fontFamily,color};
    return {element,geometry,request};
  });
  const render=await renderer(doc);
  const vectors=await render(formulas.map(formula=>formula.request));
  if(vectors.length!==formulas.length)throw Error('Incomplete block formula batch.');
  return new Map(formulas.map(({element,geometry},index)=>{
    const {svg,width,height}=vectors[index];
    // Zero-width TeX boxes can still paint visible overhangs.
    const scale=geometry.width>0?geometry.width/width:geometry.height>0?geometry.height/height:0.75;
    const item:BlockVectorSvg={...geometry,kind:'svg',svg,
      width:geometry.width>0?geometry.width:width*scale,
      height:geometry.height>0?geometry.height:height*scale};
    return [element,item];
  }));
}
