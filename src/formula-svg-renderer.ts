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
  // Empty alignment anchors on tagged rows contain no fallback glyphs.
  for(const anchor of svg.querySelectorAll('text[data-id-align]')){
    if(!anchor.textContent&&!anchor.children.length)anchor.remove();
  }
  for(const element of [svg,...svg.querySelectorAll('*')]){
    if(element.localName==='text'){
      const code=element.textContent?.trim().codePointAt(0);
      if(code!==undefined){
        const point='U+'+code.toString(16).toUpperCase().padStart(4,'0');
        throw Error('The formula uses fallback text for '+point+' and cannot be exported as SVG outlines.');
      }
    }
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

// MathJax stretches a tagged equation to the browser's container. For a
// standalone SVG, use the saved natural width (including the label gutters)
// and put both nested viewports back in the root's 1000-unit coordinate space.
function standaloneViewBox(svg:SVGSVGElement):number[]{
  const native=svg.getAttribute('viewBox');
  const value=native??svg.getAttribute('data-mjx-viewBox')??svg.getAttribute('data-mjx-viewbox');
  const box=value?.trim().split(/[\s,]+/).map(Number);
  if(box?.length!==4||!box.every(Number.isFinite))throw Error('Invalid MathJax SVG viewBox.');
  if(native===null){
    const group=Array.from(svg.children).find(child=>child.localName==='g');
    const table=svg.querySelector('svg[data-table]'),labels=svg.querySelector('svg[data-labels]');
    const row=table?.parentElement;
    if(!group||!table||!row||!labels||labels.parentElement!==row)
      throw Error('Invalid MathJax SVG viewBox.');
    svg.setAttribute('viewBox',box.join(' '));
    svg.removeAttribute('data-mjx-viewBox');
    svg.removeAttribute('data-mjx-viewbox');
    svg.style.removeProperty('min-width');
    group.setAttribute('transform','scale(1,-1)');
    row.setAttribute('transform','translate(0,'+(-box[1])+') scale(1,-1)');
    for(const part of [table,labels]){
      part.setAttribute('width',String(box[2]));
      part.setAttribute('height',String(box[3]));
      part.setAttribute('overflow','visible');
    }
  }
  return box;
}

// MathJax 4.1 supplies these defaults in the page's mtable stylesheet.
// Without them the outer rectangle paints over every cell in an SVG file.
function embedTableRules(svg:SVGSVGElement){
  for(const rule of svg.querySelectorAll('line[data-line],rect[data-frame]')){
    rule.setAttribute('fill','none');
    if(!rule.hasAttribute('stroke-width'))rule.setAttribute('stroke-width',rule.getAttribute('stroke-thickness')??'70');
    const dotted=rule.classList.contains('mjx-dotted');
    if(dotted)rule.setAttribute('stroke-linecap','round');
    if((dotted||rule.classList.contains('mjx-dashed'))&&!rule.hasAttribute('stroke-dasharray'))
      rule.setAttribute('stroke-dasharray',dotted?'0,140':'140');
  }
}

// TeX advances do not include every italic overhang or zero-width accent.
// Enlarge only the image bounds, leaving the formula's spacing intact.
function fitOutlineInk(svg:SVGSVGElement,viewBox:number[]){
  const doc=svg.ownerDocument;
  if(!doc.body || typeof svg.getBBox!=='function')return;
  const probe=doc.createElementNS(svgNamespace,'svg');
  probe.style.cssText='position:absolute;visibility:hidden;pointer-events:none;width:1px;height:1px';
  // The standalone renderer uses fontCache: 'none'. Copy geometry only,
  // never attaching links, user attributes or styles to the document.
  // Keep the two visible viewports of a tagged equation. Other nested SVGs
  // clip extender pieces, whose raw paths would inflate the image bounds.
  function copyGeometry(source:Element,target:SVGElement){
    for(const child of source.children){
      const tag=child.localName;
      const viewport=tag==='svg'&&child.getAttribute('overflow')==='visible'&&
        (child.hasAttribute('data-table')||child.hasAttribute('data-labels'));
      if(!viewport&&tag!=='g'&&tag!=='a'&&tag!=='path'&&tag!=='polygon')continue;
      const item=doc.createElementNS(svgNamespace,tag==='a'?'g':tag);
      if(viewport){
        for(const name of ['width','height','viewBox','preserveAspectRatio','overflow']){
          const value=child.getAttribute(name);
          if(value!==null)item.setAttribute(name,value);
        }
      }
      const transform=child.getAttribute('transform');
      if(transform)item.setAttribute('transform',transform);
      if(tag==='path' || tag==='polygon'){
        const key=tag==='path'?'d':'points';
        item.setAttribute(key,child.getAttribute(key)??'');
      }else copyGeometry(child,item);
      target.append(item);
    }
  }
  copyGeometry(svg,probe);
  doc.body.append(probe);
  try{
    const {x,y,width,height}=probe.getBBox();
    if(!(width>0&&height>0) || !Number.isFinite(x+y+width+height))return;
    const [left,top,w,h]=viewBox;
    // Match MathJax's 0.1-unit viewBox precision to ignore float noise.
    const round=(n:number)=>Math.round(n*10)/10;
    const right=Math.max(left+w,round(x+width)),bottom=Math.max(top+h,round(y+height));
    viewBox[0]=Math.min(left,round(x));
    viewBox[1]=Math.min(top,round(y));
    if(viewBox[0]===left&&viewBox[1]===top&&right===left+w&&bottom===top+h)return;
    if(viewBox[0]!==left||right!==left+w)viewBox[2]=round(right-viewBox[0]);
    if(viewBox[1]!==top||bottom!==top+h)viewBox[3]=round(bottom-viewBox[1]);
    svg.setAttribute('viewBox',viewBox.join(' '));
  }finally{
    probe.remove();
  }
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

      const viewBox=standaloneViewBox(svg);
      embedTableRules(svg);
      if(viewBox[2]>0&&viewBox[3]>0)fitOutlineInk(svg,viewBox);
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
