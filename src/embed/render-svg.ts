import {createFormulaSvgRenderer,type FormulaSvgRequest,type FormulaSvgRuntime} from '../formula-svg-renderer';
import {selectMathFont} from '../mathjax-document-font';
import {parseMathFont,type MathFont} from '../mathjax-font-assets';

const render=createFormulaSvgRenderer({
  runtime:window.MathJax as unknown as FormulaSvgRuntime,
  selectFont:font=>selectMathFont(font===undefined?'mathjax-newcm':parseMathFont(font),document),
});
function formula({mathFont,...request}:Omit<FormulaSvgRequest,'font'>&{mathFont?:MathFont}){
  return render({...request,font:mathFont});
}
Object.assign(window,{vulgarSvgRenderer:{version:1,formula}});
