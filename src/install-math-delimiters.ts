// SPDX-License-Identifier: GPL-3.0-or-later
import type {MathFont} from './mathjax-font-assets';
import type {DOMAdaptor} from '@mathjax/src/js/core/DOMAdaptor.js';
import type {StyleJson} from '@mathjax/src/js/util/StyleJson.js';

interface DelimiterInternals {
  input:{tex:{
    MapHandler:{MapHandler:{getMap(name:string):{lookup(name:string):unknown;add(name:string,token:unknown):void}}};
    Token:{Token:new(name:string,character:string,attributes:null)=>unknown};
  }};
}

/** Register the Unicode double brackets in the existing TeX delimiter map.
 * MathJax's font and operator dictionary already provide their glyphs and
 * stretching. Only the TeX delimiter names are absent from its base map.
 * Run before startup.defaultReady in both the editor and exported reader.
 */
export function installMathDelimiters(internals:unknown):void {
  const {MapHandler,Token}=(internals as DelimiterInternals).input.tex;
  const delimiters=MapHandler.MapHandler.getMap('delimiter');
  for(const [name,character] of [['\\llbracket','⟦'],['\\rrbracket','⟧'],['\\lBrack','⟦'],['\\rBrack','⟧'],['⟦','⟦'],['⟧','⟧']]){
    if(!delimiters.lookup(name))delimiters.add(name,new Token.Token(name,character,null));
  }
}

interface Delimiter {sizes?:number[]}
interface Operator {
  node:{
    attributes:{get(key:string):unknown;isSet(key:string):boolean};
    parent:{childNodes:{getText?():string}[]};
  };
  font:{params:{axis_height:number;rule_thickness:number};getDelimiter(code:number):Delimiter};
  stretch:Delimiter;
  size:number|null;
  getText():string;
  getStretchedVariant(size:number[],exact?:boolean):void;
  getCenterOffset(box?:unknown):number;
}
interface Dimensions {h:number;d:number}
interface Root {
  node:{attributes:{get(key:string):unknown}};
  font:{params:{surd_height:number}};
  base:number;
  childNodes:{getOuterBBox():Dimensions}[];
  surd:Operator;
  surdH:number;
  getStretchedSurd():void;
  getPQ(box:Dimensions):number[];
}
interface Fraction {
  dom:HTMLElement[];
  adaptor:DOMAdaptor<HTMLElement,Text,Document>;
  font:{params:{axis_height:number}};
  childNodes:{getOuterBBox():Dimensions & {rscale:number}}[];
  em(n:number):string;
  getTUV(display:boolean,thickness:number):{T:number;u:number;v:number};
  makeFraction(display:boolean,thickness:number):void;
}
interface SpacingNode {
  kind:string;
  attributes:{get(key:string):unknown};
  parent:SpacingNode;
  childNodes:SpacingNode[];
  coreMO():SpacingNode;
  getText?():string;
  texSpacing():string;
}
interface SpacedNode {
  node:SpacingNode;
  font:{getChar(variant:string,code:number):[number,number,number,{ic?:number}]};
  bbox:{L:number};
  getTeXSpacing(isTop:boolean,hasSpacing:boolean):void;
}
interface LimitBox {w:number;rscale:number}
interface Limits {getDeltaW(boxes:LimitBox[],delta:number[]):number[]}
type Nodes={mo:Operator;msqrt:Root;mroot:Root;mfrac:Fraction;munder:Limits;mover:Limits;munderover:Limits};
type Wrapper<K extends string>=new(...args:never[])=>SpacedNode & (K extends keyof Nodes ? Nodes[K] : unknown);
interface OutputFactory {
  getKinds():string[];
  getNodeClass<K extends string>(kind:K):Wrapper<K>;
  setNodeClass<K extends string>(kind:K,wrapper:Wrapper<K>):void;
}

// AMS expands \idotsint into \int\cdots\int, with any scripts on the last
// integral. Match just that sequence, leaving ordinary ellipses alone.
function dottedIntegral(row:SpacingNode[],i:number):boolean {
  if(row[i]?.getText?.()!=='∫' || row[i+1]?.getText?.()!=='⋯')return false;
  // Semantic enrichment can group the final integral with its integrand.
  // Only inspect the first child so an explicit space stops the match.
  const tail=row[i+2];
  const last=tail?.kind==='mrow'?tail.childNodes[0]:tail;
  return last?.coreMO().getText?.()==='∫';
}

