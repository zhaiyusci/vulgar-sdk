// SPDX-License-Identifier: GPL-3.0-or-later
import type {ChtmlMsqrtNTD} from '@mathjax/src/js/output/chtml/Wrappers/msqrt.js';
import type {SvgMsqrtNTD} from '@mathjax/src/js/output/svg/Wrappers/msqrt.js';
import type {ChtmlMoNTD} from '@mathjax/src/js/output/chtml/Wrappers/mo.js';
import type {SvgMoNTD} from '@mathjax/src/js/output/svg/Wrappers/mo.js';
import type {BBox} from '@mathjax/src/js/util/BBox.js';
import type {MathFont} from './mathjax-font-assets';
import paths from '../dist/math-outlines.json';

type ChtmlRoot=ChtmlMsqrtNTD<Element,Text,Document> & {
  addRoot(parent:Element,root:ChtmlRoot['childNodes'][number],box:BBox,top:number):void;
};
type SvgRoot=SvgMsqrtNTD<Element,Text,Document> & {
  addRoot(parent:Element[],root:SvgRoot['childNodes'][number],box:BBox,top:number):number;
};
type ChtmlOperator=ChtmlMoNTD<Element,Text,Document> & {stretchHTML(nodes:Element[]):void};
type SvgOperator=SvgMoNTD<Element,Text,Document> & {stretchSvg():void};
type Wrapper<T>=new(...args:never[])=>T;
interface Factory<R,O> {
  getNodeClass(kind:'mo'):Wrapper<O>;
  getNodeClass(kind:string):Wrapper<R>;
  setNodeClass(kind:string,wrapper:Wrapper<R>|Wrapper<O>):void;
}

const svgNS='http://www.w3.org/2000/svg';
const units=(em:number)=>Math.round(em*1000);

// A transformed page can snap an SVG viewport to whole CSS pixels before
// zoom. Allow ink at the edge of the viewBox to retain its true outline.
function inlineOutline(adaptor:ChtmlRoot['adaptor'],char:string,d:string,width:number,height:number,
    style:Record<string,string>){
  const path=adaptor.node('path',{d,fill:'currentColor','fill-rule':'evenodd'},[],svgNS);
  return adaptor.node('svg',{
    role:'img','aria-label':char,focusable:'false',viewBox:`0 0 ${width} ${height}`,preserveAspectRatio:'none',
    style:{display:'block',width:'100%',overflow:'visible','pointer-events':'none',...style},
  },[path],svgNS);
}

// One closed outline, in local 1/1000 em units, with the origin at the top
// left. The only variable lengths are the bar and, for tall roots, the stem.
// MathJax still chooses the font variant, clearance and position of the index.
function radical(root:ChtmlRoot|SvgRoot,font:MathFont){
  const box=root.surd.getBBox(), base=root.childNodes[root.base].getOuterBBox();
  const gap=root.getPQ(box)[1];
  // Match CommonMsqrt.computeBBox, including fonts whose two metrics differ.
  const rule=root.font.params.rule_thickness;
  const size=root.surd.size, variants=paths[font];
  const {left,inner,weight,x,rise,hook}=size<0?variants.tall:variants.sizes[size];
  const height=units(box.h+box.d);
  const width=Math.max(inner,units(box.w+base.w));
  const d=`M${left} 0H${width}V${weight}H${inner}L${x} ${height-rise}${hook}Z`;
  return {box,top:base.h+gap+rule,gap,rule,width,height,d};
}

// Only intercept vertical assemblies. MathJax still renders whole glyphs
// directly, and decides the height, depth, side bearings and math axis.
function fence(operator:ChtmlOperator|SvgOperator,font:MathFont){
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

function installChtml(factory:Factory<ChtmlRoot,ChtmlOperator>,font:MathFont){
  const Operator=factory.getNodeClass('mo');
  factory.setNodeClass('mo',class extends Operator {
    override stretchHTML(nodes:Element[]){
      const shape=fence(this,font);
      if(!shape)return super.stretchHTML(nodes);
      const {box:{w,h,d},char,height}=shape;
      for(const node of nodes){
        if(!node)continue;
        const svg=inlineOutline(this.adaptor,char,shape.d,units(w),height,{height:'100%'});
        // MathJax clips overhanging assembly pieces here. On an intact
        // path that clip can slice off a rounded tip before page scaling.
        const style={width:this.em(w),height:this.em(h+d),verticalAlign:this.em(-d),clipPath:'none'};
        this.adaptor.append(node,this.html('mjx-stretchy-v',{style},[svg]));
      }
    }
  });
  for(const kind of ['msqrt','mroot']){
    const Base=factory.getNodeClass(kind);
    factory.setNodeClass(kind,class extends Base {
      static styles={
        'mjx-root':{display:'inline-block','white-space':'nowrap'},
        'mjx-sqrt':{display:'inline-block',position:'relative'},
        'mjx-surd':{display:'inline-block','vertical-align':'top'},
        // The Lete and DINish adapters normally paint a separate pseudo-rule.
        'mjx-sqrt > mjx-box::before':{content:'none !important'},
      };
      override toCHTML(parents:Element[]){
        const {box,top,gap,rule,width,height,d}=radical(this,font);
        const [parent]=this.standardChtmlNodes(parents);
        if(this.root!=null){
          const index=this.html('mjx-root');
          this.adaptor.append(parent,index);
          this.addRoot(index,this.childNodes[this.root],box,top);
        }
        // Keep the layout advance separate from the ink. The SVG spans the
        // whole root, including the actual CHTML width of the radicand.
        const above=this.em(this.font.params.surd_height);
        const extent=this.em(height/1000);
        const svg=inlineOutline(this.adaptor,'√',d,width,height,{position:'absolute',left:'0',top:above,height:extent});
        const surd=this.html('mjx-surd',{style:{width:this.em(box.w),height:extent}},[svg]);
        const base=this.html('mjx-box',{style:{paddingTop:this.em(gap),marginTop:this.em(rule)}});
        const sqrt=this.html('mjx-sqrt',{style:{paddingTop:above,paddingBottom:0}},[surd,base]);
        if(this.surd.size<0)this.adaptor.addClass(sqrt,'mjx-tall');
        this.adaptor.append(parent,sqrt);
        this.childNodes[this.base].toCHTML([base]);
      }
    });
  }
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
  const jax=output as {name:'CHTML';factory:Factory<ChtmlRoot,ChtmlOperator>}|{name:'SVG';factory:Factory<SvgRoot,SvgOperator>};
  if(jax.name==='CHTML')installChtml(jax.factory,font);
  if(jax.name==='SVG')installSvg(jax.factory,font);
}
