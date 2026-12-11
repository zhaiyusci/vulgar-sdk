import {installUnicodeFonts} from '../mathjax-unicode-fonts';
import {installMathDelimiters} from '../install-math-delimiters';
import {mathJaxExtensionLoads,mathJaxTexPackages,mathJaxDisabledTexPackages,mathJaxRequireOptions} from '../mathjax-extension-policy';

const local=(name:string)=>new URL('vendor/'+name,document.baseURI).href;
const configuration={
  output:{font:'[mathjax-newcm]',fontExtensions:[local('mathjax-bboldx')],linebreaks:{inline:false}},
  svg:{fontCache:'none',dynamicPrefix:'[mathjax-newcm]/svg/dynamic'},
  loader:{paths:{
    'mathjax-newcm':local('mathjax-newcm'),
    'mathjax-bboldx-extension':local('mathjax-bboldx'),
    'mathjax-mhchem-extension':local('mathjax-mhchem'),
  },load:mathJaxExtensionLoads},
  options:{enableMenu:false,enableSpeech:false,enableBraille:false,enableExplorer:false,enableExplorerHelp:false,renderActions:{explorable:[],attachSpeech:[]}},
  tex:{packages:{'[+]':mathJaxTexPackages,'[-]':mathJaxDisabledTexPackages},require:mathJaxRequireOptions,
    textmacros:{packages:{'[+]':['textcomp']}},tags:'none' as const,mathStyle:'TeX',mathStyleGreekLC:true,mathStyleMathAlphabets:true},
  startup:{
    typeset:false,
    ready(){installUnicodeFonts(MathJax._,'svg_ts');installMathDelimiters(MathJax._);MathJax.startup.defaultReady();},
    pageReady:()=>MathJax.startup.defaultPageReady(),
  },
};
window.MathJax=configuration;
