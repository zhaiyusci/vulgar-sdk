'use client';
import {useLayoutEffect,useRef,useSyncExternalStore,type ReactNode} from 'react';
import {EDITOR_ZOOM_LEVELS,getEditorZoom,subscribeEditorZoom} from '@/editor-zoom';
import {installPaperScale} from '@/paper-scale';

// Changing an inherited variable on the paper invalidates every paragraph
// and SVG path. Match the existing zoom attribute only on editing controls.
const mathZoomRules=EDITOR_ZOOM_LEVELS.map(percent=>
  `.document-view-scale [data-editor-zoom="${percent}"] :is(.math-placeholder,.math-caret,[data-math-highlight]){--editor-scale:${percent/100}}`
).join('\n');

// Keep the complete text column and all SVG viewports in layout. A native
// selection can otherwise force the browser to lay out every offscreen
// SVG path at once. Only skip drawing groups well outside the viewport.
function watchFormulaPaint(surface:HTMLElement,extent:HTMLElement){
  const preview=surface.closest<HTMLElement>('#preview');
  if(!preview||!surface.closest('#plateMount'))return;
  const view=surface.ownerDocument.defaultView!;
  let groups:Element[]=[];
  const update=()=>{
    if(!groups.length)return;
    const {top,bottom,height}=preview.getBoundingClientRect();
    const margin=Math.max(height,view.innerHeight);
    // Read before writing. Include a screen on both sides so continuous
    // scrolling reaches drawings that are already painted.
    const distant=groups.map(group=>{
      const rect=group.getBoundingClientRect();
      return rect.top>bottom+margin||rect.bottom<top-margin;
    });
    groups.forEach((group,i)=>group.toggleAttribute('data-vn-distant',distant[i]));
  };
  const sizes=new view.ResizeObserver(update);
  const children=new view.MutationObserver(track);
  function track(){
    sizes.disconnect();
    children.disconnect();
    // Plate can replace the editable root after the surface has mounted.
    // Track its ancestors, without observing every edit inside a paragraph.
    const editor=surface.querySelector<HTMLElement>('#textFlow');
    children.observe(surface,{childList:true,subtree:!editor});
    groups=[];
    if(!editor)return;
    for(let node:HTMLElement|null=editor;node&&node!==surface;node=node.parentElement){
      children.observe(node,{childList:true});
    }
    groups=Array.from(editor.children).filter(node=>node.hasAttribute('data-slate-chunk'));
    if(!groups.length)return;
    sizes.observe(preview!);
    sizes.observe(extent);
    for(const group of groups)sizes.observe(group);
  }
  track();
  preview.addEventListener('scroll',update,{passive:true});
  return ()=>{
    sizes.disconnect();
    children.disconnect();
    preview.removeEventListener('scroll',update);
    for(const group of groups)group.removeAttribute('data-vn-distant');
  };
}

// After converting an IME composition, Chromium sometimes scrolls to the
// old spelling or even another line. Read the committed caret before paint.
// Only the outer viewport scrolls, so the paper transform is already included
// in both rectangles and we must not multiply the delta by the zoom again.
function followCommittedText(surface:HTMLElement){
  const doc=surface.ownerDocument,view=doc.defaultView!;
  let frame:number|undefined;
  const committed=(event:CompositionEvent)=>{
    const editor=event.target;
    if(!(editor instanceof HTMLElement)||!editor.matches('[data-slate-editor]'))return;
    if(frame!==undefined)view.cancelAnimationFrame(frame);
    frame=view.requestAnimationFrame(()=>{
      frame=undefined;
      const selection=doc.getSelection();
      if(doc.activeElement!==editor||!selection?.isCollapsed||!selection.rangeCount||
          !editor.contains(selection.focusNode))return;
      // The block host wraps the mounted editor in its scroller after mount.
      const port=surface.closest<HTMLElement>('#blockViewport')??surface.closest<HTMLElement>('#preview');
      if(!port)return;
      const caret=selection.getRangeAt(0).getBoundingClientRect();
      if(!caret.height)return;
      const box=port.getBoundingClientRect(),width=port.clientWidth,height=port.clientHeight;
      const x=caret.left-box.left-port.clientLeft,y=caret.top-box.top-port.clientTop;
      const pad=Math.min(width*.2,Math.max(8,caret.height*.6));
      const dx=x<-.5?x-pad:x>=width-.5?x-width+pad:0;
      // Leave an oversized line alone if it already fills the viewport.
      const space=height-caret.height;
      const first=Math.min(space,0),last=Math.max(space,0);
      const dy=y<first?y-first:y>last?y-last:0;
      if(Math.abs(dx)>=.5||Math.abs(dy)>=.5)port.scrollBy({left:dx,top:dy,behavior:'instant'});
    });
  };
  surface.addEventListener('compositionend',committed,true);
  return ()=>{
    surface.removeEventListener('compositionend',committed,true);
    if(frame!==undefined)view.cancelAnimationFrame(frame);
  };
}

/** The extent reserves scrolling space. Only the paint transform changes
 * with editor zoom, so a line never wraps just because it was magnified. */
export function DocumentZoomSurface({children}:{children:ReactNode}){
  const zoom=useSyncExternalStore(subscribeEditorZoom,getEditorZoom,()=>100 as const);
  const surface=useRef<HTMLDivElement>(null);
  const extentRef=useRef<HTMLDivElement>(null);
  const embedded=document.body.dataset.embeddedEditor;
  const standalone=embedded==='document';
  useLayoutEffect(()=>followCommittedText(surface.current!),[]);
  useLayoutEffect(()=>{
    const node=surface.current!;
    if(!standalone)return;
    const doc=node.ownerDocument,view=doc.defaultView!,extent=extentRef.current!,viewport=extent.parentElement!;
    const dispose=installPaperScale(doc);
    const stopPaint=watchFormulaPaint(node,extent);
    const measure=()=>{
      const gutter=view.matchMedia('(max-width: 850px)').matches?24:40;
      const width=Math.max(320,Math.min(960,viewport.clientWidth-2*gutter));
      extent.style.setProperty('--vn-auto-width',width+'px');
      extent.style.height=node.getBoundingClientRect().height+'px';
    };
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(viewport);observer.observe(node);
    return ()=>{observer.disconnect();stopPaint?.();dispose();};
  },[standalone]);
  useLayoutEffect(()=>{
    if(standalone){
      const node=surface.current!;
      extentRef.current!.style.height=node.getBoundingClientRect().height+'px';
    }
  },[zoom,standalone]);
  // The document extent and the Office stage own the view transform.
  // Changing the measured surface's style also invalidates its layout cache.
  const style=standalone||embedded==='block'?undefined:{zoom:zoom/100,'--editor-scale':zoom/100};
  const body=<div ref={surface} className="document-zoom-surface" data-editor-zoom={zoom} style={style}>{children}</div>;
  if(!standalone)return body;
  // Only the view wrappers change. Inherited zoom variables can force the
  // browser to recalculate fonts and styles throughout a long document.
  const scale=zoom/100,gutter=Math.min(2,scale);
  const inset=`calc(var(--page-inset) * ${gutter})`;
  return <div ref={extentRef} className="document-view-extent" style={{
    width:`calc(var(--page-width) * ${scale})`,
    padding:`${inset} calc(var(--page-gutter) * ${gutter})`,
  }}>
    <div className="document-view-scale" style={{
      transform:`scale(calc(${scale} / var(--vn-paper-unit,1)))`,
      minHeight:`calc((100dvh - 36px - 2 * ${inset}) / ${scale})`,
    }}>{body}</div>
    <style>{mathZoomRules}</style>
  </div>;
}
