import {equationNumberingEnabled} from './host-features';
import type {FormulaContent} from './formula-editor-content';
import type {EditorModel} from './editor-model';
import {convertMath} from './tex-convert';
import {structuredTex} from './structured-tex';
import {formulaTypesetSource} from './formula-typeset-source';
import {preparePaperSnapshot,type PrintLayout,type PrintRenderOptions} from './print-document';
import {standaloneMathEnvironmentBounds} from './tex-display-environment';

/** A mounted formula already owns its SVG. Headless calls supply an empty
 * host and use the same layout pipeline at the requested measure. */
export function renderFormulaLayout(document:Document,{source,display,numbered,mathFont}:FormulaContent,layout?:PrintLayout,options:PrintRenderOptions={},mounted?:HTMLElement,model?:EditorModel){
  const firstNumber=equationNumberingEnabled?(options.equationNumberOffset??0):0;
  if(!Number.isSafeInteger(firstNumber)||firstNumber<0)throw Error('Invalid equation number offset.');
  const intrinsic=!!standaloneMathEnvironmentBounds(source),block=display||intrinsic;
  const root=mounted??document.createElement('div');
  const formula=mounted?.querySelector<HTMLElement>('.inline-formula')??document.createElement('span');
  if(!mounted){
    if(!layout)throw Error('A headless formula requires a page width.');
    root.className='document-zoom-surface';
    root.style.textAlign='center';
    if(mathFont)root.dataset.mathFont=mathFont;
    formula.className=block?'inline-formula display-formula':'inline-formula';
    root.append(formula);
  }
  const typesetSource=()=>formulaTypesetSource(
    structuredTex(model??convertMath(source),{dinish:mathFont==='mathjax-dinish'}),
    block,equationNumberingEnabled&&numbered,true,intrinsic);
  return preparePaperSnapshot(root,{formulas:[{element:formula,source,typesetSource,firstNumber}]},layout,options);
}
