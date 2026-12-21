import {installUnicodeFonts} from '../mathjax-unicode-fonts';
import {installIntegralGroups,installMathLayout,mathLinebreaks} from '../mathjax-layout';
import {installMathDelimiters} from '../install-math-delimiters';
import {bindMhchemArrows} from '../mathjax-mhchem-arrows';
import {installUnnumberedTags,mathJaxTags} from '../mathjax-unnumbered-tags';
import {equationNumberingEnabled} from '../host-features';
import {mathJaxExtensionLoads,mathJaxTexPackages,mathJaxDisabledTexPackages,mathJaxRequireOptions} from '../mathjax-extension-policy';

const local=(name:string)=>new URL('vendor/'+name,document.baseURI).href;
const block=location.pathname.endsWith('/block-svg.html');
const configuration={
  output:{font:'[mathjax-newcm]',fontExtensions:[local('mathjax-bboldx')],linebreaks:{inline:false},
    ...(block?{...mathLinebreaks(),unknownFamily:'Times New Roman, SimSun, serif',mtextInheritFont:true}:{})},
  svg:{fontCache:block?'local':'none',dynamicPrefix:'[mathjax-newcm]/svg/dynamic'},
  loader:{paths:{
    'mathjax-newcm':local('mathjax-newcm'),
    'mathjax-bboldx-extension':local('mathjax-bboldx'),
    'mathjax-mhchem-extension':local('mathjax-mhchem'),
  },load:mathJaxExtensionLoads},
  options:{enableMenu:false,enableSpeech:false,enableBraille:false,enableExplorer:false,enableExplorerHelp:false,renderActions:{explorable:[],attachSpeech:[]}},
  tex:{packages:{'[+]':mathJaxTexPackages,'[-]':mathJaxDisabledTexPackages},require:mathJaxRequireOptions,
    textmacros:{packages:{'[+]':['textcomp']}},tags:mathJaxTags(block?'cases':'none',equationNumberingEnabled),...(block?{formatError:(_jax:unknown,error:Error)=>{throw Error(error.message);}}:{}),mathStyle:'TeX',mathStyleGreekLC:true,mathStyleMathAlphabets:true},
  startup:{
    typeset:false,
    ready(){
      installUnicodeFonts(MathJax._,'svg_ts');
      installMathDelimiters(MathJax._);
      if(!equationNumberingEnabled)installUnnumberedTags(MathJax._);
      MathJax.startup.defaultReady();
      installIntegralGroups(MathJax.startup.input?.[0]);
      if(block)installMathLayout(MathJax.startup.output,'mathjax-newcm');
      bindMhchemArrows(MathJax.startup.output?.font);
    },
    pageReady:()=>MathJax.startup.defaultPageReady(),
  },
};
window.MathJax=configuration;