// \idotsint\limits expands to \!\!\mathop{\,\,\int\cdots\int}. The
// leading kerns cancel for the visible integral, but the inner pair also
// counts toward the width used for centering the limits.
const AMS_THIN_KERN=0.167;
function dottedLimits(node:SpacingNode):boolean {
  const body=node.coreMO().childNodes;
  if(body.length!==5 || !dottedIntegral(body,2))return false;
  const row=node.parent.childNodes, i=row.indexOf(node);
  const kern=(n:SpacingNode,w:number)=>n?.kind==='mspace' && n.attributes.get('width')===w+'em';
  return kern(body[0],AMS_THIN_KERN) && kern(body[1],AMS_THIN_KERN) &&
    kern(row[i-1],-AMS_THIN_KERN) && kern(row[i-2],-AMS_THIN_KERN);
}

function dinishThinSpace({node,font,bbox}:SpacedNode):number {
  if(node.attributes.get('scriptlevel'))return bbox.L;
  const row=node.parent.childNodes, i=row.indexOf(node), previous=row[i-1];
  if(!previous)return bbox.L;
  if(dottedIntegral(row,i-1) || dottedIntegral(row,i-2)){
    // Match the stem-to-dot distance to the stem pitch in \iint. The
    // integral's full advance includes the correction for the top hook.
    const variant=node.attributes.get('displaystyle')?'-largeop':'-smallop';
    const advance=(code:number)=>{
      const [,,w,{ic=0}]=font.getChar(variant,code);
      return w+ic;
    };
    const width=advance(0x222B), pitch=advance(0x222C)-width;
    // The outer dots in Noto's \cdots have the bearings of \cdot.
    return pitch-width/2-font.getChar('normal',0x22C5)[2]/2;
  }
  // AMS can insert invisible function application after \limits. Semantic
  // enrichment can instead group the operators before invisible times.
  let operator:SpacingNode|undefined=previous;
  if(/^[\u2061\u2062]$/.test(previous.getText?.()??'')){
    operator=row[i-2];
    if(operator?.kind==='mrow')operator=operator.childNodes.at(-1);
    if(!operator)return bbox.L;
    const body=operator.coreMO().childNodes;
    if(dottedIntegral(body,body.length-3))return 1.5/18;
  }
  return /^[∫∬∭∮∯∰∱∲∳⨌]$/.test(operator.coreMO().getText?.()??'')?1.5/18:bbox.L;
}

const primeMarks=/^[′″‴⁗‵‶‷]+$/;
const primeGroups=new Set(['mrow','inferredMrow','TeXAtom','mstyle','mpadded']);
function onlyPrimes(node:SpacingNode):boolean {
  if(primeGroups.has(node.kind))return !!node.childNodes.length && node.childNodes.every(onlyPrimes);
  return primeMarks.test(node.getText?.()??'');
}

// Only a leading mark in a superscript needs a lower glyph. In x^{y′},
// for example, the prime belongs to the y and stays at its normal height.
function startsSuperscript(node:SpacingNode):boolean {
  while(primeGroups.has(node.parent?.kind)){
    for(const sibling of node.parent.childNodes){
      if(sibling===node)break;
      if(!onlyPrimes(sibling))return false;
    }
    node=node.parent;
  }
  const parent=node.parent;
  return (parent?.kind==='msup' && parent.childNodes[1]===node) ||
    (parent?.kind==='msubsup' && parent.childNodes[2]===node);
}

