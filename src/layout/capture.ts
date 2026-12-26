// SPDX-License-Identifier: GPL-3.0-or-later
import type {HtmlExportOptions} from '../html-export';
import {exportAssets,staticLink} from '../html-export';
import {paperUnit} from '../paper-scale';
import {paperViewScale} from '../block/block-geometry';
import {currentFormula} from './math-result';
import {checkColumnWidth} from './pages';
import {captureFormula} from './formulas';
import {layoutOfficeLists} from '../block/list-layout';

/** Coordinates are in points relative to the unpadded content area. */
export interface BlockVectorBox {x:number;y:number;width:number;height:number}
export interface BlockVectorSvg extends BlockVectorBox {kind:'svg';svg:string}
export interface BlockVectorRect extends BlockVectorBox {kind:'rect';color:string}
/** For text y is the alphabetic baseline. For rectangles and formulas it is the top edge.
 * Position each item at its own x. Justified spacing can be a gap between items. */
export interface BlockVectorText extends BlockVectorBox {
  kind:'text';text:string;color:string;fontFamily:string;fontSize:number;
  fontWeight:number;fontStyle:string;direction:'ltr'|'rtl';
}
export type BlockVectorItem=BlockVectorRect|BlockVectorText|BlockVectorSvg;
export interface BlockVectorScene {widthPt:number;heightPt:number;items:BlockVectorItem[]}

interface ImageItem extends BlockVectorBox {kind:'image';src:string;alt:string}
interface TextRule {line:string;color:string;size:number;thickness:number;offset:number}
export type PaperItem=(BlockVectorItem|ImageItem)&{
  top?:number;href?:string;source?:string;firstNumber?:number;display?:boolean;
  role?:string;frame?:BlockVectorBox;typeSize?:number;label?:string;
  rules?:TextRule[];
};
export interface Band {top:number;bottom:number}
export interface PaperGroup extends BlockVectorBox {
  start:number;end:number;children:PaperGroup[];
  role:'paragraph'|'table'|'row'|'cell'|'columnheader'|'heading'|'list'|'listitem'|'link'|'literal';
  href?:string;className?:string;
}
export interface PaperLayout {
  widthPt:number;heightPt:number;items:PaperItem[];
  groups:PaperGroup[];
  keep:Band[];headers:(Band&{end:number})[];
  anchors:{x:number;y:number;id:string;label?:string}[];
  title:string;lang:string;
}
/** Cached top-level blocks hold text and drawings in column coordinates.
 * Group indices are relative to the block, before the background layer. */
export type BlockCache=WeakMap<HTMLElement,{
  box:BlockVectorBox;items:PaperItem[];backgrounds:BlockVectorRect[];keep:Band[];
  firstFormula:number;nextFormula:number;group:PaperGroup;headers:PaperLayout['headers'];bottom:number;
}>;
export interface CaptureSettings {
  widthPt?:number;heightPt?:number;
  office?:boolean;
  content?:HtmlExportOptions;
  blocks?:BlockCache;
  /** A mounted editor resolves images only when writing a portable file. */
  deferImages?:boolean;
  /** Resolve image URLs before returning a portable snapshot. */
  embed?:(url:string)=>Promise<string>;
}

const point=72/96;
const editingUi=[
  'script','style','template','link','meta','.document-metadata-marker','.metadata-entry-controls',
  '.metadata-entry-group-label','.tex-label-marker','.slate-gutterLeft','.slate-blockToolbarWrapper',
  '.slate-dropLine','.slate-selection-area','[data-slot="block-selection"]','[role="toolbar"]',
  '[data-slate-spacer]','[data-slate-placeholder]','[data-empty-text="true"]','[data-slate-zero-width]',
  '[data-resizing]','[class~="group/resize"]','.math-caret','.document-zoom-controls',
  '.document-zoom-dock','[data-editor-ui]','[data-formatting-marks]',
  'td[contenteditable="false"]:not([data-slate-node])',
].join(',');

