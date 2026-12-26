// SPDX-License-Identifier: GPL-3.0-or-later
import {exportAssets,type HtmlExportOptions} from '../html-export';
import {capturePaper,type CaptureSettings,type PaperLayout,type BlockCache} from './capture';

interface LiveColumn {
  read(content?:HtmlExportOptions):Promise<PaperLayout>;
  dispose():void;
}
const columns=new WeakMap<Element,LiveColumn>();

/** The editable DOM is the drawing. Only an export needs a portable copy of
 * its line boxes and formula paths. Until the first request there is no
 * measurement pass, text overlay or per-keystroke export work. */
export function installLiveColumn(mount:HTMLElement):LiveColumn|undefined{
  const wrapper=mount.querySelector<HTMLElement>('.document-zoom-surface');
  const root=wrapper?.querySelector<HTMLElement>('[data-slate-editor]');
  if(!wrapper||!root)return;
  const surface=wrapper,editor=root,doc=editor.ownerDocument,view=doc.defaultView!;
  const office=doc.body.dataset.embeddedEditor==='block';
  let blocks:BlockCache=new WeakMap();
  let current:Promise<PaperLayout>|undefined;
  let observing=false,disposed=false;

  function reset(){
    blocks=new WeakMap();
    current=undefined;
  }
  function changed(records:MutationRecord[]){
    for(const {target,attributeName} of records){
      if(target===surface||target===doc.documentElement)return reset();
      // An observer may deliver final class changes on an old MathJax
      // subtree after replacement. The connected parent's childList record
      // already covers the removal. Detached nodes have no line boxes.
      if(!editor.contains(target))continue;
      let block=target.nodeType===Node.ELEMENT_NODE?target as HTMLElement:target.parentElement;
      // Hovering or dismissing a table resize indicator changes no content.
      if(block?.closest('[data-editor-ui]'))continue;
      // Zoom can shift an absolute insertion point by a fraction of a
      // pixel. A real edit still changes its text or data-empty-text flag.
      if(attributeName==='style'&&block?.dataset.emptyText==='true')continue;
      current=undefined;
      while(block&&block!==editor&&block.parentElement!==editor&&
        !block.parentElement?.hasAttribute('data-slate-chunk'))block=block.parentElement;
      if(!block||block===editor||block.hasAttribute('data-slate-chunk'))return reset();
      blocks.delete(block);
    }
  }

  const events=new AbortController();
  const mutations=new view.MutationObserver(changed);
  let width:string|undefined;
  function sync(){
    // A resize callback can arrive after the first export at a new width.
    // Read the untransformed CSS measure only when a snapshot is requested.
    changed(mutations.takeRecords());
    const measure=view.getComputedStyle(editor).width;
    if(width!==measure){width=measure;reset();}
  }
  function observe(){
    observing=true;
    mutations.observe(editor,{childList:true,characterData:true,subtree:true,attributes:true,
      attributeFilter:['style','class','src','href','dir','start','value','colspan','rowspan','aria-checked',
        'data-tex-label','data-slate-tex-expression','data-math-id','data-type-sizes','data-empty-text']});
    for(const node of [surface,doc.documentElement])mutations.observe(node,{attributes:true,
      attributeFilter:['style','class','lang','data-math-font','data-type-sizes','data-color-scheme']});
    const {signal}=events;
    editor.addEventListener('load',reset,{capture:true,signal});
    view.addEventListener('resize',reset,{signal});
    doc.fonts.addEventListener('loadingdone',reset,{signal});
    doc.fonts.addEventListener('loadingerror',reset,{signal});
  }
  async function read(content?:HtmlExportOptions):Promise<PaperLayout>{
    if(disposed)throw Error('The document editor is no longer mounted.');
    if(!observing)observe();
    // An immediate export may precede delivery of a DOM mutation.
    sync();
    const pending=current??=capturePaper(editor,{office,blocks,content,deferImages:true});
    try{
      const layout=await pending;
      if(disposed)throw Error('The document editor is no longer mounted.');
      sync();
      return current===pending?layout:read(content);
    }catch(error){
      if(current===pending)current=undefined;
      throw error;
    }
  }
  function dispose(){
    disposed=true;events.abort();mutations.disconnect();
    columns.delete(editor);reset();
  }
  const column={read,dispose};
  columns.set(editor,column);
  return column;
}

/** Copy images only for the portable output. A cached column never retains
 * converted data for an external image that might subsequently change. */
export async function readPaper(root:HTMLElement,settings:CaptureSettings):Promise<PaperLayout>{
  const editor=root.matches('[data-slate-editor]')?root:root.querySelector('[data-slate-editor]');
  const live=editor&&columns.get(editor);
  if(!live)return capturePaper(root,settings);
  const layout=await live.read(settings.content);
  let items=layout.items;
  if(items.some(item=>item.kind==='image')){
    const embed=settings.embed??exportAssets(root.ownerDocument.baseURI,settings.content).embed;
    items=await Promise.all(items.map(async item=>{
      if(item.kind!=='image')return item;
      const src=await embed(item.src);
      if(!/^data:image\//i.test(src))throw Error('Could not embed the document image.');
      return {...item,src};
    }));
    if(layout!==await live.read(settings.content))throw Error('The document changed while embedding images.');
  }
  return {...layout,items,widthPt:settings.widthPt??layout.widthPt,heightPt:settings.heightPt??layout.heightPt,
    title:settings.content?.title??layout.title,lang:settings.content?.lang??layout.lang};
}
