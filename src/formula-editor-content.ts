import type {DecodedFormulaFile,FormulaFileOptions} from './math-editor-file';
import {convertMath} from './tex-convert';
import {parseMathFont,mathFontOrDefault} from './mathjax-font-assets';
import {normalizeMathSource} from './tex-import';
import {equationNumberingEnabled} from './host-features';

export interface FormulaContent extends FormulaFileOptions {
  source:string;
}

export function formulaFromLatex(source:string,options:Partial<FormulaFileOptions>={}):DecodedFormulaFile {
  const normalized=normalizeMathSource(source);
  const explicit=normalized&&normalized.source!==source;
  return {
    model:convertMath(normalized?.source??source),
    display:options.display??(explicit?normalized.display:true),
    numbered:equationNumberingEnabled&&(options.numbered??false),
    ...(options.mathFont===undefined?{}:{mathFont:mathFontOrDefault(parseMathFont(options.mathFont))}),
  };
}

export function formulaContent({model,display,numbered,mathFont}:DecodedFormulaFile):FormulaContent {
  return {source:model.exportLatex(),display,numbered:equationNumberingEnabled&&numbered,...(mathFont?{mathFont:mathFontOrDefault(mathFont)}:{})};
}
