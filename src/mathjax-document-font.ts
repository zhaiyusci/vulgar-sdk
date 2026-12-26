// SPDX-License-Identifier: GPL-3.0-or-later
// Dynamic output switching adapted from
// Tormulaext's web/mathjax-font.ts.
import {mathFontBase,mathFontOrDefault,mathFonts,type MathFont} from './mathjax-font-assets';
import type {OutputFont} from './mathjax-font-types';
import {installUnicodeFontVariants} from './mathjax-unicode-fonts';
import {installMathLayout} from './mathjax-layout';
import {installDinishInput} from './dinish-tex-input';
import {bindMhchemArrows,type MhchemFont} from './mathjax-mhchem-arrows';

interface Output {
  font:MhchemFont;
  setAdaptor(adaptor:unknown):void;
  initialize():void;
}
interface FontModule {
  svg_ts?:Record<string,OutputFont>;
  svg?:{install():void};
}
interface Runtime {
  config:{loader:{paths:Record<string,string>};svg:Record<string,unknown>};
  loader:{load(name:string):Promise<unknown>};
  startup:{promise:Promise<void>;output:Output;getOutputJax():Output;document:{adaptor:unknown;outputJax:Output}};
  _:{output:{fonts:Record<string,FontModule>}};
}
interface FontState {
  current:MathFont;
  outputs:Map<MathFont,Output>;
  switching:Promise<void>;
}
const states=new WeakMap<Runtime,FontState>();

/** Serialize switches per MathJax instance. This keeps input macros and
 * equation counters intact while a document or SVG frame changes fonts. */
export function selectMathFont(font:MathFont,doc:Document):Promise<void>{
  if(!Object.hasOwn(mathFonts,font))return Promise.reject(Error('Unsupported math font'));
  // Node-based hosts may install MathJax on the global object before constructing a DOM.
  const runtime=(doc.defaultView?.MathJax??(typeof MathJax!=='undefined'?MathJax:undefined)) as unknown as Runtime;
  if(!runtime)return Promise.reject(Error('MathJax has not loaded.'));
  let state=states.get(runtime);
  if(!state){
    state={current:'mathjax-newcm',outputs:new Map(),switching:Promise.resolve()};
    states.set(runtime,state);
  }
  const next=state.switching.then(()=>switchFont(runtime,state,mathFontOrDefault(font),doc));
  // A failed request must not prevent a later selection from recovering.
  state.switching=next.catch(()=>{});
  return next;
}

async function switchFont(runtime:Runtime,state:FontState,font:MathFont,doc:Document){
  if(font===state.current)return;
  await runtime.startup.promise;
  const {startup,config}=runtime;
  const settings=config.svg;
  state.outputs.set(state.current,startup.output);
  let next=state.outputs.get(font);
  if(!next){
    const base=mathFontBase(font,doc);
    config.loader.paths[font]=base;
    await runtime.loader.load('['+font+']/svg');
    const module=runtime._.output.fonts[font]?.svg_ts;
    const fontData=module&&Object.values(module).find(value=>typeof value==='function'&&'defaultVariants' in value);
    if(!fontData)throw Error('Could not load math font '+mathFonts[font]);
    installUnicodeFontVariants(fontData);
    Object.assign(settings,{font:'['+font+']',fontData,dynamicPrefix:'['+font+']/svg/dynamic'});
    next=startup.getOutputJax();next.setAdaptor(startup.document.adaptor);next.initialize();
    installMathLayout(next,font);
    if(font==='mathjax-dinish')installDinishInput(runtime);
  }
  startup.document.outputJax=startup.output=next;
  settings.font='['+font+']';
  if(!state.outputs.has(font)){
    for(const name of ['mathjax-bboldx','mathjax-mhchem'])runtime._.output.fonts[name]?.svg?.install();
    bindMhchemArrows(next.font);
    state.outputs.set(font,next);
  }
  state.current=font;
}
