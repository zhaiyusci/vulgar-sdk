import {equationNumberingEnabled} from './host-features';
import type {FormulaContent} from './formula-editor-content';
import {formulaTypesetSource} from './formula-typeset-source';
import {preparePrintHtml,type PrintLayout,type PrintRenderOptions} from './print-document';
import {standaloneMathEnvironmentBounds} from './tex-display-environment';

/** Typeset a single immutable formula with the same print engine as documents. */
export function renderFormulaPrintHtml(document:Document,{source,display,numbered,mathFont}:FormulaContent,layout:PrintLayout,options:PrintRenderOptions={}):Promise<string>{
  const firstNumber=equationNumberingEnabled?(options.equationNumberOffset??0):0;
  if(!Number.isSafeInteger(firstNumber)||firstNumber<0)throw Error('Invalid equation number offset.');
  const intrinsic=!!standaloneMathEnvironmentBounds(source),block=display||intrinsic;
  const root=document.createElement('div'),formula=document.createElement('span');
  root.className='document-zoom-surface';
  // The single-formula sheet centres both inline and display math.
  root.style.textAlign='center';
  if(mathFont)root.dataset.mathFont=mathFont;
  formula.className=block?'inline-formula display-formula':'inline-formula';
  root.append(formula);
  const typesetSource=formulaTypesetSource(source,block,equationNumberingEnabled&&numbered,true,intrinsic);
  return preparePrintHtml(root,{formulas:[{element:formula,source,typesetSource,firstNumber}]},layout,options);
}
