import {installUnicodeFonts} from './mathjax-unicode-fonts';
import {installIntegralGroups,installMathLayout,mathLinebreaks} from './mathjax-layout';
import {installMathDelimiters} from './install-math-delimiters';
import {bindMhchemArrows} from './mathjax-mhchem-arrows';
import {installUnnumberedTags,mathJaxTags} from './mathjax-unnumbered-tags';
import {equationNumberingEnabled} from './host-features';
import {applyColorScheme, readColorScheme} from './color-scheme';
import {mathJaxExtensionLoads,mathJaxTexPackages,mathJaxDisabledTexPackages,mathJaxRequireOptions} from './mathjax-extension-policy';
// This existing blocking head script runs before the first body paint.
applyColorScheme(readColorScheme());
const enabledLetterFonts=['bboldx'];
window.MathJax={
  output:{...mathLinebreaks(),fontExtensions:enabledLetterFonts.map(name=>'https://cdn.jsdelivr.net/npm/@mathjax/mathjax-'+name+'-font-extension@4.1.3')},
  options:{enableMenu:false,enableSpeech:false,enableBraille:false,enableExplorer:false,enableExplorerHelp:false,renderActions:{explorable:[],attachSpeech:[]}},
  loader:{paths:Object.fromEntries(['bboldx'].map(name=>['mathjax-'+name+'-extension','https://cdn.jsdelivr.net/npm/@mathjax/mathjax-'+name+'-font-extension@4.1.3'])),load:mathJaxExtensionLoads},
  tex:{packages:{'[+]':mathJaxTexPackages,'[-]':mathJaxDisabledTexPackages},require:mathJaxRequireOptions,textmacros:{packages:{'[+]':['textcomp']}},tags:mathJaxTags('cases',equationNumberingEnabled),mathStyle:'TeX',mathStyleGreekLC:true,mathStyleMathAlphabets:true},
  startup:{ready:()=>{
    installUnicodeFonts(MathJax._);
    installMathDelimiters(MathJax._);
    if(!equationNumberingEnabled)installUnnumberedTags(MathJax._);
    MathJax.startup.defaultReady();
    installIntegralGroups(MathJax.startup.input?.[0]);
    bindMhchemArrows(MathJax.startup.output?.font);
    installMathLayout(MathJax.startup.output,'mathjax-newcm');
  },pageReady:()=>MathJax.startup.defaultPageReady().then(()=>{
    window.ready=true;
    window.dispatchEvent(new Event('mathjax-ready'));
  })}
};