// An explicit mathvariant (notably \boldsymbol) normally takes precedence
// over the AMS variantForm flag. Keep both dimensions for DINish. Where
// \not appends U+0338 to a relation with a native alternate, use that
// outline in both outputs and leave the source MathML intact.
function installDinishVariants(factory:OutputFactory):void {
  const negated=new Map(Object.entries({'⩽':'⪇','⩾':'⪈','≦':'≰','≧':'≱','⫅':'⊈','⫆':'⊉'}));
  type Token=SpacedNode & {
    node:{getProperty(name:string):unknown;getText():string};
    variant:string;getVariant():void;remapChars(chars:number[]):number[];
  };
  for(const kind of ['mo','mi']){
    const Base=factory.getNodeClass(kind) as new(...args:never[])=>Token;
    factory.setNodeClass(kind,class extends Base {
      override getVariant(){
        super.getVariant();
        const text=this.node.getText();
        // TeX gives both standalone \prime and the apostrophe in f' the
        // variantForm flag. Keep unraised primes in the ordinary font.
        if(primeMarks.test(text)){
          if(!startsSuperscript(this.node)){
            this.variant=this.variant.includes('bold')?'bold':'normal';
            return;
          }
        }else if(!this.node.getProperty('variantForm') && !(text.endsWith('\u0338') && negated.has(text.slice(0,-1)))){
          return;
        }
        this.variant=this.variant.includes('bold')?'-dinish-bold-variant':'-tex-variant';
      }
      override getTeXSpacing(isTop:boolean,hasSpacing:boolean){
        super.getTeXSpacing(isTop,hasSpacing);
        // The editor keeps separate caret targets for \prime\prime. Match
        // the pitch of the single double/triple/quadruple glyph used by TeX.
        if(hasSpacing || this.node.getText()!=='′' || !this.variant.endsWith('-variant'))return;
        const row=this.node.parent.childNodes;
        if(row.length<2 || row.length>4 || row[0]===this.node || !row.every(n=>n.getText?.()==='′'))return;
        const compound='′″‴⁗'.charCodeAt(row.length-1);
        const width=(code:number)=>this.font.getChar(this.variant,code)[2];
        this.bbox.L=(width(compound)-row.length*width(0x2032))/(row.length-1);
      }
      override remapChars(chars:number[]){
        // The TeX parser creates two text children. Semantic enrichment
        // can coalesce them into one before wrapping the token.
        const text=this.node.getText();
        if(text.endsWith('\u0338')){
          const glyph=negated.get(text.slice(0,-1));
          if(glyph)return chars[0]===0x338?[]:[glyph.codePointAt(0)!];
        }
        return super.remapChars(chars);
      }
    });
  }
  // Noto's combining slash is a spacing outline. In a negated token,
  // center it over the preceding glyph and consume no additional advance.
  type Glyph=ReturnType<SpacedNode['font']['getChar']>;
  type Text=SpacedNode & {
    node:{getText():string};parent:{variant:string;node:{getText():string}};
    getVariantChar(variant:string,code:number):Glyph;
    placeChar(n:number,x:number,y:number,parent:unknown,variant:string,buffer:boolean):number;
    toCHTML(parents:unknown[]):void;
    adaptor:{childNodes(node:unknown):unknown[];getAttribute(node:unknown,key:string):string;
      setStyle(node:unknown,key:string,value:string):void};
  };
  const TextBase=factory.getNodeClass('text') as new(...args:never[])=>Text;
  factory.setNodeClass('text',class extends TextBase {
    override getVariantChar(variant:string,code:number):Glyph {
      const glyph=super.getVariantChar(variant,code);
      if(code!==0x338 || this.parent.node.getText().length<2)return glyph;
      return [glyph[0],glyph[1],0,glyph[3]];
    }
    override placeChar(n:number,x:number,y:number,parent:unknown,variant:string,buffer:boolean){
      if(n===0x338){
        const text=this.parent.node.getText();
        if(text.length>1){
          const width=(code:number)=>this.font.getChar(variant,code)[2];
          x-=(width(text.codePointAt(0)!)+width(n))/2;
        }
      }
      return super.placeChar(n,x,y,parent,variant,buffer);
    }
    override toCHTML(parents:unknown[]){
      super.toCHTML(parents);
      const text=this.parent.node.getText();
      if(text.length<2 || !this.node.getText().endsWith('\u0338'))return;
      const mark=this.adaptor.childNodes(parents[0]).at(-1);
      if(!mark || !this.adaptor.getAttribute(mark,'class')?.includes('mjx-c338'))return;
      const width=(code:number)=>this.font.getChar(this.parent.variant,code)[2];
      const base=width(text.codePointAt(0)!),slash=width(0x338);
      this.adaptor.setStyle(mark,'margin-left',-(base+slash)/2+'em');
      this.adaptor.setStyle(mark,'margin-right',(base-slash)/2+'em');
    }
  });
}

