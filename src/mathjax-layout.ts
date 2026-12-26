// SPDX-License-Identifier: GPL-3.0-or-later
import {paperUnit} from './paper-scale';
import type {MathFont} from './mathjax-font-assets';
import type {AbstractMmlTokenNode,MmlNode} from '@mathjax/src/js/core/MmlTree/MmlNode.js';
import type ParseOptions from '@mathjax/src/js/input/tex/ParseOptions.js';
import {installSvgFontLayout} from './install-math-delimiters';
import {installMathOutlines} from './math-outlines';

// Use MathJax's line boxes for wide formulas. Browser-inserted breakpoints
// can change the height of even a short inline formula and have no SVG peer.
export function mathLinebreaks(){
  return {displayOverflow:'linebreak',linebreaks:{inline:false,width:'100%'}};
}

const operator=(node:MmlNode)=>node?.kind==='mo'?(node as AbstractMmlTokenNode).getText():'';
function thinKern(node:MmlNode,width:string){
  const space=node?.kind==='mstyle'?node.childNodes[0]?.childNodes[0]:node;
  return space?.kind==='mspace'&&space.attributes.get('width')===width;
}

// The editor's item already groups the three parts of \idotsint. Group the
// AMS expansion in unmarked TeX as well, before semantic enrichment can
// attach one integral to the preceding relation and the other to its operand.
function groupIntegral(row:MmlNode,index:number,limits=false){
  const items=row.childNodes;
  if(!row.isKind('mrow')||(!row.isInferred&&items.length===3))return;
  const group=row.factory.create('mrow',{},items.slice(index,index+3));
  // AMS can append invisible function application to a \limits operator.
  // The new row gets its own implicit operator during enrichment.
  const count=limits&&operator(items[index+3])==='\u2061'?4:3;
  items.splice(index,count,group);
  group.parent=row;
}

function groupDottedIntegrals({math,data}:{math:{math:string};data:ParseOptions}){
  if(!math.math.includes('\\idotsint'))return;
  for(const dot of data.getList('mo')){
    if(operator(dot)!=='⋯')continue;
    const row=dot.parent,items=row.childNodes,i=items.indexOf(dot)-1;
    const last=items[i+2]?.coreMO();
    if(operator(items[i])!=='∫'||operator(last)!=='∫')continue;
    dot.attributes.set('linebreak','nobreak');
    last.attributes.set('linebreak','nobreak');
    // \idotsint\limits expands to \!\!\mathop{\,\,\int\cdots\int}.
    // Keep the compensating kerns with the scripted operator.
    const atom=row.parent;
    if(atom.kind==='TeXAtom'&&i===2&&items.length===5&&thinKern(items[0],'0.167em')&&thinKern(items[1],'0.167em')){
      const op=atom.parent.isKind('munderover')?atom.parent:atom;
      const outer=op.parent,j=outer.childNodes.indexOf(op)-2;
      if(thinKern(outer.childNodes[j],'-0.167em')&&thinKern(outer.childNodes[j+1],'-0.167em'))groupIntegral(outer,j,true);
    }else groupIntegral(row,i);
  }
}

export function installIntegralGroups(input:unknown){
  const tex=input as {postFilters:{add(filter:typeof groupDottedIntegrals,priority:number):void}};
  // MathJax 4 cleans the scripts at -7 and applies inherited styles at -6.
  tex.postFilters.add(groupDottedIntegrals,-6.5);
}

// During the initial layout an inline-block can shrink to the width of
// the raw TeX (even "A+B"). Give MathJax the same measure as the editor's
// staging element, then let the rendered formula use its natural width.
export async function typesetAtLineWidth(elements:HTMLElement[],typeset:()=>Promise<unknown>){
  const widths=elements.map(element=>element.style.width);
  try{
    for(const element of elements)element.style.width='100%';
    await typeset();
  }finally{
    elements.forEach((element,index)=>{element.style.width=widths[index];});
  }
}

