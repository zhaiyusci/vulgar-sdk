import {EditorModel} from './editor-model';
import {formulaContent,formulaFromLatex,type FormulaContent} from './formula-editor-content';
import {createMathEditor,type MathDocumentAdapter,type MathEditorOptions} from './math-editor';
import {decodeFormulaFile,encodeFormulaFile,type DecodedFormulaFile,type FormulaFileOptions} from './math-editor-file';
import {convertMath} from './tex-convert';

export interface FormulaEditorSession {
  readonly dirty:boolean;
  load(data:string):void;
  setLatex(source:string,options?:Partial<FormulaFileOptions>):void;
  getContent():FormulaContent;
  snapshot():string;
  markSaved(snapshot?:string):void;
  focus():void;
  commit():void;
  render():Promise<void>;
  dispose():void;
}

export interface FormulaEditorSessionOptions extends Pick<MathEditorOptions,'elements'|'clipboard'|'sourceEditor'> {
  initial?:DecodedFormulaFile;
  savedContentKey?:string;
  onChange?:()=>void;
}

function contentKey({model,display,numbered}:DecodedFormulaFile):string {
  return JSON.stringify({root:JSON.parse(model.snapshot()).root,display,numbered});
}

/** Mount one formula in a host-owned surface. File handling and storage belong to the host. */
export function createFormulaEditorSession({elements,clipboard,sourceEditor,initial,savedContentKey,onChange}:FormulaEditorSessionOptions){
  let state=initial?{...initial}:{model:convertMath(''),display:true,numbered:false};
  let baseline=savedContentKey??contentKey(state);
  let connected=false;
  const {formula}=elements;
  formula.dataset.mathId??='standalone-formula';

  const math=createMathEditor({elements,clipboard,sourceEditor,initialModel:state.model});
  function sync(){
    formula.classList.toggle('display-formula',state.display||!!state.model.formulaLayout());
    if(connected)onChange?.();
  }
  function pendingState():DecodedFormulaFile {
    const pending=math.hooks.pendingMathSnapshot();
    if(!pending)return state;
    const model=new EditorModel();
    model.restore(pending.snapshot);
    return {...state,model};
  }
  function activate(edge:'start'|'end'){
    math.hooks.activate(formula,state.model,edge);
  }
  const adapter:MathDocumentAdapter={
    readOnly:false,
    entries:()=>[{element:formula,model:state.model}],
    syncMath:sync,
    getFormulaSource:()=>state.model.exportLatex(),
    replaceFormulaSource(_element,source){
      state.model.record();
      state.model.restore(convertMath(source).snapshot());
      math.hooks.change();
    },
    isDisplay:()=>state.display,
    isNumbered:()=>state.numbered,
    setDisplay(_element,value){state.display=value;math.hooks.change();},
    setNumbered(_element,value){state.numbered=value;math.hooks.change();},
    insertFormula(){activate('end');return {element:formula,model:state.model};},
    enter(_element,edge){activate(edge);},
    exit(_element,direction){activate(direction<0?'start':'end');},
    removeEmpty(){activate('start');},
  };
  try{math.connect(adapter);}catch(error){math.dispose();throw error;}
  connected=true;

  function focus(){
    if(!connected||math.hooks.isComposing())return;
    const {model}=state;
    const {cursor,pendingFont}=model;
    const {region,offset,anchor}=cursor;
    activate('end');
    model.setCursor(region,offset,anchor);
    model.pendingFont=pendingFont;
    math.hooks.change();
  }
  function commit(){math.hooks.leave();sync();}
  function replace(next:DecodedFormulaFile){
    commit();
    state={...next};
    baseline=contentKey(state);
    focus();
    sync();
  }
  return {
    get dirty(){return contentKey(pendingState())!==baseline;},
    load(data:string){replace(decodeFormulaFile(data));},
    setLatex(source:string,options?:Partial<FormulaFileOptions>){replace(formulaFromLatex(source,options));},
    getContent:()=>formulaContent(pendingState()),
    snapshot(){const current=pendingState();return encodeFormulaFile(current.model,current);},
    markSaved(snapshot?:string){baseline=contentKey(snapshot===undefined?pendingState():decodeFormulaFile(snapshot));sync();},
    focus,
    commit,
    render:math.hooks.renderForExport,
    dispose(){if(connected){connected=false;math.dispose();}},
    // The standalone shell uses the live model for its tree and the baseline for language reload.
    math,
    get model(){return state.model;},
    get savedContentKey(){return baseline;},
    replace,
  } satisfies FormulaEditorSession&{
    math:ReturnType<typeof createMathEditor>;
    model:EditorModel;
    savedContentKey:string;
    replace(next:DecodedFormulaFile):void;
  };
}