function installDinishSpacing(factory:OutputFactory):void {
  installDinishVariants(factory);
  installDinishCalligraphicLayout(factory);
  // In radicals and denominators, ordinary exponents sit lower. A prime
  // alone still needs to line up with the top of the letter it modifies.
  type Sup=SpacedNode & {getU():number;scriptChild:SpacedNode;font:{params:{sup2:number}}};
  for(const kind of ['msup','msubsup']){
    const Base=factory.getNodeClass(kind) as new(...args:never[])=>Sup;
    factory.setNodeClass(kind,class extends Base {
      override getU(){
        const shift=super.getU(),min=this.font.params.sup2;
        return shift<min && onlyPrimes(this.scriptChild.node)?min:shift;
      }
    });
  }
  for(const kind of ['munder','mover','munderover'] as const){
    const Base=factory.getNodeClass(kind);
    factory.setNodeClass(kind,class extends Base {
      override getDeltaW(boxes:LimitBox[],delta:number[]){
        if(!dottedLimits(this.node))return super.getDeltaW(boxes,delta);
        // Align against the visible operator, then undo the outer negative
        // kern for both limits. This also protects wide limits from clipping.
        const [base,...limits]=boxes, kern=2*AMS_THIN_KERN;
        const offsets=super.getDeltaW([{...base,w:base.w-kern},...limits],delta);
        return offsets.map((x,i)=>i?x+kern*base.rscale:x);
      }
    });
  }
  // MathJax stores each automatic gap on the node to its right. That can
  // be a letter, fraction or entire group as well as the operator itself.
  for(const kind of factory.getKinds()){
    const Base=factory.getNodeClass(kind);
    factory.setNodeClass(kind,class extends Base {
      override getTeXSpacing(isTop:boolean,hasSpacing:boolean){
        super.getTeXSpacing(isTop,hasSpacing);
        if(hasSpacing || !this.bbox.L)return;
        // Preserve TeX's classification of unary signs and script levels.
        // 18 mu = 1 em. Set the layout box before line breaking or painting.
        const space=this.node.texSpacing();
        if(space==='thinmathspace')this.bbox.L=dinishThinSpace(this);
        if(space==='mediummathspace'){
          // MathJax classifies the two-codepoint spellings of these
          // relations as binary. Match the single-token AMS equivalents.
          const row=this.node.parent.childNodes;
          const setRelation=(n:SpacingNode)=>/^[⫅⫆]\u0338$/.test(n?.coreMO().getText?.()??'');
          this.bbox.L=(setRelation(this.node) || setRelation(row[row.indexOf(this.node)-1])?2.5:1.5)/18;
        }
        if(space==='thickmathspace')this.bbox.L=2.5/18;
      }
    });
  }
}

// MathJax 4.1's SVG mo wrapper sets the script scale, then replaces it
// with a translation when centering the operator. Restore the scale on
// the group before its parent positions it. Both the glyph and its local
// center offset are in the smaller coordinate system.
function installDinishSvgOperatorScale(factory:OutputFactory):void {
  type SvgOperator=SpacedNode & Operator & {
    dom:unknown[];
    bbox:{rscale:number};
    adaptor:{
      getAttribute(el:unknown,name:string):string|null;
      setAttribute(el:unknown,name:string,value:string):void;
    };
    fixed(value:number,precision:number):string;
    toSVG(parents:unknown[]):void;
  };
  const Base=factory.getNodeClass('mo') as new(...args:never[])=>SvgOperator;
  factory.setNodeClass('mo',class extends Base {
    override toSVG(parents:unknown[]){
      super.toSVG(parents);
      const {rscale}=this.bbox;
      if(rscale===1)return;
      for(const el of this.dom){
        if(!el)continue;
        const transform=this.adaptor.getAttribute(el,'transform');
        if(transform && /^translate\([^)]+\)$/.test(transform)){
          const scale=this.fixed(rscale/1000,3);
          this.adaptor.setAttribute(el,'transform',`scale(${scale}) ${transform}`);
        }
      }
    }
  });
}

export function installLeteLayout(output:unknown):void {
  installMathFontLayout(output,'mathjax-lete');
}

