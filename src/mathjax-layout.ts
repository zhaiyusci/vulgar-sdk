// SPDX-License-Identifier: GPL-3.0-or-later
import type {MathFont} from './mathjax-font-assets';
import {installMathFontLayout} from './install-math-delimiters';

// Use MathJax's line boxes for wide formulas. Browser-inserted breakpoints
// can change the height of even a short inline formula and have no SVG peer.
export function mathLinebreaks(){
  return {displayOverflow:'linebreak',linebreaks:{inline:false,width:'100%'}};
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

function installEditorLinebreaks(factory:OutputFactory,visitor:LinebreakVisitor){
  // An editing region is an extra mrow. It must not count as a nesting
  // level when MathJax scores possible breaks against the original TeX.
  // A marked space such as \quad uses mstyle instead of mrow.
  for(const kind of ['mrow','mstyle']){
    visitor.setNodeHandler(kind,(row,line)=>{
      const classes=String(row.node.attributes.get('class')??'');
      // Numbered equation cells already supply the outer mrow even
      // without editing marks, so preserve that level.
      const cellRow=kind==='mrow'&&row.parent?.parent?.node.kind==='mtd';
      if(!cellRow&&classes.split(/\s+/).includes('math-region'))visitor.visitInferredMrowNode(row,line);
      else if(kind==='mrow')visitor.visitMrowNode(row,line);
      else visitor.visitDefault(row,line);
    });
  }
  // CHTML drops a space used as a line break. The shared line metrics
  // would otherwise add its width to the next line of the SVG.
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
      // neither renderer paints it between inline lines.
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

/** Configure every output instance, including processors created on font switches. */
export function installMathLayout(output:unknown,font:MathFont):void {
  if(!output)return;
  const {factory,linebreaks,options}=output as {
    factory:OutputFactory;linebreaks:LinebreakVisitor;options?:{displayOverflow?:string};
  };
  // Standalone SVGs are sized to their contents and have no page width.
  if(options?.displayOverflow==='linebreak')installEditorLinebreaks(factory,linebreaks);
  installMathFontLayout(output,font);
}
