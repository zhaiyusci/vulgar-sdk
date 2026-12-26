import {formulaContent,formulaFromLatex,type FormulaContent} from '../formula-editor-content';
import {decodeFormulaFile} from '../math-editor-file';
import {locale} from '../i18n';
import {renderFormulaLayout} from '../formula-print-renderer';
import type {EmbedPage,PrintLayout,PrintRenderOptions,RenderedPrintLayout} from '../print-document';

type RenderOptions=Omit<PrintRenderOptions,'mathJaxEntry'>;
type FormulaInput={nativeJson:string}|({latex:string}&Partial<Omit<FormulaContent,'source'>>);
const mathJaxEntry=new URL('vendor/mathjax/tex-svg.js',document.baseURI);

document.documentElement.lang=locale;

const vulgarRenderer={
  version:1,
  async formulaLayout(input:FormulaInput,layout:EmbedPage,options?:RenderOptions){
    const formula='nativeJson' in input?decodeFormulaFile(input.nativeJson):formulaFromLatex(input.latex,input);
    return renderFormulaLayout(document,formulaContent(formula),layout,{...options,mathJaxEntry},undefined,formula.model);
  },
  async documentLayout(source:string,layout:PrintLayout,options?:RenderOptions){
    const {renderDocumentLayout}=await import('../document-print-renderer');
    return renderDocumentLayout(source,layout,{...options,mathJaxEntry});
  },
  async formula(input:FormulaInput,layout:EmbedPage,options?:RenderOptions){
    return (await vulgarRenderer.formulaLayout(input,layout,options)).html;
  },
  async document(source:string,layout:PrintLayout,options?:RenderOptions){
    return (await vulgarRenderer.documentLayout(source,layout,options)).html;
  },
  async captureDocument<T>(source:string,layout:PrintLayout,options:RenderOptions,capture:(view:RenderedPrintLayout)=>T|Promise<T>){
    const {captureDocumentPrintLayout}=await import('../document-print-renderer');
    return captureDocumentPrintLayout(source,layout,{...options,mathJaxEntry},capture);
  },
};
Object.assign(window,{vulgarRenderer});
