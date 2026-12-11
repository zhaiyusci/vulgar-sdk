import type {EmbedPage,PrintRenderOptions} from '../print-document';

interface EmbeddedEditor {
  load(data:string):void;
  save():string;
  print(layout:EmbedPage,options?:PrintRenderOptions):Promise<string>;
  text?(data:string):void;
  latex?(data:string):void;
}
export function exposeEditor<T extends EmbeddedEditor>(editor:T){
  const setWidth=(points:number)=>{
    if(!Number.isFinite(points)||points<1||points>14400)throw Error('Invalid layout width in points.');
    document.documentElement.style.setProperty('--vn-embed-width',points+'pt');
  };
  Object.assign(window,{vulgarEditor:{...editor,version:1,setWidth}});
}
