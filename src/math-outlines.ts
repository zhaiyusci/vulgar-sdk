// SPDX-License-Identifier: GPL-3.0-or-later
import type {SvgMsqrtNTD} from '@mathjax/src/js/output/svg/Wrappers/msqrt.js';
import type {SvgMoNTD} from '@mathjax/src/js/output/svg/Wrappers/mo.js';
import type {BBox} from '@mathjax/src/js/util/BBox.js';
import type {MathFont} from './mathjax-font-assets';
import paths from '../dist/math-outlines.json';

type SvgRoot=SvgMsqrtNTD<Element,Text,Document> & {
  addRoot(parent:Element[],root:SvgRoot['childNodes'][number],box:BBox,top:number):number;
};
type SvgOperator=SvgMoNTD<Element,Text,Document> & {stretchSvg():void};
type Wrapper<T>=new(...args:never[])=>T;
interface Factory<R,O> {
  getNodeClass(kind:'mo'):Wrapper<O>;
  getNodeClass(kind:string):Wrapper<R>;
  setNodeClass(kind:string,wrapper:Wrapper<R>|Wrapper<O>):void;
}

const units=(em:number)=>Math.round(em*1000);

function radical(root:SvgRoot,font:MathFont){
  const box=root.surd.getBBox(), base=root.childNodes[root.base].getOuterBBox();
  const gap=root.getPQ(box)[1];
  // Match CommonMsqrt.computeBBox, including fonts whose two metrics differ.
  const rule=root.font.params.rule_thickness;
  const size=root.surd.size, variants=paths[font];
  const {left,inner,weight,x,rise,hook}=size<0?variants.tall:variants.sizes[size];
  const height=units(box.h+box.d);
  const width=Math.max(inner,units(box.w+base.w));
  const d=`M${left} 0H${width}V${weight}H${inner}L${x} ${height-rise}${hook}Z`;
  return {box,top:base.h+gap+rule,d};
}

// Only intercept vertical assemblies. MathJax still renders whole glyphs
// directly, and decides the height, depth, side bearings and math axis.
function fence(operator:SvgOperator,font:MathFont){
  const char=operator.getText();
  const fences=paths[font].fences;
  if(!Object.hasOwn(fences,char))return;
  const {min,contours}=fences[char as keyof typeof fences], box=operator.getBBox();
  // A few fonts leave a gap between the largest whole glyph and the
  // shortest assembly. Fit the intact curves into that interval.
  const height=Math.max(min,units(box.h+box.d));
  const d=contours.map(parts=>parts.map(({x,anchor,y,curve},i)=>
    (i?'L':'M')+x+' '+(anchor*height+y)+curve).join('')+'Z').join('');
  return {box,char,height,d};
}

function installSvg(factory:Factory<SvgRoot,SvgOperator>,font:MathFont){
  const Operator=factory.getNodeClass('mo');
  factory.setNodeClass('mo',class extends Operator {
    override stretchSvg(){
      const shape=fence(this,font);
      if(!shape)return super.stretchSvg();
      const {box:{h,d},char,height}=shape;
      const transform=`translate(0,${this.fixed(h)}) scale(1,${-units(h+d)/height})`;
      for(const node of this.dom){
        if(node)this.adaptor.append(node,this.svg('path',{
          d:shape.d,transform,'fill-rule':'evenodd','data-c':char.codePointAt(0)!.toString(16).toUpperCase(),
        }));
      }
    }
  });
  for(const kind of ['msqrt','mroot']){
    const Base=factory.getNodeClass(kind);
    factory.setNodeClass(kind,class extends Base {
      override toSVG(parents:Element[]){
        const {box,top,d}=radical(this,font);
        const nodes=this.standardSvgNodes(parents);
        const x=this.addRoot(nodes,this.childNodes[this.root],box,top);
        // The enclosing MathJax group already applies the script scale.
        const transform=`translate(${this.fixed(x)},${this.fixed(top)}) scale(1,-1)`;
        this.adaptor.append(nodes[0],this.svg('path',{d,transform,'data-c':'221A'}));
        const base=this.childNodes[this.base], container=this.svg('g');
        this.adaptor.append(nodes[0],container);
        base.toSVG([container]);
        base.place(x+box.w,0);
      }
    });
  }
}

export function installMathOutlines(output:unknown,font:MathFont){
  const jax=output as {factory:Factory<SvgRoot,SvgOperator>};
  installSvg(jax.factory,font);
}