interface MathNode {
  node:{kind:string;attributes:{get(key:string):unknown}};
  parent?:MathNode;
}
interface MathWrapper {
  parent:unknown;
  node:MathNode['node'];
  jax:{math:{display:boolean}};
  containerWidth:number;
  childNodes:{breakToWidth(width:number):void;getBBox():LineBox;lineBBox:{lineLeading:number}[]}[];
  computeBBox(box:LineBox,recompute?:boolean):void;
}
interface Wrappers {
  math:MathWrapper;
  mspace:{breakCount:number;computeLineBBox(i:number):{w:number;isFirst:boolean}};
  mtable:MathNode & {
    isTop:boolean;hasLabels:boolean;containerWidth:number;bbox:{w:number};
    getBBoxLR():number[];
  };
}
type Wrapper<K extends keyof Wrappers>=new(...args:never[])=>Wrappers[K];
interface OutputFactory {
  getNodeClass<K extends keyof Wrappers>(kind:K):Wrapper<K>;
  setNodeClass<K extends keyof Wrappers>(kind:K,wrapper:Wrapper<K>):void;
}
interface LineBox {
  w:number;
  d:number;
  pwidth:string;
  updateFrom(box:LineBox):void;
}
interface LinebreakVisitor {
  setNodeHandler(kind:string,handler:(row:MathNode,line:number)=>void):void;
  visitDefault(row:MathNode,line:number):void;
  visitMrowNode(row:MathNode,line:number):void;
  visitInferredMrowNode(row:MathNode,line:number):void;
}

// An editing class can land on a native MathML node or introduce a new
// group. Only the latter should be ignored when scoring a line break.
function extraEditorGroup(row:MathNode){
  const {kind,attributes}=row.node;
  if(!String(attributes.get('class')??'').split(/\s+/).includes('math-region'))return false;
  const parent=row.parent?.node;
  const owner=parent?.kind==='inferredMrow'?row.parent?.parent?.node:parent;
  // An editable script base adds a TeXAtom around a fenced expression.
  // The inner row of the fence is present in plain TeX as well.
  if(kind==='TeXAtom')return owner?.kind==='TeXAtom'&&attributes.get('data-semantic-type')==='fenced';
  if(kind==='mstyle')return !attributes.get('mathcolor');
  if(owner?.kind==='mtd')return !attributes.get('data-semantic-type');
  // Fractions and radicals break their arguments independently.
  if(owner?.kind==='mfrac'||owner?.kind==='msqrt'||owner?.kind==='mroot')return false;
  return owner?.attributes.get('data-semantic-type')!=='fenced';
}

