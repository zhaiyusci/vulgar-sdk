import {createFormulaSvgRenderer,type FormulaSvgRequest,type FormulaSvgRuntime} from '../formula-svg-renderer';

const render=createFormulaSvgRenderer({runtime:window.MathJax as unknown as FormulaSvgRuntime});
Object.assign(window,{vulgarSvgRenderer:{version:1,formula:(request:FormulaSvgRequest)=>render(request)}});
