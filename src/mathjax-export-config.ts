import {installUnicodeFonts} from './mathjax-unicode-fonts';
import {installMathDelimiters} from './install-math-delimiters';
import {installIntegralGroups,installMathLayout,mathLinebreaks,typesetAtLineWidth} from './mathjax-layout';
import {installDinishInput} from './dinish-tex-input';
import {bindMhchemArrows} from './mathjax-mhchem-arrows';
import {installUnnumberedTags,mathJaxTags} from './mathjax-unnumbered-tags';
import {mathFontBase,mathFontOrDefault} from './document-typography';
import {mathJaxExtensionLoads,mathJaxTexPackages,mathJaxDisabledTexPackages,mathJaxRequireOptions} from './mathjax-extension-policy';

// Exported formulas use the same TeX and alphabets as the editor, while the
// official menu supplies Show Math As and Copy to Clipboard to readers.
const equationNumberingEnabled=document.documentElement.dataset.equationNumbering!=='0';
const font=mathFontOrDefault(document.querySelector('[data-math-font]')?.getAttribute('data-math-font'));
const fontBase=mathFontBase(font,document);
const configuration={
  chtml:{font:'['+font+']',fontURL:fontBase+'/chtml/woff2',dynamicPrefix:'['+font+']/chtml/dynamic'},
  output:{...mathLinebreaks(),font,fontExtensions:['https://cdn.jsdelivr.net/npm/@mathjax/mathjax-bboldx-font-extension@4.1.3']},
  loader:{
    paths:{[font]:fontBase,'mathjax-bboldx-extension':'https://cdn.jsdelivr.net/npm/@mathjax/mathjax-bboldx-font-extension@4.1.3'},
    load:['ui/menu',...mathJaxExtensionLoads],
  },
  options:{
    enableMenu:true,enableSpeech:false,enableBraille:false,enableExplorer:false,enableExplorerHelp:false,
    skipHtmlTags:['script','noscript','style','textarea','pre','code','annotation','annotation-xml','select','option','mjx-container'],
    renderActions:{explorable:[],attachSpeech:[]},
  },
  tex:{packages:{'[+]':mathJaxTexPackages,'[-]':mathJaxDisabledTexPackages},require:mathJaxRequireOptions,
    textmacros:{packages:{'[+]':['textcomp']}},tags:mathJaxTags('cases',equationNumberingEnabled),mathStyle:'TeX',mathStyleGreekLC:true,mathStyleMathAlphabets:true},
  startup:{
    typeset:false,
    ready:()=>{
      installUnicodeFonts(MathJax._);
      installMathDelimiters(MathJax._);
      if(!equationNumberingEnabled)installUnnumberedTags(MathJax._);
      MathJax.startup.defaultReady();
      installIntegralGroups(MathJax.startup.input?.[0]);
      bindMhchemArrows(MathJax.startup.output?.font);
      installMathLayout(MathJax.startup.output,font);
      if(font==='mathjax-dinish')installDinishInput(MathJax);
    },
    pageReady:async()=>{
      await MathJax.startup.defaultPageReady();
      const elements=Array.from(document.querySelectorAll<HTMLElement>('[data-export-math-source]'));
      if(!elements.length)return;
      const fallback=elements.map(element=>Array.from(element.childNodes,node=>node.cloneNode(true)));
      elements.forEach(element=>{element.textContent=element.dataset.exportMathSource??'';});
      try{await typesetAtLineWidth(elements,()=>MathJax.typesetPromise(elements));}catch(error){
        MathJax.typesetClear(elements);
        elements.forEach((element,index)=>element.replaceChildren(...fallback[index]));
        throw error;
      }
    },
  },
};
window.MathJax=configuration;