/** Compatibility with the font-source tests that compare two upstream
 * output jaxes. The SDK imports only installSvgFontLayout. */
export function installMathFontLayout(output:unknown,font:MathFont):void {
  if(!output)return;
  const {factory,name}=output as {factory:OutputFactory;name:string};
  if(name==='SVG')return installSvgFontLayout(output,font);
  installScriptLayout(factory);
  installUnderLayout(factory);
  if(font==='mathjax-noto')installNotoFractions(factory);
  if(font==='mathjax-lete'||font==='mathjax-dinish'){
    const ruleProperty=font==='mathjax-lete'?'--lete-rule':'--dinish-rule';
    const FractionBase=factory.getNodeClass('mfrac');
    factory.setNodeClass('mfrac',class extends FractionBase {
      override makeFraction(display:boolean,thickness:number){
        super.makeFraction(display,thickness);
        this.dom[0].style?.setProperty(ruleProperty,thickness+'em');
      }
    });
  }
  installFontMetrics(factory,font);
}

export function installSvgFontLayout(output:unknown,font:MathFont):void {
  const {factory}=output as {factory:OutputFactory};
  installFontMetrics(factory,font);
  if(font==='mathjax-dinish')installDinishSvgOperatorScale(factory);
}

function installFontMetrics(factory:OutputFactory,font:MathFont){
  const isLeteOrDinish=font==='mathjax-lete' || font==='mathjax-dinish';
  installBracketSizing(factory,isLeteOrDinish);
  if(!isLeteOrDinish)return;
  // RadicalVerticalGap and RadicalDisplayStyleVerticalGap from the MATH
  // table of the font supplying the radicals. DINish uses Noto Sans Math.
  const {inlineGap,displayGap}=font==='mathjax-lete'
    ? {inlineGap:0.096,displayGap:0.142}
    : {inlineGap:0.089,displayGap:0.190};
  if(font==='mathjax-dinish')installDinishSpacing(factory);
  for(const kind of ['msqrt','mroot'] as const){
    const RootBase=factory.getNodeClass(kind);
    factory.setNodeClass(kind,class extends RootBase {
      private get clearance(){return this.node.attributes.get('displaystyle')?displayGap:inlineGap;}

      override getStretchedSurd(){
        const {h,d}=this.childNodes[this.base].getOuterBBox();
        this.surdH=h+d+this.font.params.surd_height+this.clearance;
        this.surd.getStretchedVariant([this.surdH-d,d],true);
      }

      override getPQ(box:Dimensions){
        // Split surplus height only when the foot would extend farther
        // below the contents than the clearance above them.
        const extra=box.h+box.d-this.surdH;
        const gap=Math.max(this.clearance,(this.clearance+extra)/2);
        return [super.getPQ(box)[0],gap];
      }
    });
  }
}

