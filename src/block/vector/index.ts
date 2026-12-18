// SPDX-License-Identifier: GPL-3.0-or-later
import type {LiveDocumentLayout} from '../../document-editor-session';
import {officeContentHeightPt,paperViewScale} from '../block-geometry';
import {captureFormulas} from './formulas';
import {layoutOfficeLists} from '../list-layout';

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

const point=72/96;
const editingUi=[
  'script','style','template','link','meta','.document-metadata-marker','.metadata-entry-controls',
  '.metadata-entry-group-label','.tex-label-marker','.slate-gutterLeft','.slate-blockToolbarWrapper',
  '.slate-dropLine','.slate-selection-area','[data-slot="block-selection"]','[role="toolbar"]',
  '[data-slate-spacer]','[data-slate-placeholder]','[data-empty-text="true"]','[data-slate-zero-width]',
  '[data-resizing]','[class~="group/resize"]','.math-caret','.document-zoom-controls',
  '.document-zoom-dock',
].join(',');

const paintedRect=(rect:DOMRect)=>rect.width>0&&rect.height>0;
const px=(value:string)=>parseFloat(value)||0;
const horizontalSpace=/[\t\n\f\r ]/;
const blank=/^[\t\n\f\r \u00a0\u00ad\u200b]*$/u;
const ideographic=/[\p{Ideographic}\p{scx=Hira}\p{scx=Kana}\uFF01-\uFF60]/u;
const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});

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
export async function captureBlockVectorScene(layout:LiveDocumentLayout,widthPt:number):Promise<BlockVectorScene>{
  if(!Number.isFinite(widthPt)||widthPt<=0||widthPt>14400)throw Error('Invalid block content width.');
  const {root:source}=layout;
  const doc=source.ownerDocument,view=doc.defaultView!;
  const main=source.closest<HTMLElement>('#plateMount')??source.querySelector<HTMLElement>('#plateMount')??source;
  const editor=main.querySelector<HTMLElement>('[data-slate-editor]');
  if(!editor?.isConnected)throw Error('Block layout requires a mounted editor.');
  await doc.fonts.ready;
  if(editor.querySelector('mjx-container .math-invalid-source,mjx-merror'))
    throw Error('Correct invalid formulas before exporting the block.');
  const markerWidths=layoutOfficeLists(main);
  const heightPt=officeContentHeightPt(main);
  if(!Number.isFinite(heightPt)||heightPt<=0||heightPt>14400)throw Error('Invalid block content height.');
  const origin=main.getBoundingClientRect();
  const scale=point/paperViewScale(main);
  const box=(rect:BlockVectorBox):BlockVectorBox=>({
    x:(rect.x-origin.x)*scale,y:(rect.y-origin.y)*scale,width:rect.width*scale,height:rect.height*scale,
  });
  const backgrounds:BlockVectorRect[]=[];
  const items:(BlockVectorItem|HTMLElement)[]=[];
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
    if(fill&&rect.width>0&&rect.height>0)layer.push({kind:'rect',...rect,color:fill});
  }

  // Browsers expose a Range's font box, without its baseline. Measure that
  // offset in the same engine for each face and size with an inline baseline marker.
  const probe=doc.createElement('div'),baselineMark=doc.createElement('span'),sample=doc.createTextNode('Hg');
  probe.style.cssText='position:fixed;left:-20000px;top:0;visibility:hidden;pointer-events:none;white-space:nowrap';
  baselineMark.style.cssText='display:inline-block;width:0;height:0;vertical-align:baseline';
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
      offset=(baselineMark.getBoundingClientRect().top-range.getBoundingClientRect().top)*point;
      baselines.set(key,offset);
    }
    return offset;
  }
  function textItem(text:string,rect:BlockVectorBox,style:CSSStyleDeclaration,y:number){
    const fill=color(style.color);
    if(fill)items.push({kind:'text',...rect,y,text,color:fill,fontFamily:style.fontFamily,
      fontSize:px(style.fontSize)*point,fontWeight:px(style.fontWeight)||400,fontStyle:style.fontStyle,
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
    textItem(glyph,{x,y:0,width,height:fontHeight},markerStyle,y);
  }

  function elementPaint(element:HTMLElement,style:CSSStyleDeclaration){
    const rects=Array.from(element.getClientRects()).filter(paintedRect);
    if(!rects.length)return;
    if(element.matches('[data-slot="checkbox"]'))
      throw Error('Vector export does not support checkboxes. Use a standard list.');
    if(element.matches('img,svg,canvas,video,audio,iframe,object,embed'))
      throw Error('Vector export does not support embedded images or media.');
    const background=color(style.backgroundColor);
    for(const domRect of rects){
      const rect=box(domRect);
      rectangle(rect,background,backgrounds);
      for(const side of ['top','right','bottom','left']){
        const thickness=px(style.getPropertyValue(`border-${side}-width`))*point;
        if(!thickness||style.getPropertyValue(`border-${side}-style`)!=='solid')continue;
        const fill=color(style.getPropertyValue(`border-${side}-color`));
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
      if(justified&&(/\s/u.test(run)||ideographic.test(run)))justifiedText(run,start,y);
      else textItem(visibleText(start,end),rect,style,y);
      // Decorations still span the entire run, including the expanded gaps.
      for(const decoration of decorations){
        const size=px(decoration.fontSize)*point;
        const height=(px(decoration.textDecorationThickness)*point)||Math.max(0.5,size/16);
        const fill=color(decoration.textDecorationColor);
        const line=decoration.textDecorationLine;
        const offset=px(decoration.textUnderlineOffset)*point||size/10;
        if(line.includes('underline'))rectangle({...rect,y:y+offset,height},fill);
        if(line.includes('line-through'))rectangle({...rect,y:y-size*0.3,height},fill);
        if(line.includes('overline'))rectangle({...rect,height},fill);
      }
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
        let low=first+1,high=low;
        for(let step=2;high<last&&singleRun(rects(offsets[first],offsets[high]));step*=2){
          low=high;high=Math.min(first+step,last);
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

  function walk(element:HTMLElement,inherited:readonly CSSStyleDeclaration[]){
    if(element.matches(editingUi))return;
    const style=view.getComputedStyle(element);
    if(style.display==='none'||style.opacity==='0'||style.contentVisibility==='hidden')return;
    if(element.matches('.inline-formula')){
      // TeX boxes may take no space along one axis while their glyphs still paint.
      if(style.visibility==='visible'&&element.getClientRects().length)items.push(element);
      return;
    }
    if(element.matches('mjx-container'))throw Error('A typeset formula has no corresponding document entry.');
    if(style.visibility==='visible'){
      if(element!==editor)elementPaint(element,style);
      if(style.display==='list-item')marker(element,style);
    }
    const decorations=style.textDecorationLine==='none'?inherited:[...inherited,style];
    for(const node of element.childNodes){
      if(node.nodeType===Node.TEXT_NODE)textPaint(node as Text,style,decorations);
      else if(node.nodeType===Node.ELEMENT_NODE)walk(node as HTMLElement,decorations);
    }
  }
  try{
    walk(editor,[]);
  }finally{
    probe.remove();
  }
  const elements=items.filter((item):item is HTMLElement=>!('kind' in item));
  const math=await captureFormulas(layout.formulas,elements,box);
  const paint=items.map(item=>{
    if('kind' in item)return item;
    const svg=math.get(item);
    if(!svg)throw Error('Missing vector output for a formula.');
    return svg;
  });
  // A glyph may extend past its layout box into the next run's highlight.
  return {widthPt,heightPt,items:[...backgrounds,...paint]};
}
