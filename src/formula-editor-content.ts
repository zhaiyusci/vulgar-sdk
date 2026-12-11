import type {DecodedFormulaFile,FormulaFileOptions} from './math-editor-file';
import {convertMath} from './tex-convert';
import {normalizeMathSource} from './tex-import';

export interface FormulaContent extends FormulaFileOptions {
  source:string;
}

export function formulaFromLatex(source:string,options:Partial<FormulaFileOptions>={}):DecodedFormulaFile {
  const normalized=normalizeMathSource(source);
  const explicit=normalized&&normalized.source!==source;
  return {
    model:convertMath(normalized?.source??source),
    display:options.display??(explicit?normalized.display:true),
    numbered:options.numbered??false,
  };
}

export function formulaContent({model,display,numbered}:DecodedFormulaFile):FormulaContent {
  return {source:model.exportLatex(),display,numbered};
}
