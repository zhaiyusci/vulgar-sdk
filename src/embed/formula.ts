import {standaloneEditor as editor} from '../standalone-math-editor';
import {renderFormulaLayout} from '../formula-print-renderer';
import {installPaperScale} from '../paper-scale';
import {exposeEditor} from './bridge';

import type {PrintLayout,PrintRenderOptions} from '../print-document';

const releaseScale=installPaperScale(document);
const flow=document.getElementById('textFlow')!;
const sheet=flow.closest<HTMLElement>('.formula-sheet')!;
// The transform restores the physical size of the drawing. Reserve this
// full height in the sheet, including when the host changes screen density.
const resize=new ResizeObserver(()=>{
  sheet.style.setProperty('--vn-formula-height',flow.getBoundingClientRect().height+'px');
});
resize.observe(flow);

async function exportLayout(layout?:PrintLayout,options?:PrintRenderOptions){
  const before=editor.snapshot();
  if(options?.invalidFormula!=='literal')await editor.render();
  const input=editor.getContent();
  const result=await renderFormulaLayout(document,input,layout,options,flow,editor.model);
  if(before!==editor.snapshot())throw Error('The formula changed during layout capture.');
  return result;
}

exposeEditor({
  dispose(){resize.disconnect();releaseScale();sheet.style.removeProperty('--vn-formula-height');editor.dispose();},
  load:editor.load,
  save:editor.snapshot,
  latex:editor.setLatex,
  setMathFont:editor.setMathFont,
  content:editor.getContent,
  commit:editor.commit,
  focus:editor.focus,
  settle:editor.render,
  markSaved:editor.markSaved,
  isDirty:()=>editor.dirty,
  exportLayout,
  print:async(layout,options)=>(await exportLayout(layout,options)).html,
});
