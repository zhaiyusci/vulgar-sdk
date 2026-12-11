// SPDX-License-Identifier: GPL-3.0-or-later
import * as React from 'react';
import {createPortal} from 'react-dom';
import {useEditorRef,useEditorSelector} from 'platejs/react';
import {ToolbarButton} from './toolbar';
import {palette} from '../../math-color-palette';
import {locale,t} from '../../i18n';
import {captureMathColors,subscribeColors,colorVersion,colorDocumentVersion,type ColorTarget} from '../../block/colors';

export function BlockColorToolbarButton({children,nodeType}:{children:React.ReactNode;nodeType:string}){
 const editor=useEditorRef();
 useEditorSelector(editor=>editor.selection,[]);
 const version=React.useSyncExternalStore(subscribeColors,colorVersion);
 const target:ColorTarget=nodeType==='backgroundColor'?'background':'text';
 const label=target==='text'?t('Text color'):locale==='zh-CN'?'背景色':'Background color';
 const resetLabel=target==='background'?(locale==='zh-CN'?'无背景色':'No background'):(locale==='zh-CN'?'默认文字颜色':'Default text color');
 const popup=React.useRef<HTMLDivElement>(null);
 const pendingSelection=React.useRef<typeof editor.selection>(null);
 const captureSelection=()=>{
  const dom=window.getSelection();
  // Slate debounces selectionchange; use the currently highlighted DOM range
  // before toolbar focus can replace it with the previous collapsed caret.
  return dom?.rangeCount?(editor.api.toSlateRange(dom,{exactMatch:false,suppressThrow:true})??editor.selection):editor.selection;
 };
 const [session,setSession]=React.useState<{math:ReturnType<typeof captureMathColors>;selection:typeof editor.selection;documentVersion:number;left:number;top:number}|null>(null);
 const [custom,setCustom]=React.useState('#3366cc');
 const liveMath=captureMathColors();
 const available=liveMath?liveMath.canApply(target):!!editor.selection;
 const finish=(restore=false)=>{
  pendingSelection.current=null;
  setSession(null);
  if(restore){if(session?.math)session.math.focus();else if(session?.selection)editor.tf.focus();}
 };
 React.useEffect(()=>{
  if(!session)return;
  const outside=(event:PointerEvent)=>{
   if(event.target instanceof Element&&event.target.closest('[data-office-color-target="'+target+'"]'))return;
   if(!popup.current?.contains(event.target as Node))setSession(null);
  };
  const key=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();finish(true);}};
  const close=()=>setSession(null);
  document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',key,true);window.addEventListener('resize',close);
  return()=>{document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',key,true);window.removeEventListener('resize',close);};
 },[session]);
 React.useEffect(()=>{if(session&&(session.documentVersion!==colorDocumentVersion()||session.math&&!session.math.valid()))setSession(null);},[version,session]);
 const apply=(color:string|null)=>{
  if(!session||session.documentVersion!==colorDocumentVersion()||color!==null&&!/^#[\da-f]{6}$/i.test(color))return;
  if(session.math)session.math.apply(color,target);
  else if(session.selection){editor.tf.select(session.selection);if(color)editor.tf.addMarks({[nodeType]:color});else editor.tf.removeMarks(nodeType);}
  finish(true);
 };
 return <>
  <ToolbarButton data-office-colors="trigger" data-office-color-target={target} aria-label={label} aria-haspopup="dialog" aria-expanded={!!session}
   tooltip={available?label:locale==='zh-CN'?'先选中要设置颜色的文字或公式内容':'Select prose or part of a formula first'} disabled={!available} pressed={!!session}
   onPointerDown={event=>{pendingSelection.current=captureSelection();event.preventDefault();}} onClick={event=>{
    if(session){finish(true);return;}
    const rect=event.currentTarget.getBoundingClientRect();
    setSession({math:captureMathColors(),selection:pendingSelection.current??captureSelection(),documentVersion:colorDocumentVersion(),left:Math.max(8,Math.min(rect.left,window.innerWidth-260)),top:Math.max(8,Math.min(rect.bottom+6,window.innerHeight-225))});pendingSelection.current=null;
   }}>{children}</ToolbarButton>
  {session&&createPortal(<div ref={popup} className="office-color-popup" data-office-colors="popup" role="dialog" aria-label={label}
   style={{left:session.left,top:session.top}} onPointerDown={event=>{if((event.target as Element).closest('button'))event.preventDefault();}}>
   <div className="office-color-swatches">{palette.map(({name,color})=><button key={color} type="button" title={name+' · '+color} aria-label={name+' · '+color} data-office-color={color} style={{backgroundColor:color}} onClick={()=>apply(color)}/>)}</div>
   <label>{t('Custom color')} <input type="color" aria-label={t('Custom color')} value={custom} onChange={event=>setCustom(event.target.value)}/></label>
   <div className="office-color-actions"><button type="button" onClick={()=>apply(custom)}>{t('Apply')}</button><button type="button" disabled={!!session.math&&!session.math.canReset(target)} onClick={()=>apply(null)}>{resetLabel}</button></div>
  </div>,document.body)}
 </>;
}
