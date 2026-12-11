import {getEditorZoom,nextEditorZoom,setEditorZoom,subscribeEditorZoom} from '../editor-zoom';

/** Zoom the editable view around the gesture, in viewport coordinates. */
export function installViewZoom(viewport:HTMLElement, paper:HTMLElement, apply:(scale:number)=>void, signal:AbortSignal) {
  const refresh=()=>apply(getEditorZoom()/100);
  refresh();
  const unsubscribe=subscribeEditorZoom(()=>{
    refresh();
    requestAnimationFrame(()=>window.dispatchEvent(new Event('office-view-zoom')));
  });

  signal.addEventListener('abort',unsubscribe,{once:true});
  function zoomTo(value:number, anchor?:{x:number;y:number}) {
    const previous=getEditorZoom();
    if(value===previous)return;
    const view=viewport.getBoundingClientRect(),before=paper.getBoundingClientRect();
    const x=anchor?.x??view.left+viewport.clientWidth/2;
    const y=anchor?.y??view.top+viewport.clientHeight/2;
    setEditorZoom(value);
    const after=paper.getBoundingClientRect(),ratio=value/previous;
    viewport.scrollLeft+=after.left+(x-before.left)*ratio-x;
    viewport.scrollTop+=after.top+(y-before.top)*ratio-y;
  }

  window.addEventListener('keydown',event=>{
    if(!(event.ctrlKey||event.metaKey)||event.altKey||event.isComposing)return;
    const key=event.key;
    const direction=key==='+'||key==='='?1:key==='-'||key==='_'?-1:0;
    if(!direction&&key!=='0')return;
    event.preventDefault();
    event.stopPropagation();
    zoomTo(direction?nextEditorZoom(getEditorZoom(),direction):100);
  },{capture:true,signal});

  let wheel=0,lastWheel=0;
  window.addEventListener('wheel',event=>{
    if(!(event.ctrlKey||event.metaKey))return;
    event.preventDefault();
    if(!event.deltaY)return;
    const delta=event.deltaMode===0?event.deltaY:Math.sign(event.deltaY)*50;
    if(event.timeStamp-lastWheel>200||Math.sign(wheel)!==Math.sign(delta))wheel=0;
    lastWheel=event.timeStamp;
    wheel+=delta;
    if(Math.abs(wheel)<50)return;
    const target=viewport.contains(event.target as Node)?{x:event.clientX,y:event.clientY}:undefined;
    zoomTo(nextEditorZoom(getEditorZoom(),wheel<0?1:-1),target);
    wheel=0;
  },{capture:true,passive:false,signal});

  // A touchscreen supplies two touch points. Precision touchpads use the
  // Ctrl+wheel path above. Leave a single finger free to pan the viewport.
  let pinchDistance=0;
  const distance=(touches:TouchList)=>Math.hypot(touches[0].clientX-touches[1].clientX,touches[0].clientY-touches[1].clientY);
  viewport.addEventListener('touchstart',event=>{
    pinchDistance=event.touches.length===2?distance(event.touches):0;
    if(pinchDistance)event.preventDefault();
  },{passive:false,signal});
  viewport.addEventListener('touchmove',event=>{
    if(event.touches.length!==2||!pinchDistance)return;
    event.preventDefault();
    const current=distance(event.touches),ratio=current/pinchDistance;
    if(ratio<1.12&&ratio>1/1.12)return;
    const [a,b]=[event.touches[0],event.touches[1]];
    zoomTo(nextEditorZoom(getEditorZoom(),ratio>1?1:-1),{x:(a.clientX+b.clientX)/2,y:(a.clientY+b.clientY)/2});
    pinchDistance=current;
  },{passive:false,signal});
  const endPinch=()=>{pinchDistance=0;};
  viewport.addEventListener('touchend',endPinch,{signal});
  viewport.addEventListener('touchcancel',endPinch,{signal});
}