function installEditorLinebreaks(factory:OutputFactory,visitor:LinebreakVisitor){
  for(const kind of ['mrow','mstyle','TeXAtom']){
    visitor.setNodeHandler(kind,(row,line)=>{
      if(extraEditorGroup(row))visitor.visitInferredMrowNode(row,line);
      else if(kind==='mrow')visitor.visitMrowNode(row,line);
      else visitor.visitDefault(row,line);
    });
  }
  // A space used as a line break contributes no advance on the next line.
  const SpaceBase=factory.getNodeClass('mspace');
  factory.setNodeClass('mspace',class extends SpaceBase {
    override computeLineBBox(i:number){
      const box=super.computeLineBBox(i);
      if(i===1&&this.breakCount&&box.w>0){box.w=0;box.isFirst=true;}
      return box;
    }
  });
  // MathJax normally breaks only display math. An inline formula in an
  // inline-block also needs to wrap if it exceeds the entire line.
  const Base=factory.getNodeClass('math');
  factory.setNodeClass('math',class extends Base {
    override computeBBox(box:LineBox,recompute=false){
      super.computeBBox(box,recompute);
      if(this.parent||this.jax.math.display||this.node.attributes.get('overflow')!=='linebreak')return;
      const width=this.containerWidth;
      if(!(width>0&&box.w>width))return;
      const row=this.childNodes[0];
      row.breakToWidth(width);
      box.updateFrom(row.getBBox());
      // MathJax includes display leading in the shared bounding box but
      // the SVG does not paint it between inline lines.
      for(const line of row.lineBBox.slice(0,-1))box.d-=line.lineLeading;
      // Keep the natural width and baseline of the longest line. A 100%
      // SVG viewport would stretch the rows to the entire paragraph.
      box.pwidth='';
    }
  });

  // For centred equations MathJax mirrors the label gutter on both sides.
  // A wide, indivisible term can still overflow after the line breaks. Use
  // as much of the empty opposite gutter as needed, keeping the tag clear.
  const TableBase=factory.getNodeClass('mtable');
  factory.setNodeClass('mtable',class extends TableBase {
    override getBBoxLR(){
      const [left,right]=super.getBBoxLR();
      if(!this.isTop||!this.hasLabels||left!==right||!left||!(this.containerWidth>0)||
        this.node.attributes.get('width')!=='auto')return [left,right];
      const space=Math.max(0,Math.min(left,this.containerWidth-this.bbox.w-right));
      return this.node.attributes.get('side')==='left'?[left,space]:[space,right];
    }
  });
}

interface SvgMetrics {
  name:string;
  font:{params:{x_height:number}};
  ex(value:number):string;
  measureTextNode(text:SVGTextElement):{w:number;h:number;d:number};
  measureMetrics(probe:HTMLElement,family:boolean):{em:number;ex:number;scale:number;containerWidth:number};
}

/** One em is the requested type size in every output. MathJax's browser
 * default fits the math x-height to the surrounding prose (and its device
 * rounded ex probe). That also changes wrapping when the prose face changes.
 * Keep its family discovery, but supply the actual logical em and measure. */
function installSvgMetrics(jax:SvgMetrics){
  if(jax.name!=='SVG'||!jax.measureMetrics)return;
  const measure=jax.measureMetrics;
  jax.measureMetrics=function(node,family){
    const metrics=measure.call(this,node,family);
    metrics.ex=metrics.em*this.font.params.x_height;
    metrics.scale=1;
    const width=Number(node.parentElement?.dataset.mathMeasure);
    if(width>0)metrics.containerWidth=width;
    return metrics;
  };
  jax.ex=value=>Number(value.toFixed(6))+'em';
  const upstream=jax.measureTextNode;
  jax.measureTextNode=function(node){
    // Measure explicit text (including equation labels) in local glyph
    // coordinates. A 1ex viewport rounds the probe at the monitor's DPI.
    const doc=node.ownerDocument;
    if(!doc?.body||!node.getComputedTextLength)return upstream.call(this,node);
    const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.style.cssText='position:absolute;left:0;top:0;visibility:hidden;pointer-events:none;width:1000px;height:1000px';
    svg.style.zoom=String(paperUnit(doc));
    const text=node.cloneNode(true) as SVGTextElement;
    text.removeAttribute('transform');
    text.setAttribute('text-rendering','geometricPrecision');
    svg.append(text);
    doc.body.append(svg);
    try{return {w:text.getComputedTextLength()/1000,h:.75,d:.2};}
    finally{svg.remove();}
  };
}

/** Configure every output instance, including processors created on font switches. */
export function installMathLayout(output:unknown,font:MathFont):void {
  if(!output)return;
  installSvgMetrics(output as SvgMetrics);
  const {factory,linebreaks,options}=output as {
    factory:OutputFactory;linebreaks:LinebreakVisitor;options?:{displayOverflow?:string};
  };
  // Standalone SVGs are sized to their contents and have no page width.
  if(options?.displayOverflow==='linebreak')installEditorLinebreaks(factory,linebreaks);
  installSvgFontLayout(output,font);
  installMathOutlines(output,font);
}
