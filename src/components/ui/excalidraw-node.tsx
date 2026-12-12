'use client';
import * as React from 'react';
import type {TExcalidrawElement} from '@platejs/excalidraw';
import {PlateElement,useReadOnly,useEditorRef,type PlateElementProps} from 'platejs/react';
import {t} from '@/i18n';
import {hostFeatures} from '@/host-features';
import {UnavailableContent} from './unavailable-content';
import {isVideoUrl} from '@/video-media';

const Drawing = React.lazy(async () => {
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('excalidraw.css', document.baseURI).href;
  const styled = new Promise<void>((resolve,reject) => {
    css.onload = () => resolve();
    css.onerror = () => reject(Error('Could not load Excalidraw styles.'));
  });
  document.documentElement.dataset.excalidrawMermaid = String(hostFeatures.mermaid);
  document.head.append(css);
  const [module] = await Promise.all([import('@excalidraw/excalidraw'), styled]);
  return {default:module.Excalidraw};
});

// Excalidraw 0.18 recognizes this family of Mermaid declarations on plain-text paste.
const mermaidDiagram = /^(?:%%\{.*?\}%%\s*)?\s*(?:flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|journey|gantt|pie|quadrantChart|requirementDiagram|gitGraph|C4Context|mindmap|timeline|zenuml|sankey|xychart|block)(?:-beta)?\b/;


/** Official Excalidraw UI, with scene changes deferred beyond Slate's render. */
export function ExcalidrawElement(props:PlateElementProps<TExcalidrawElement>){
 if (!hostFeatures.excalidraw) return <UnavailableContent {...props} feature="excalidraw" />;
 return <EnabledExcalidraw {...props} />;
}

function EnabledExcalidraw(props:PlateElementProps<TExcalidrawElement>) {
 const editor=useEditorRef(),readOnly=useReadOnly(),timer=React.useRef<ReturnType<typeof setTimeout>>(undefined);
 const initial=React.useRef(async()=>{const {restoreElements}=await import('@excalidraw/excalidraw');return {elements:restoreElements((props.element.data?.elements||[]) as Parameters<typeof restoreElements>[0],null),appState:{viewBackgroundColor:props.element.data?.state?.viewBackgroundColor,collaborators:new Map()},scrollToContent:true};});
 const last=React.useRef('');
 React.useEffect(()=>()=>clearTimeout(timer.current),[]);
 const onChange:NonNullable<React.ComponentProps<typeof Drawing>['onChange']>=(elements,state)=>{
  if(readOnly)return;
  const data={elements,state:{viewBackgroundColor:state.viewBackgroundColor,gridSize:state.gridSize,gridStep:state.gridStep}};
  const source=JSON.stringify(data);if(last.current===source)return;last.current=source;
  clearTimeout(timer.current);timer.current=setTimeout(()=>{
   const match=editor.api.nodes({at:[],match:n=>n.id===props.element.id}).next().value;
   if(match)editor.tf.setNodes({data:JSON.parse(source)},{at:match[1]});
  },150);
 };
 return <PlateElement {...props}><div contentEditable={false} className="mx-auto h-[600px] w-full max-w-[800px] overflow-hidden rounded-sm border">
  <React.Suspense fallback={<div className="p-4 text-muted-foreground">正在加载绘图工具…</div>}>
   <Drawing initialData={initial.current} onChange={onChange} viewModeEnabled={readOnly}
     aiEnabled={hostFeatures.mermaid ? undefined : false}
     onPaste={data => hostFeatures.mermaid || !data.text || !mermaidDiagram.test(data.text.trim())}
     validateEmbeddable={url => isVideoUrl(url) ? false : undefined}
     renderEmbeddable={element => element.link && isVideoUrl(element.link)
       ? <span data-disabled-feature="video">{t('Video playback unavailable')}</span> : null} />
  </React.Suspense>
 </div>{props.children}</PlateElement>;
}
