// Available after the asset build. Also type-check a clean checkout.
declare module '*/math-outlines.json' {
  interface Contour {left:number;inner:number;weight:number;x:number;rise:number;hook:string}
  interface Fence {min:number;contours:{x:number;anchor:number;y:number;curve:string}[][]}
  const paths:Record<import('./mathjax-font-assets').MathFont,{sizes:Contour[];tall:Contour;fences:Record<string,Fence>}>;
  export default paths;
}
type MathJaxTextMetrics=Map<string,Map<string,{w:number;h:number;d:number}>>;
interface MathJaxRuntime {
  _:import('./mathjax-font-types').FontInternals;
  startup:{
    defaultReady():void;defaultPageReady():Promise<void>;
    input?:{parseOptions?:{
      tags?:{allCounter:number};
      packageData?:{get(name:'color'):{model?:{userColors?:Map<string,string>}}|undefined};
    }}[];
    output?:{unknownCache?:MathJaxTextMetrics;font?:import('./mathjax-mhchem-arrows').MhchemFont};
  };
  typesetClear(elements:HTMLElement[]):void;
  texReset(start?:number):void;
  typesetPromise(elements:HTMLElement[]):Promise<void>;
  tex2svgPromise(source:string,options:{display:boolean}):Promise<HTMLElement>;
}
declare const MathJax:MathJaxRuntime;
interface Window {
  MathJax:MathJaxConfiguration;
  ready?:boolean;
  mathjaxLoadFailed:()=>void;
}
interface MathJaxConfiguration {
  output?:{fontExtensions:string[]};
  svg?:{fontCache:string;dynamicPrefix:string};
  options:{enableSpeech?:boolean;enableBraille?:boolean;enableMenu:boolean;enableExplorer:boolean;enableExplorerHelp:boolean;renderActions:{explorable:never[];attachSpeech?:never[]}};
  loader:{load:string[];paths?:Record<string,string>};
  tex:{packages:{'[+]':import('./mathjax-extension-policy').MathJaxTexPackage[];'[-]'?:string[]};require?:{allow:Record<string,boolean>;defaultAllow:boolean};textmacros?:{packages:{'[+]':string[]}};tags?:'ams'|'cases'|'all'|'none'|'vulgar-unnumbered';mathStyle:string;mathStyleGreekLC:boolean;mathStyleMathAlphabets:boolean};
  startup:{ready:()=>void;pageReady:()=>Promise<void>};
}
