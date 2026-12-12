const svgNamespace='http://www.w3.org/2000/svg';

export interface FormulaSvgRequest {
  latex:string;
  fontSizePt:number;
  display?:boolean;
  color?:string;
  font?:string;
  outlineOnly?:boolean;
}

export interface FormulaSvgResult {
  svg:string;
  widthPt:number;
  heightPt:number;
  /** Distance from the baseline to the bottom of the SVG, in points. */
  depthPt:number;
}

/** A MathJax SVG runtime that produces a single SVG per expression. */
export interface FormulaSvgRuntime {
  startup:{promise:PromiseLike<unknown>};
  texReset():void;
  tex2svgPromise(source:string,options:{display:boolean;em:number;ex:number}):Promise<Element>;
}

export interface FormulaSvgRendererOptions {
  runtime:FormulaSvgRuntime;
  /** Called for each render. An omitted font selects the runtime's default. */
  selectFont?:(font:string|undefined)=>void|Promise<void>;
  serializeSvg?:(svg:SVGSVGElement)=>string;
}

const renderQueues=new WeakMap<FormulaSvgRuntime,Promise<void>>();
const outlineElements=new Set([
  'svg','g','path','defs','use','rect','line','polygon','polyline','circle','ellipse','title','desc','clipPath','symbol',
]);

function prepareOutlines(svg:SVGSVGElement,color:string){
  for(const link of svg.querySelectorAll('a'))link.replaceWith(...link.childNodes);
  for(const element of [svg,...svg.querySelectorAll('*')]){
    if(element.namespaceURI!==svgNamespace||!outlineElements.has(element.localName))
      throw Error('The formula contains content that cannot be exported as SVG outlines.');
    for(const attribute of element.attributes){
      const name=attribute.localName.toLowerCase(),value=attribute.value.trim();
      if(name.startsWith('on')||name==='base'||(name==='href'&&!/^#[\w:.-]+$/.test(value))||
        /url\(/i.test(value.replace(/url\(\s*(['"]?)#[\w:.-]+\1\s*\)/gi,'')))
        throw Error('The formula SVG contains an external reference or active content.');
    }
  }
  svg.setAttribute('fill',color);
  for(const name of ['style','role','focusable'])svg.removeAttribute(name);
}

/**
 * Use an SVG runtime with inline breaking disabled and a standalone font cache
 * (none or local). The runtime owns TeX package and macro configuration.
 */
export function createFormulaSvgRenderer({
  runtime,selectFont,serializeSvg=svg=>new XMLSerializer().serializeToString(svg),
}:FormulaSvgRendererOptions){
  return async function renderFormulaSvg({
    latex,fontSizePt,display=false,font,outlineOnly=false,color=outlineOnly?'#000000':'black',
  }:FormulaSvgRequest):Promise<FormulaSvgResult>{
    if(typeof latex!=='string'||!latex.trim())throw Error('Enter a LaTeX formula to render.');
    const em=fontSizePt*(96/72);
    if(!Number.isFinite(fontSizePt)||!Number.isFinite(em)||em<=0){
      throw Error('The formula font size must be a positive number of points.');
    }
    if(font!==undefined&&!selectFont)throw Error('This formula renderer cannot select a font.');
    if(outlineOnly&&!/^#[0-9a-f]{6}$/i.test(color))throw Error('Outline SVG color must be a six-digit hex value.');

    // Selecting a font and resetting TeX alter the same runtime used in conversion.
    const job=(renderQueues.get(runtime)??Promise.resolve()).then(async()=>{
      await runtime.startup.promise;
      await selectFont?.(font);
      runtime.texReset();
      const container=await runtime.tex2svgPromise(latex,{display,em,ex:em/2});
      const roots=Array.from(container.children).filter((child):child is SVGSVGElement=>
        child.localName==='svg'&&child.namespaceURI===svgNamespace,
      );
      if(roots.length!==1)throw Error('MathJax did not produce a single SVG for this formula.');
      const [svg]=roots;
      const error=svg.querySelector('[data-mml-node="merror"]');
      if(error)throw Error(error.getAttribute('data-mjx-error')||'MathJax could not render this formula.');

      const viewBox=svg.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
      if(viewBox?.length!==4||!viewBox.every(Number.isFinite))throw Error('Invalid MathJax SVG viewBox.');
      // MathJax's viewBox uses thousandths of an em and places the baseline at y=0.
      const [,y,width,height]=viewBox;
      const unit=fontSizePt/1000;
      const widthPt=width*unit,heightPt=height*unit,depthPt=Math.max(0,(y+height)*unit);
      if(![widthPt,heightPt,depthPt].every(Number.isFinite)||widthPt<=0||heightPt<=0){
        throw Error('Invalid MathJax SVG dimensions.');
      }
      svg.setAttribute('xmlns',svgNamespace);
      svg.setAttribute('width',`${widthPt}pt`);
      svg.setAttribute('height',`${heightPt}pt`);
      svg.setAttribute('color',color);
      if(outlineOnly)prepareOutlines(svg,color);
      else{
        svg.style.removeProperty('vertical-align');
        if(!svg.style.length)svg.removeAttribute('style');
      }
      return {widthPt,heightPt,depthPt,svg:serializeSvg(svg)};
    });
    renderQueues.set(runtime,job.then(()=>{},()=>{}));
    return job;
  };
}