// Keep MathJax's fraction box and the font's native offsets. A CSS border
// can increase the height of the rule and round its edges independently
// of the text. Paint it in the denominator baseline's coordinate system.
function installNotoFractions(factory:OutputFactory){
  const Base=factory.getNodeClass('mfrac') as Wrapper<'mfrac'> & {styles:StyleJson};
  const svg='mjx-math.NOTO-N mjx-dstrut > svg';
  const svgNS='http://www.w3.org/2000/svg';
  factory.setNodeClass('mfrac',class extends Base {
    static override styles:StyleJson={
      ...Base.styles,
      'mjx-math.NOTO-N mjx-line':{'border-top-width':'0!important','min-height':0},
      [svg]:{'container-type':'size'},
      // Hint horizontal edges only on screen, and only if the line is at
      // least one device pixel thick. Snapping thinner strokes can erase them.
      ...Object.fromEntries([1,1.25,1.5,2].map(scale=>[
        `@media screen and (min-resolution: ${scale}dppx)`,{
          [`@container (min-height: ${1/scale}px)`]:{[svg+' > rect']:{'shape-rendering':'crispEdges'}},
        },
      ])),
    };
    override makeFraction(display:boolean,t:number){
      super.makeFraction(display,t);
      const {T,u,v}=this.getTUV(display,t);
      const d=this.childNodes[1].getOuterBBox();
      const offset=this.em(T+t/2+Math.max(v,d.h*d.rscale));
      const a=this.adaptor;
      const [frac]=a.tags(this.dom[0],'mjx-frac');
      const box=a.lastChild(frac) as HTMLElement;
      const [strut]=a.tags(box,'mjx-dstrut');
      // Use the bottom of the existing strut as the SVG's origin. Padding
      // preserves its size and puts the empty content box on the baseline.
      // Recomputing that position from the line can be off by a layout unit.
      a.setStyle(a.parent(strut),'position','relative');
      a.setStyle(strut,'height','0');
      a.setStyle(strut,'paddingTop',this.em(Math.max(0,v)));
      const thickness=this.em(t);
      const rect=a.node('rect',{width:'100%',y:'-'+offset,height:thickness,fill:'currentColor'},[],svgNS);
      a.append(strut,a.node('svg',{'aria-hidden':'true',focusable:'false',style:{
        // Match mjx-line's negative horizontal margins.
        position:'absolute',left:'-.1em',width:'calc(100% + .2em)','max-width':'none',
        // Container queries use unzoomed CSS pixels. Only the viewport
        // reflects zooming out, leaving the ink and layout in font units.
        height:`calc(${thickness} * min(1, var(--editor-scale, 1)))`,
        display:'block',overflow:'visible','pointer-events':'none',
      }},[rect],svgNS));
      // At exactly 0.06em MathJax uses its default TeX stylesheet instead
      // of getTUV(). A custom \genfrac rule can hit that fast path in Noto.
      if(t!==0.06)return;
      const [num]=a.tags(frac,'mjx-nstrut');
      a.setStyle(frac,'verticalAlign',this.em(this.font.params.axis_height-T));
      a.setStyle(num,'height',this.em(Math.max(0,u)));
      a.setStyle(num,'verticalAlign',this.em(-Math.max(0,u)));
    }
  });
}

// Look through transparent groups added by TeX or the editor.
function unwrapOperand(node:SpacingNode){
  while(['mrow','inferredMrow','TeXAtom','mstyle'].includes(node.kind)&&node.childNodes.length===1){
    node=node.childNodes[0];
  }
  return node;
}

function installBracketSizing(factory:OutputFactory,centerNested:boolean){
  const Base=factory.getNodeClass('mo');
  factory.setNodeClass('mo',class extends Base {
    private centerShift=0;

    override getStretchedVariant(size:number[],exact=false){
      this.centerShift=0;
      const {attributes}=this.node;
      const [h,d]=size;
      if(size.length!==2 || exact || !this.stretch.sizes || !attributes.get('symmetric') ||
        attributes.isSet('minsize') || attributes.isSet('maxsize')){
        return super.getStretchedVariant(size,exact);
      }
      const char=this.getText();
      if(!/^[\[\]⌊⌋⌈⌉]$/.test(char))return super.getStretchedVariant(size,exact);
      const row=this.node.parent.childNodes;
      const open=row[0]?.getText?.(),close=row.at(-1)?.getText?.();
      if(char!==open && char!==close)return super.getStretchedVariant(size,exact);
      const rounding=(open==='⌊' && close==='⌋') || (open==='⌈' && close==='⌉');
      if(!rounding && !(open==='[' && close===']'))return super.getStretchedVariant(size,exact);
      if(rounding){
        // In several fonts the missing foot changes the measured height by
        // just enough to select a larger variant. Share the size thresholds
        // of [] while retaining the actual glyphs and assembly of each sign.
        const sizes=this.font.getDelimiter(open===char?0x5B:0x5D).sizes;
        const delimiter=this.font.getDelimiter(char.codePointAt(0)!);
        const native=delimiter.sizes;
        if(sizes && sizes.length===native?.length && sizes.some((s,i)=>s!==native[i])){
          this.stretch={...delimiter,sizes};
          this.size=null; // The fresh delimiter has no previous size to undo.
        }
      }
      const body=centerNested && row.length===3?unwrapOperand(row[1]):null;
      if(body?.kind!=='mfrac' || !body.childNodes.some(part=>unwrapOperand(part).kind==='mfrac') ||
          h+d<=(this.stretch.sizes?.[0]??0))return super.getStretchedVariant(size,exact);
      // A nested fraction can extend much farther on one side of the
      // fraction bar. Size to its full height, then center on its box.
      // Allow for the horizontal foot using this font's rule thickness.
      const {axis_height:axis,rule_thickness:rule}=this.font.params;
      const shift=(h-d)/2-axis;
      // Assembled signs have no getCenterOffset step. Do not shorten a
      // delimiter that cannot subsequently be moved to the content center.
      if(Math.abs(shift)<=rule || h+d+3*rule>(this.stretch.sizes?.at(-1)??0))
        return super.getStretchedVariant(size,exact);
      this.centerShift=shift;
      const half=(h+d+3*rule)/2;
      super.getStretchedVariant([half+axis,half-axis],true);
    }

    override getCenterOffset(box?:unknown){
      return super.getCenterOffset(box)+this.centerShift;
    }
  });
}

