import {paperUnit} from '../paper-scale';

// Keep native list markers and their counter styles. Reserve their measured
// width, not a fixed paragraph indent; same-level text shares one small gutter.
const widths=new Map<string,number>();
export function layoutOfficeLists(root:HTMLElement):Map<HTMLElement,number> {
  const doc=root.ownerDocument,view=doc.defaultView!;
  const items=new Map<HTMLElement,{item:HTMLElement;type:string;number:number}>();
  for(const item of root.querySelectorAll<HTMLElement>('[role="listitem"],ol > li')){
    const block=item.closest<HTMLElement>('[data-slate-node="element"]');
    if(!block)continue;
    const list=item.parentElement;
    const type=view.getComputedStyle(item).listStyleType;
    if(type==='none')continue;
    items.set(block,{item,type,number:list?.tagName==='OL'?(list as HTMLOListElement).start||1:1});
  }
  for(const old of root.querySelectorAll<HTMLElement>('.office-list-layout'))if(!items.has(old)){
    old.classList.remove('office-list-layout');old.style.removeProperty('--office-list-indent');old.style.removeProperty('--office-list-marker');
  }
  const markerWidths=new Map<HTMLElement,number>();
  const groups=new Map<Element,Map<string,{width:number;blocks:HTMLElement[]}>>();
  let probe:HTMLOListElement|undefined;
  try{
    for(const [block,{item,type,number}] of items){
      const marker=view.getComputedStyle(item,'::marker');
      const font={fontFamily:marker.fontFamily,fontSize:marker.fontSize,fontWeight:marker.fontWeight,fontStyle:marker.fontStyle,letterSpacing:marker.letterSpacing,fontVariantNumeric:marker.fontVariantNumeric};
      const key=JSON.stringify([type,number,font]);let width=widths.get(key);
      if(width===undefined){
        probe??=doc.createElement('ol');
        // RTL scrolling includes overflow to the left, where the native
        // outside marker lives; the list item itself keeps LTR text layout.
        probe.style.cssText='position:fixed;left:-20000px;top:0;visibility:hidden;pointer-events:none;margin:0;padding:0;width:1000px;overflow:auto;direction:rtl';
        probe.style.zoom=String(paperUnit(doc));
        probe.start=number;Object.assign(probe.style,font);
        const li=doc.createElement('li');li.style.cssText='display:list-item;list-style-position:outside;margin:0;padding:0;width:100%;direction:ltr';li.style.listStyleType=type;
        li.textContent='\u00a0';
        probe.replaceChildren(li);if(!probe.isConnected)doc.body.append(probe);
        width=probe.scrollWidth-probe.clientWidth;
        if(width<=0)throw Error('无法测量列表符号。');
        // Browser subpixel rounding at the content clip must not shave ink.
        width=Math.ceil(width)+1;if(doc.fonts.status==='loaded')widths.set(key,width);
      }
      markerWidths.set(item,width-1);
      const indent=block.style.marginLeft||'0px';
      const parent=block.parentElement!;let levels=groups.get(parent);if(!levels)groups.set(parent,levels=new Map());
      let level=levels.get(indent);if(!level)levels.set(indent,level={width:0,blocks:[]});
      level.width=Math.max(level.width,width);level.blocks.push(block);
    }
    for(const levels of groups.values()){
      // A wider outer counter must not put a nested paragraph to its left.
      let outerWidth=0;
      for(const [indent,level] of [...levels].sort((a,b)=>parseFloat(a[0])-parseFloat(b[0]))){
        outerWidth=Math.max(outerWidth,level.width);
        for(const block of level.blocks){
          if(!block.classList.contains('office-list-layout'))block.classList.add('office-list-layout');
          if(block.style.getPropertyValue('--office-list-indent')!==indent)block.style.setProperty('--office-list-indent',indent);
          const width=outerWidth+'px';
          if(block.style.getPropertyValue('--office-list-marker')!==width)block.style.setProperty('--office-list-marker',width);
        }
      }
    }
  }finally{probe?.remove();}
  return markerWidths;
}
