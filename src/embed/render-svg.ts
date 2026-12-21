import {createFormulaSvgRenderer,type FormulaSvgRequest,type FormulaSvgRuntime} from '../formula-svg-renderer';
import {selectMathFont} from '../mathjax-document-font';
import {texDefinitions} from '../mathjax-definitions';
import {parseMathFont,type MathFont} from '../mathjax-font-assets';

const render=createFormulaSvgRenderer({
  runtime:window.MathJax as unknown as FormulaSvgRuntime,
  // This hook runs inside the render queue, after startup and before parsing.
  selectFont:font=>{
    texDefinitions().clear();
    return selectMathFont(font===undefined?'mathjax-newcm':parseMathFont(font),document);
  },
});
function formula({mathFont,...request}:Omit<FormulaSvgRequest,'font'>&{mathFont?:MathFont}){
  return render({...request,font:mathFont});
}
Object.assign(window,{vulgarSvgRenderer:{version:1,formula}});