// The editor wraps each letter separately. A multi-letter TeX identifier
// shares one text node, where MathJax normally keeps only the last italic
// correction. Match the editor and CHTML's per-letter padding when measuring
// the group and placing SVG paths. Leave single-letter accent anchors intact.
function installDinishCalligraphicLayout(factory:OutputFactory):void {
  type Glyph=ReturnType<SpacedNode['font']['getChar']>;
  type Text=SpacedNode & {node:{getText():string};getVariantChar(variant:string,code:number):Glyph};
  const Base=factory.getNodeClass('text') as new(...args:never[])=>Text;
  factory.setNodeClass('text',class extends Base {
    override getVariantChar(variant:string,code:number):Glyph {
      const glyph=super.getVariantChar(variant,code);
      if(variant!=='-tex-calligraphic' && variant!=='-tex-bold-calligraphic')return glyph;
      const [h,d,w,options]=glyph;
      if(!options.ic || /^.$/u.test(this.node.getText()))return glyph;
      return [h,d,w+options.ic,{...options,ic:0}];
    }
  });
}

// A prime above a subscript has negative depth. CSS clamps its padding
// to zero, so the script stack would count the same gap twice. Adjust
// only the CHTML spacer, preserving MathJax's cached baseline shifts.
function installScriptLayout(factory:OutputFactory):void {
  type Box=Dimensions & {rscale:number};
  type Scripts=SpacedNode & {
    subChild:{getOuterBBox():Box};
    supChild:{getOuterBBox():Box};
    getUVQ(sub?:Box,sup?:Box):number[];
  };
  const Base=factory.getNodeClass('msubsup') as new(...args:never[])=>Scripts;
  factory.setNodeClass('msubsup',class extends Base {
    override getUVQ(sub=this.subChild.getOuterBBox(),sup=this.supChild.getOuterBBox()){
      const [u,v,gap]=super.getUVQ(sub,sup);
      return [u,v,gap+Math.min(0,sup.d)*sup.rscale+Math.min(0,sub.h)*sub.rscale];
    }
  });
}

// CHTML clamps negative glyph padding to zero. A brace or arc below
// the baseline loses its negative height that way, and an operator above
// the baseline can also lose its negative depth. Restore both in the
// space between the rows. A block margin also works for nested accents
// where MathJax has already reduced the inter-row padding to zero.
function installUnderLayout(factory:OutputFactory):void {
  type Box=Dimensions & {rscale:number};
  type Under=SpacedNode & Limits & {
    baseChild:{getOuterBBox():Box};
    adjustUnderDepth(under:unknown,box:Box):void;
    em(value:number):string;
    html(tag:string,attrs:{style:Record<string,string>},children:unknown[]):unknown;
    adaptor:{childNodes(parent:unknown):unknown[];append(parent:unknown,child:unknown):void};
  };
  for(const kind of ['munder','munderover'] as const){
    const Base=factory.getNodeClass(kind) as new(...args:never[])=>Under;
    factory.setNodeClass(kind,class extends Base {
      override adjustUnderDepth(under:unknown,box:Box){
        super.adjustUnderDepth(under,box);
        if(box.h>=0 || !this.node.attributes.get('accentunder'))return;
        const base=this.baseChild.getOuterBBox();
        const gap=box.h*box.rscale+Math.min(0,base.d*base.rscale);
        const block=this.html('mjx-block',{style:{'margin-top':this.em(gap)}},this.adaptor.childNodes(under));
        this.adaptor.append(under,block);
      }
    });
  }
}