const paintedRect=(rect:DOMRect)=>rect.width>0&&rect.height>0;
const px=(value:string)=>parseFloat(value)||0;
const horizontalSpace=/[\t\n\f\r ]/;
const blank=/^[\t\n\f\r \u00a0\u00ad\u200b]*$/u;
const ideographic=/[\p{Ideographic}\p{scx=Hira}\p{scx=Kana}\uFF01-\uFF60]/u;
const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});

// The Office drawing API has no text-decoration property. It also needs
// a continuous rule across the separate words of a justified fragment.
function ruleRects(rect:BlockVectorBox,y:number,rules:TextRule[]){
  const result:BlockVectorRect[]=[];
  for(const {line,color,size,thickness:height,offset} of rules){
    const add=(top:number)=>result.push({kind:'rect',x:rect.x,y:top,width:rect.width,height,color});
    if(line.includes('underline'))add(y+offset);
    if(line.includes('line-through'))add(y-size*.3);
    if(line.includes('overline'))add(rect.y);
  }
  return result;
}

function counterText(type:string,n:number):string {
  if(type==='decimal'||type==='decimal-leading-zero'){
    const number=String(Math.abs(n));
    return (n<0?'-':'')+(type==='decimal-leading-zero'?number.padStart(2,'0'):number);
  }
  if(type==='lower-alpha'||type==='upper-alpha'||type==='lower-latin'||type==='upper-latin'){
    if(n<=0)return String(n);
    let alpha='';
    for(let number=n;number>0;number=Math.floor((number-1)/26))
      alpha=String.fromCharCode(97+(number-1)%26)+alpha;
    return type.startsWith('upper')?alpha.toUpperCase():alpha;
  }
  if(type==='lower-roman'||type==='upper-roman'){
    if(n<=0||n>3999)return String(n);
    let roman='';
    for(const [number,letter] of [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],
      [50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']] as const){
      roman+=letter.repeat(Math.floor(n/number));n%=number;
    }
    return type.startsWith('upper')?roman:roman.toLowerCase();
  }
  throw Error('Unsupported counter style for vector export: '+type);
}

function listNumber(item:HTMLElement):number {
  const list=item.parentElement;
  const items=list?Array.from(list.children).filter((child):child is HTMLLIElement=>child.localName==='li'):[];
  const ordered=list?.localName==='ol'?list as HTMLOListElement:undefined;
  const reversed=ordered?.reversed;
  let number=ordered?.hasAttribute('start')?ordered.start:reversed?items.length:1;
  for(const child of items){
    if(child.hasAttribute('value'))number=child.value;
    if(child===item)return number;
    number+=reversed?-1:1;
  }
  return number;
}

/** Capture the browser's existing line breaks and inline positions in logical points. */
export async function capturePaper(source:HTMLElement,settings:CaptureSettings={}):Promise<PaperLayout>{
  const doc=source.ownerDocument,view=doc.defaultView!;
  const editor=source.matches('[data-slate-editor]')?source:source.querySelector<HTMLElement>('[data-slate-editor]')??source;
  if(!editor.isConnected)throw Error('Layout requires a mounted document.');
  await doc.fonts.ready;
  if(editor.querySelector('mjx-container .math-invalid-source,[data-mml-node="merror"]'))
    throw Error('Correct invalid formulas before exporting the document.');
  const markerWidths=settings.office?layoutOfficeLists(editor):new Map<HTMLElement,number>();
  const style=view.getComputedStyle(editor),zoom=paperViewScale(editor);
  const frame=editor.getBoundingClientRect();
  const left=px(style.paddingLeft)+px(style.borderLeftWidth),top=px(style.paddingTop)+px(style.borderTopWidth);
  const origin={x:frame.left+(left-editor.scrollLeft)*zoom,y:frame.top+(top-editor.scrollTop)*zoom};
  const widthPt=settings.widthPt??(frame.width/zoom-left-px(style.paddingRight)-px(style.borderRightWidth))*point;
  if(!(widthPt>0&&widthPt<=14400))throw Error('Invalid content width.');
  const scale=point/zoom;
  const content=settings.content??{},base=doc.baseURI;
  const links=new Map(content.links?.map(item=>[item.element,item.href]));
  const targets=new Map(content.targets?.map(item=>[item.element,item.id]));
  const formulas=new Map(content.formulas?.map(item=>[item.element,item]));
  const keep:Band[]=[],headers:PaperLayout['headers']=[],anchors:PaperLayout['anchors']=[];
  const groups:PaperGroup[]=[];
  const resources:Promise<void>[]=[];
  let bottom=0;
  const embed=settings.embed??exportAssets(base,content).embed;
  // Rectangles are reported as viewport floats. Round back to the layout
  // engine's 1/64 CSS px grid, never to screen pixels.
  const logical=(n:number)=>Math.round(n*scale/point*64)/64*point;
  const box=(rect:BlockVectorBox):BlockVectorBox=>({
    x:logical(rect.x-origin.x),y:logical(rect.y-origin.y),width:logical(rect.width),height:logical(rect.height),
  });
  const backgrounds:BlockVectorRect[]=[];
  const items:PaperItem[]=[];
  let formulaIndex=0;
  const range=doc.createRange();
  const canvas=doc.createElement('canvas');canvas.width=canvas.height=1;
  const context=canvas.getContext('2d',{willReadFrequently:true});
  if(!context)throw Error('Block layout requires a 2D canvas context.');
  const paintContext=context;
  const colors=new Map<string,string>();
  function color(css:string){
    let hex=colors.get(css);
    if(hex!==undefined)return hex;
    paintContext.clearRect(0,0,1,1);paintContext.fillStyle=css;paintContext.fillRect(0,0,1,1);
    const [r,g,b,a]=paintContext.getImageData(0,0,1,1).data;
    hex=a===0?'':'#'+(a===255?[r,g,b]:[r,g,b,a]).map(value=>value.toString(16).padStart(2,'0')).join('');
    colors.set(css,hex);return hex;
  }
  function rectangle(rect:BlockVectorBox,fill:string,layer=items){
    if(fill&&rect.width>0&&rect.height>0)layer.push({kind:'rect',...rect,color:fill,...(layer===items?{role:'decoration'}:{})});
  }

  // Browsers expose a Range's font box, without its baseline. Measure that
  // offset in the same engine for each face and size with an inline baseline marker.
  const probe=doc.createElement('div'),baselineMark=doc.createElement('span'),sample=doc.createTextNode('Hg');
  probe.style.cssText='position:fixed;left:-20000px;top:0;visibility:hidden;pointer-events:none;white-space:nowrap';
  baselineMark.style.cssText='display:inline-block;width:0;height:0;vertical-align:baseline';
  const unit=paperUnit(doc);
  probe.style.zoom=String(unit);
  probe.append(sample,baselineMark);
  const baselines=new Map<string,number>();
  function baseline(style:CSSStyleDeclaration){
    const {fontFamily,fontWeight,fontStyle,fontSize}=style;
    const key=JSON.stringify([fontFamily,fontWeight,fontStyle,fontSize]);
    let offset=baselines.get(key);
    if(offset===undefined){
      Object.assign(probe.style,{fontFamily,fontWeight,fontStyle,fontSize});
      if(!probe.isConnected)doc.body.append(probe);
      range.selectNodeContents(sample);
      offset=Math.round((baselineMark.getBoundingClientRect().top-range.getBoundingClientRect().top)*64/unit)/64*point;
      baselines.set(key,offset);
    }
    return offset;
  }
  function textItem(text:string,rect:BlockVectorBox,style:CSSStyleDeclaration,y:number){
    const fill=color(style.color);
    if(fill)items.push({kind:'text',...rect,top:rect.y,y,text,color:fill,fontFamily:style.fontFamily,
      fontSize:Math.round(px(style.fontSize)*point*10000)/10000,fontWeight:px(style.fontWeight)||400,fontStyle:style.fontStyle,
      direction:style.direction==='rtl'?'rtl':'ltr'});
  }
  function marker(item:HTMLElement,style:CSSStyleDeclaration){
    if(style.listStyleType==='none')return;
    if(style.listStyleImage!=='none'||style.listStylePosition!=='outside')
      throw Error('Vector export requires outside list markers without images.');
    const bullet:Record<string,string>={disc:'•',circle:'◦',square:'▪'};
    const markerStyle=view.getComputedStyle(item,'::marker');
    if(markerStyle.content!=='normal')throw Error('Vector export does not support custom list markers.');
    const bulletGlyph=bullet[style.listStyleType];
    const glyph=bulletGlyph??counterText(style.listStyleType,listNumber(item))+'.';
    const rect=box(item.getBoundingClientRect());
    const {fontFamily,fontStyle,fontWeight,fontSize}=markerStyle;
    paintContext.font=`${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;
    const metrics=paintContext.measureText(glyph);
    const width=metrics.width*point;
    const fontHeight=(metrics.fontBoundingBoxAscent+metrics.fontBoundingBoxDescent)*point;
    const lineHeight=(px(style.lineHeight)||px(fontSize)*1.2)*point;
    const measured=markerWidths.get(item);
    const gap=bulletGlyph&&measured!==undefined?Math.max(0,measured*point-width):paintContext.measureText(' ').width*point;
    const rtl=style.direction==='rtl';
    const x=rtl?rect.x+rect.width+gap:rect.x-width-gap;
    const y=rect.y+(lineHeight-fontHeight)/2+baseline(markerStyle);
    textItem(glyph,{x,y:y-baseline(markerStyle),width,height:fontHeight},markerStyle,y);
  }

  function elementPaint(element:HTMLElement,style:CSSStyleDeclaration){
    const background=color(style.backgroundColor);
    const cell=element.matches('td,th');
    // Most Slate spans have no paint of their own. Avoid asking the
    // browser for a second set of line fragments for each such wrapper.
    if(!background&&!cell&&style.borderWidth==='0px')return;
    const rects=Array.from(element.getClientRects()).filter(paintedRect);
    if(!rects.length)return;
    // Plate paints each edge on a cell-sized pseudo-element so that
    // toggling an edge leaves the table measure unchanged. Capture only
    // those borders, never the selection overlay on the same pseudo-element.
    const borders=cell?[style,view.getComputedStyle(element,'::before')]:[style];
    for(const domRect of rects){
      const rect=box(domRect);
      rectangle(rect,background,backgrounds);
      for(const border of borders)for(const side of ['top','right','bottom','left']){
        const thickness=px(border.getPropertyValue(`border-${side}-width`))*point;
        if(!thickness||border.getPropertyValue(`border-${side}-style`)!=='solid')continue;
        const fill=color(border.getPropertyValue(`border-${side}-color`));
        const {x,y,width,height}=rect;
        if(side==='top'||side==='bottom')rectangle({x,y:side==='top'?y:y+height-thickness,width,height:thickness},fill,backgrounds);
        else rectangle({x:side==='left'?x:x+width-thickness,y,width:thickness,height},fill,backgrounds);
      }
    }
  }

  function textPaint(node:Text,style:CSSStyleDeclaration,decorations:readonly CSSStyleDeclaration[]){
    const data=node.data;
    if(blank.test(data)||style.visibility!=='visible')return;
    function rects(start:number,end:number){
      range.setStart(node,start);range.setEnd(node,end);
      return Array.from(range.getClientRects()).filter(paintedRect);
    }
    function singleRun(rects:DOMRect[]){
      if(rects.length<2)return true;
      // A logical text node may paint on both sides of a differently styled
      // neighbor in bidi text. Its union would stretch across that neighbor.
      const top=rects[0].top;
      if(rects.some(rect=>Math.abs(rect.top-top)*scale>=0.45))return false;
      const visual=[...rects].sort((a,b)=>a.left-b.left);
      let right=visual[0].right;
      for(const rect of visual){
        if((rect.left-right)*scale>=0.45)return false;
        right=Math.max(right,rect.right);
      }
      return true;
    }
    const preserve=/^(pre|pre-wrap|break-spaces)$/.test(style.whiteSpace)||style.whiteSpaceCollapse==='preserve';
    const breaks=preserve?/[\t\n\r]+/g:style.whiteSpace==='pre-line'?/[\n\r]+/g:/$/g;
    const justified=style.textAlign==='justify'||style.textAlignLast==='justify';
    const partVisible=(start:number,end:number)=>rects(start,end).length>0;
    function visibleText(start:number,end:number){
      // A normal HTML text node may contain spaces suppressed by layout next
      // to a styled span or at the edge of a wrapped line.
      if(!preserve){
        while(start<end&&horizontalSpace.test(data[start])&&!partVisible(start,start+1))start++;
        while(end>start&&horizontalSpace.test(data[end-1])&&!partVisible(end-1,end))end--;
      }
      let text=data.slice(start,end);
      if(!preserve)text=text.replace(/[\t\n\f\r ]+/g,' ');
      if(text.includes('\u00ad')){
        const lineBreak=end<data.length&&data[end-1]==='\u00ad'&&partVisible(end-1,end);
        text=text.replaceAll('\u00ad','')+(lineBreak?'‐':'');
      }
      if(style.textTransform==='uppercase')text=text.toLocaleUpperCase();
      else if(style.textTransform==='lowercase')text=text.toLocaleLowerCase();
      return text;
    }
    function bounds(parts:DOMRect[]){
      let {left,right,top,bottom}=parts[0];
      for(const rect of parts){
        left=Math.min(left,rect.left);right=Math.max(right,rect.right);
        top=Math.min(top,rect.top);bottom=Math.max(bottom,rect.bottom);
      }
      return box({x:left,y:top,width:right-left,height:bottom-top});
    }
    function justifiedText(run:string,start:number,y:number){
      // Outliners fit each item to its width. Leave expanded spaces between
      // items, keeping shaping and ligatures within each word intact.
      function paint(from:number,to:number,afterWord=false){
        if(from===to||blank.test(run.slice(from,to)))return;
        const parts=rects(start+from,start+to);
        if(!parts.length)return;
        const rect=bounds(parts);
        const text=visibleText(start+from,start+to);
        if(ideographic.test(text)){
          // Chromium includes inter-character justification in an ideograph's
          // range. Use its natural advance, even for a single full-width mark.
          const width=paintContext.measureText(text).width*point;
          if(width>0&&width<rect.width){
            // After a Latin word the gap before the glyph is in this range
            // too. At line end that's the only gap, otherwise there are two.
            if(afterWord)rect.x+=(rect.width-width)/(to===run.length?1:2);
            rect.width=width;
          }
        }
        textItem(text,rect,style,y);
      }
      if(ideographic.test(run))
        paintContext.font=`${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      let first=0;
      for(const {segment,index} of graphemes.segment(run)){
        const space=/^\s/u.test(segment);
        if(!space&&!ideographic.test(segment))continue;
        paint(first,index);
        const end=index+segment.length;
        if(!space)paint(index,end,first<index);
        first=end;
      }
      paint(first,run.length);
    }
    function emit(start:number,end:number,parts:DOMRect[]){
      const run=data.slice(start,end);
      if(!parts.length||blank.test(run))return;
      const rect=bounds(parts);
      const y=rect.y+baseline(style);
      const split=justified&&(/\s/u.test(run)||ideographic.test(run));
      const before=items.length;
      if(split)justifiedText(run,start,y);
      else textItem(visibleText(start,end),rect,style,y);
      if(!decorations.length)return;
      const rules=decorations.map(decoration=>{
        const size=px(decoration.fontSize)*point;
        return {line:decoration.textDecorationLine,color:color(decoration.textDecorationColor),size,
          thickness:px(decoration.textDecorationThickness)*point||size/16,
          offset:px(decoration.textUnderlineOffset)*point||size*.25};
      }).filter(rule=>rule.color);
      // Let the browser place ordinary underlines and skip descenders
      // using the actual font in both the editable text and the SVG.
      const fragment=items[before];
      if(!split&&fragment?.kind==='text'&&rules.every(rule=>rule.color===fragment.color))
        fragment.rules=rules;
      else for(const line of ruleRects(rect,y,rules))rectangle(line,line.color);
    }
    function wrap(start:number,end:number){
      const whole=rects(start,end);
      if(singleRun(whole)){emit(start,end,whole);return;}
      // Find line breaks on grapheme boundaries without probing every character.
      const offsets=Array.from(graphemes.segment(data.slice(start,end)),
        segment=>start+segment.index);
      offsets.push(end);
      const last=offsets.length-1;
      for(let first=0;first<last;){
        // A typical paragraph wraps just once. Bisect its measured range
        // directly and emit the remaining line in a single read. Keep the
        // search bounded for very long text nodes.
        let low=first+1,high=last;
        if(last-first<=128){
          const rest=first===0?whole:rects(offsets[first],end);
          if(singleRun(rest)){emit(offsets[first],end,rest);break;}
          high=Math.max(low,last-1);
        }else{
          high=first+16;
          for(let step=32;high<last&&singleRun(rects(offsets[first],offsets[high]));step*=2){
            low=high;high=Math.min(first+step,last);
          }
        }
        while(low<high){
          const mid=Math.ceil((low+high)/2);
          if(singleRun(rects(offsets[first],offsets[mid])))low=mid;
          else high=mid-1;
        }
        emit(offsets[first],offsets[low],rects(offsets[first],offsets[low]));
        first=low;
      }
    }
    let start=0;
    for(const match of data.matchAll(breaks)){
      const end=match.index!;
      if(end>start)wrap(start,end);
      start=end+match[0].length;
    }
    if(start<data.length)wrap(start,data.length);
  }

  function walk(element:HTMLElement,inherited:readonly CSSStyleDeclaration[],parent:PaperGroup[]){
    if(element.matches(editingUi))return;
    const style=view.getComputedStyle(element);
    if(style.display==='none'||style.opacity==='0'||style.contentVisibility==='hidden')return;
    const start=items.length;
    const target=targets.get(element)??(element===editor||element.id==='formula'?'':element.id);
    if(target&&/^[\w.:-]+$/.test(target)){
      const {x,y}=box(element.getBoundingClientRect());
      const label=element.dataset.texLabel??element.querySelector<HTMLElement>('.inline-formula[data-tex-label]')?.dataset.texLabel;
      anchors.push({x,y,id:target,label});
    }
    const rawLink=links.get(element)??element.getAttribute('href')??
      (element.matches('.document-toc-link[data-heading-path]')?'#vn-heading-'+element.dataset.headingPath?.replaceAll('.','-'):'');
    const href=rawLink&&staticLink(rawLink,base);
    if(element!==editor&&element.matches('[data-slate-node="element"],.slate-p,table,tr,thead,.document-float,.document-metadata,.document-metadata-entry,h1,h2,h3,h4,h5,h6')){
      const rect=box(element.getBoundingClientRect()),band={top:rect.y,bottom:rect.y+rect.height};
      bottom=Math.max(bottom,band.bottom);
      if(element.matches('tr,.document-metadata,.document-metadata-entry,.document-float[data-float-kind="figure"],[data-endnote-key]'))
        keep.push(band);
      if(element.matches('h1,h2,h3,h4,h5,h6,.document-toc-title'))keep.push({...band,bottom:band.bottom+px(style.fontSize)*point});
      if(element.localName==='table'){
        let end=band.top;
        for(const row of (element as HTMLTableElement).rows){
          // Editable rows also have a narrow, non-document action cell.
          const cells=[...row.cells].filter(cell=>!cell.matches(editingUi));
          if(!cells.length||!cells.every(cell=>cell.localName==='th'))break;
          const r=box(row.getBoundingClientRect());
          end=r.y+r.height;
        }
        if(end>band.top&&end<band.bottom)headers.push({top:band.top,bottom:end,end:band.bottom});
      }
    }
    if(element.matches('.inline-formula:not(.print-math-literal)')){
      // TeX boxes may take no space along one axis while their glyphs still paint.
      if(style.visibility==='visible'&&element.getClientRects().length){
        const input=formulas.get(element);
        const source=input?.source??element.dataset.slateTexExpression??'';
        const firstNumber=currentFormula(element)?.firstNumber??input?.firstNumber??Number(element.dataset.printFirstNumber??0);
        items.push({...captureFormula(element,box,formulaIndex++),source,firstNumber,
          frame:box(element.getBoundingClientRect()),typeSize:px(style.fontSize)*point,label:element.dataset.texLabel,
          display:element.classList.contains('display-formula'),...(href?{href}:{})});
      }
      return;
    }
    if(element.matches('img,canvas')){
      const image=element as HTMLImageElement;
      const src=element.localName==='canvas'?(element as HTMLCanvasElement).toDataURL():image.currentSrc||image.src;
      if(src&&style.visibility==='visible'){
        const item:PaperItem={kind:'image',...box(element.getBoundingClientRect()),src:'',alt:image.alt||'',...(href?{href}:{})};
        if(settings.deferImages)item.src=src;
        else resources.push(embed(src).then(data=>{
          if(!/^data:image\//i.test(data))throw Error('Could not embed the document image.');
          item.src=data;
        }));
        items.push(item);
      }
      return;
    }
    if(element.matches('[data-slot="checkbox"],input[type="checkbox"]')){
      const rect=box(element.getBoundingClientRect());
      const checked=element.getAttribute('aria-checked')==='true'||(element as HTMLInputElement).checked;
      const font=px(style.fontSize)*point;
      textItem(checked?'☑':'☐',rect,style,rect.y+(rect.height+font*.76)/2);
      if(items.length>start)items[start].role='checkbox';
      return;
    }
    if(element.matches('svg,iframe,object,embed,video,audio'))return;
    if(element.matches('mjx-container'))throw Error('A typeset formula has no corresponding document entry.');
    if(style.visibility==='visible'){
      if(element!==editor)elementPaint(element,style);
      if(style.display==='list-item')marker(element,style);
    }
    const tag=element.localName;
    const reference=element.matches('.tex-reference-content');
    const kind:PaperGroup['role']|undefined=element.matches('.print-math-literal')?'literal':href||reference?'link':
      element.matches('.slate-p')?'paragraph':
      tag==='table'?'table':tag==='tr'?'row':tag==='td'?'cell':tag==='th'?'columnheader':
      tag==='ol'||tag==='ul'?'list':tag==='li'?'listitem':/^h[1-6]$/.test(tag)?'heading':undefined;
    const group:PaperGroup|undefined=kind?{...box(element.getBoundingClientRect()),start,end:start,role:kind,children:[]}:undefined;
    if(group){
      if(href)group.href=href;
      if(reference)group.className='tex-reference-content';
      if(element.matches('.document-toc-link'))group.className='document-toc-link';
      parent.push(group);
    }
    const decorations=style.textDecorationLine==='none'?inherited:[...inherited,style];
    for(const node of element.childNodes){
      if(node.nodeType===Node.TEXT_NODE)textPaint(node as Text,style,decorations);
      else if(node.nodeType===Node.ELEMENT_NODE){
        const child=node as HTMLElement;
        if(settings.blocks&&(child.classList.contains('slate-p')||child.classList.contains('slate-table'))&&
           (element===editor||element.hasAttribute('data-slate-chunk')&&parent===groups))
          cachedBlock(child,decorations,settings.blocks);
        else walk(child,decorations,group?.children??parent);
      }
    }
    if(group)group.end=items.length;
    if(group?.role==='paragraph'){
      // Keep the first and last two lines of a paragraph together when
      // possible. Long paragraphs can still flow across any number of pages.
      const lines:Band[]=[];
      for(let i=start;i<items.length;i++){
        const item=items[i];
        if(item.kind==='rect')continue;
        const top=item.top??item.y,bottom=top+item.height,prev=lines.at(-1);
        if(prev&&Math.min(prev.bottom,bottom)-Math.max(prev.top,top)>.1){
          prev.top=Math.min(prev.top,top);prev.bottom=Math.max(prev.bottom,bottom);
        }else lines.push({top,bottom});
      }
      if(lines.length>1){
        keep.push({top:lines[0].top,bottom:lines[1].bottom});
        if(lines.length>2)keep.push({top:lines.at(-2)!.top,bottom:lines.at(-1)!.bottom});
      }
    }
  }
  function moveGroup(group:PaperGroup,dy:number,offset:number):PaperGroup{
    return {...group,y:group.y+dy,start:group.start+offset,end:group.end+offset,
      children:group.children.map(child=>moveGroup(child,dy,offset))};
  }

  function cachedBlock(element:HTMLElement,decorations:readonly CSSStyleDeclaration[],cache:BlockCache){
    const previous=cache.get(element),start=items.length;
    const rect=box(element.getBoundingClientRect());
    if(previous&&previous.firstFormula===formulaIndex&&rect.x===previous.box.x&&
       rect.width===previous.box.width&&rect.height===previous.box.height){
      const dy=rect.y-previous.box.y;
      for(const item of previous.items){
        if(!dy){items.push(item);continue;}
        const moved={...item,y:item.y+dy};
        if(item.top!==undefined)moved.top=item.top+dy;
        if(item.frame)moved.frame={...item.frame,y:item.frame.y+dy};
        items.push(moved);
      }
      for(const r of previous.backgrounds)backgrounds.push(dy?{...r,y:r.y+dy}:r);
      for(const b of previous.keep)keep.push(dy?{top:b.top+dy,bottom:b.bottom+dy}:b);
      for(const h of previous.headers)headers.push(dy?{top:h.top+dy,bottom:h.bottom+dy,end:h.end+dy}:h);
      groups.push(moveGroup(previous.group,dy,start));
      formulaIndex=previous.nextFormula;
      bottom=Math.max(bottom,previous.bottom+dy);
      return;
    }
    cache.delete(element);
    const groupIndex=groups.length,firstFormula=formulaIndex,firstBand=keep.length;
    const firstFill=backgrounds.length,firstAnchor=anchors.length,firstHeader=headers.length;
    const above=bottom;
    bottom=0;
    walk(element,decorations,groups);
    const blockBottom=bottom;
    bottom=Math.max(above,bottom);
    const group=groups[groupIndex];
    // Anchors and links depend on other blocks. Media and controls may
    // change without a local DOM edit. Never reuse those as static ink.
    if(groups.length!==groupIndex+1||anchors.length!==firstAnchor||
       !(group.role==='table'||group.role==='paragraph'&&!group.children.length)||
       element.querySelector('img,canvas,li,a,.tex-reference-content,[data-slot="checkbox"],input[type="checkbox"]'))return;
    cache.set(element,{box:rect,group:moveGroup(group,0,-start),bottom:blockBottom,
      firstFormula,nextFormula:formulaIndex,items:items.slice(start),headers:headers.slice(firstHeader),
      backgrounds:backgrounds.slice(firstFill),keep:keep.slice(firstBand)});
  }

  try{
    walk(editor,[],groups);
  }finally{
    probe.remove();
  }
  // A glyph may extend past its layout box into the next run's highlight.
  function offset(group:PaperGroup){
    group.start+=backgrounds.length;group.end+=backgrounds.length;
    group.children.forEach(offset);
  }
  groups.forEach(offset);
  const paint=[...backgrounds,...items];
  for(const item of paint)bottom=Math.max(bottom,((item as PaperItem).top??item.y)+item.height);
  const heightPt=settings.heightPt??Math.max(1,Math.ceil(bottom)+1);
  if(!Number.isFinite(heightPt)||heightPt<=0)throw Error('Invalid document height.');
  await Promise.all(resources);
  return {widthPt,heightPt,items:paint,keep,headers,anchors,groups,
    title:content.title??doc.title.replace(/^\* /,''),lang:content.lang??doc.documentElement.lang??'en'};
}

/** Office consumes the same draw list, without web-only link metadata. */
export function blockVectorScene(layout:PaperLayout):BlockVectorScene{
  checkColumnWidth(layout);
  const {widthPt,heightPt}=layout;
  const items:BlockVectorItem[]=[];
  for(const {top,href,source,firstNumber,display,role,frame,label,typeSize,rules,...item} of layout.items){
    if(item.kind==='image')throw Error('Vector export does not support embedded images or media.');
    if(role==='checkbox')throw Error('Vector export does not support checkboxes. Use a standard list.');
    items.push(item);
    if(rules&&item.kind==='text')items.push(...ruleRects({...item,y:top??item.y},item.y,rules));
  }
  return {widthPt,heightPt,items};
}
