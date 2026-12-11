import {formulaContent,formulaFromLatex,type FormulaContent} from '../formula-editor-content';
import {decodeFormulaFile} from '../math-editor-file';
import {renderFormulaPrintHtml} from '../formula-print-renderer';
import type {EmbedPage,PrintRenderOptions,RenderedPrintLayout} from '../print-document';

type RenderOptions=Omit<PrintRenderOptions,'mathJaxEntry'>;
type FormulaInput={nativeJson:string}|({latex:string}&Partial<Omit<FormulaContent,'source'>>);
const mathJaxEntry=new URL('vendor/mathjax/tex-chtml.js',document.baseURI);

const vulgarRenderer={
  version:1,
  async formula(input:FormulaInput,layout:EmbedPage,options?:RenderOptions){
    const formula='nativeJson' in input?decodeFormulaFile(input.nativeJson):formulaFromLatex(input.latex,input);
    return renderFormulaPrintHtml(document,formulaContent(formula),layout,{...options,mathJaxEntry});
  },
  async document(source:string,layout:EmbedPage,options?:RenderOptions){
    const {renderDocumentPrintHtml}=await import('../document-print-renderer');
    return renderDocumentPrintHtml(source,layout,{...options,mathJaxEntry});
  },
  async captureDocument<T>(source:string,layout:EmbedPage,options:RenderOptions,capture:(view:RenderedPrintLayout)=>T|Promise<T>){
    const {captureDocumentPrintLayout}=await import('../document-print-renderer');
    return captureDocumentPrintLayout(source,layout,{...options,mathJaxEntry},capture);
  },
};
Object.assign(window,{vulgarRenderer});
