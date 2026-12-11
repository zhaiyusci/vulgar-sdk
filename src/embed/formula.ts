import {standaloneEditor as editor} from '../standalone-math-editor';
import {renderFormulaPrintHtml} from '../formula-print-renderer';
import {exposeEditor} from './bridge';

exposeEditor({
  dispose:editor.dispose,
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
  print:(layout,options)=>renderFormulaPrintHtml(document,editor.getContent(),layout,options),
});
