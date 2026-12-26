// SPDX-License-Identifier: GPL-3.0-or-later
import {installUnicodeFonts} from './mathjax-unicode-fonts';
import {installIntegralGroups,installMathLayout,mathLinebreaks} from './mathjax-layout';
import {installMathDelimiters} from './install-math-delimiters';
import {installDinishInput} from './dinish-tex-input';
import {bindMhchemArrows} from './mathjax-mhchem-arrows';
import {installUnnumberedTags,mathJaxTags} from './mathjax-unnumbered-tags';
import {equationNumberingEnabled} from './host-features';
import {mathJaxExtensionLoads,mathJaxTexPackages,mathJaxDisabledTexPackages,mathJaxRequireOptions} from './mathjax-extension-policy';
import {defaultMathFont,type MathFont} from './mathjax-font-assets';

interface MathRuntimeSettings {
  runtime:()=>MathJaxRuntime;
  assets:URL;
  font?:MathFont;
  office?:boolean;
  /** A standalone, tightly cropped formula has no surrounding column. */
  standaloneImage?:boolean;
}

/** Use the same font registration, TeX packages, metrics and outlines in
 * editors, measurement frames and the standalone formula image renderer. */
export function mathConfiguration({runtime,assets,font=defaultMathFont,office,standaloneImage}:MathRuntimeSettings){
  const path=(name:string)=>new URL(name,assets).href;
  const extensions=['mathjax-bboldx','mathjax-mhchem'];
  const paths=Object.fromEntries(extensions.map(name=>[name+'-extension',path(name)]));
  paths[font]=path(font);
  // MathJax extensions look up the *module name* in the font registry.
  // Setting output.font to the URL silently disables extension glyphs.
  const alias='['+font+']';
  return {
    output:{font:alias,fontExtensions:extensions.map(path),
      ...(standaloneImage?{linebreaks:{inline:false}}:mathLinebreaks()),
      ...(office?{unknownFamily:'Times New Roman, SimSun, serif',mtextInheritFont:true}:{})},
    svg:{fontCache:standaloneImage?'none':'local',dynamicPrefix:alias+'/svg/dynamic'},
    loader:{paths,load:mathJaxExtensionLoads},
    options:{enableMenu:false,enableSpeech:false,enableBraille:false,enableExplorer:false,enableExplorerHelp:false,
      renderActions:{explorable:[],attachSpeech:[]}},
    tex:{packages:{'[+]':mathJaxTexPackages,'[-]':mathJaxDisabledTexPackages},require:mathJaxRequireOptions,
      textmacros:{packages:{'[+]':['textcomp']}},tags:mathJaxTags(standaloneImage?'none':'cases',equationNumberingEnabled),
      mathStyle:'TeX',mathStyleGreekLC:true,mathStyleMathAlphabets:true},
    startup:{
      typeset:false,
      ready(){
        const math=runtime();
        installUnicodeFonts(math._,'svg_ts');
        installMathDelimiters(math._);
        if(!equationNumberingEnabled)installUnnumberedTags(math._);
        math.startup.defaultReady();
        installIntegralGroups(math.startup.input?.[0]);
        bindMhchemArrows(math.startup.output?.font);
        installMathLayout(math.startup.output,font);
        if(font==='mathjax-dinish')installDinishInput(math);
      },
      pageReady:()=>runtime().startup.defaultPageReady(),
    },
  };
}
