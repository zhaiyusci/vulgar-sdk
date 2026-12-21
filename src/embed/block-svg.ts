// SPDX-License-Identifier: GPL-3.0-or-later
import {selectMathFont} from '../mathjax-document-font';
import {texDefinitions} from '../mathjax-definitions';
import {mathFonts,type MathFont} from '../mathjax-font-assets';
import type {BlockFormulaRequest,BlockFormulaResult,RenderBlockFormulas} from '../block/vector/formulas';

let queue=Promise.resolve();
const renderBlockFormulas:RenderBlockFormulas=requests=>{
  const job=queue.then(async()=>{
    await (MathJax.startup as typeof MathJax.startup & {promise:Promise<unknown>}).promise;
    // One batch is a document. Later formulas may reference earlier ones.
    texDefinitions().clear();
    const stage=document.createElement('div');
    stage.className='block-vector-math-stage';
    document.body.append(stage);
    try{
      MathJax.texReset();
      const result:BlockFormulaResult[]=[];
      for(const request of requests)result.push(await renderFormula(stage,request));
      return result;
    }finally{
      try{MathJax.typesetClear([stage]);}finally{stage.remove();}
    }
  });
  queue=job.then(()=>{},()=>{});
  return job;
};

async function renderFormula(stage:HTMLElement,request:BlockFormulaRequest):Promise<BlockFormulaResult>{
  const {source,display,firstNumber,containerWidthPx:width,fontSize,fontFamily,color,mathFont}=request;
  if(!Object.hasOwn(mathFonts,mathFont))throw Error('Unknown vector math font.');
  MathJax.typesetClear([stage]);
  await selectMathFont(mathFont as MathFont,document);
  // A different measured label width can change the line breaks of an
  // entire equation. Reuse the live advances, dropping CHTML's zero-width
  // fallback family from the font key. Keep the source cache immutable.
  const metrics=MathJax.startup.output?.unknownCache;
  metrics?.clear();
  for(const [key,values] of request.textMetrics??[]){
    metrics?.set(key.replace(/^MJX-[\w-]+-ZERO,\s*/,''),new Map(values));
  }
  if(display)MathJax.texReset(firstNumber);
  Object.assign(stage.style,{width:`${width}px`,fontSize,fontFamily,color});
  stage.textContent=source;
  await MathJax.typesetPromise([stage]);
  const roots=stage.querySelectorAll<SVGSVGElement>(':scope > mjx-container > svg'),svg=roots[0];
  if(roots.length!==1)throw Error('MathJax could not produce a single block formula SVG.');
  const error=svg.querySelector('[data-mml-node="merror"]');
  if(error)throw Error(error.getAttribute('data-mjx-error')||'MathJax could not produce a single block formula SVG.');
  if(svg.querySelector('foreignObject,image,script,style,animate,set,animateTransform,animateMotion'))throw Error('The formula includes unsupported external or non-vector content.');
  for(const anchor of svg.querySelectorAll('a'))anchor.replaceWith(...anchor.childNodes);
  for(const node of svg.querySelectorAll('*')){
    for(const attr of node.attributes){
      if(/^on/i.test(attr.localName)||(attr.localName==='href'&&!attr.value.startsWith('#'))||
        /url\((?!\s*["']?#)/i.test(attr.value)){
        throw Error('Unsafe reference in a block formula SVG.');
      }
    }
  }

  // MathJax's full-width display output uses CSS-pixel top-level coordinates,
  // with percentage-width nested viewports for the body and equation labels.
  // Resolve those viewports while connected to the actual measured layout.
  const nativeBox=svg.hasAttribute('viewBox');
  if(!nativeBox){
    const {width:svgWidth,height}=svg.getBoundingClientRect();
    for(const child of svg.querySelectorAll<SVGSVGElement>('svg[data-table],svg[data-labels]')){
      child.setAttribute('width',String(child.width.baseVal.value));
      child.setAttribute('height',String(child.height.baseVal.value));
      child.setAttribute('overflow','visible');
    }
    svg.setAttribute('viewBox',`0 0 ${svgWidth} ${height}`);
  }
  for(const element of svg.querySelectorAll('text')){
    if(!element.textContent){element.remove();continue;}
    const width=element.getComputedTextLength();
    if(width>0)element.setAttribute('textLength',String(width));
    // MathJax sets an inherited prose family on the parent mtext group.
    // Record the effective face on the text node consumed by the outliner.
    const {fontFamily,fontStyle,fontWeight}=getComputedStyle(element);
    element.setAttribute('font-family',fontFamily);
    element.setAttribute('font-style',fontStyle);
    element.setAttribute('font-weight',fontWeight);
  }
  // The table rule styles normally live in the MathJax browser stylesheet.
  for(const rule of svg.querySelectorAll('line[data-line],rect[data-frame]')){
    const style=getComputedStyle(rule);
    for(const name of ['fill','stroke-width','stroke-linecap','stroke-dasharray'])
      rule.setAttribute(name,style.getPropertyValue(name));
  }
  svg.setAttribute('color',color);
  svg.setAttribute('fill',color);
  svg.setAttribute('overflow','visible');
  const bounds=svg.viewBox.baseVal;
  const unit=Math.min(svg.width.baseVal.value/bounds.width,svg.height.baseVal.value/bounds.height);
  if(!Number.isFinite(unit)||unit<=0||bounds.width<=0||bounds.height<=0)throw Error('Invalid block formula SVG dimensions.');
  for(const attr of ['width','height','style','role','focusable'])svg.removeAttribute(attr);
  const inlineBox=nativeBox&&!display?{y:bounds.y,width:bounds.width,height:bounds.height}:undefined;
  return {svg:new XMLSerializer().serializeToString(svg),width:bounds.width*unit,height:bounds.height*unit,inlineBox};
}

Object.assign(window,{renderBlockFormulas});
