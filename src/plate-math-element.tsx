import {equationNumberingEnabled} from './host-features';
import {LabelMarker} from './components/ui/label-marker';
import {t} from './i18n';
import {useContext,useLayoutEffect,useRef,type ContextType} from 'react';
import {PlateElement,useEditorSelector,type PlateElementProps} from 'platejs/react';
import {mathProseSize,mathSizeMark} from './block/math-prose-size';
import type {FormulaNode} from './plate-document';
import {HostContext} from './plate-editor-context';
export {HostContext} from './plate-editor-context';

type EquationProps={props:PlateElementProps;host:ContextType<typeof HostContext>};

export function MathEquationElement(props:PlateElementProps){
  const host=useContext(HostContext);
  // Only block formulas depend on neighboring text. A document equation
  // receives its own marks as props and needs no editor-wide subscription.
  return host?.blockEditor
    ?<BlockEquation props={props} host={host} />
    :<EquationView props={props} host={host} proseSize={mathSizeMark(props.element)} />;
}

function BlockEquation({props,host}:EquationProps){
  const node=props.element;
  const proseSize=useEditorSelector(editor=>mathProseSize(editor,node),[node]);
  return <EquationView props={props} host={host} proseSize={proseSize} />;
}

/** React owns the void wrapper and Slate child. MathJax owns the mount. */
function EquationView({props,host,proseSize}:EquationProps&{proseSize?:string|number}){
  const ref=useRef<HTMLSpanElement>(null);
  const node=props.element as FormulaNode,display=node.type==='equation'||node.display===true;
  const label=equationNumberingEnabled?node.texLabel:undefined;
  // The marked Slate leaf is a hidden spacer. Its visible counterpart is
  // outside the TeX tree, so applying a range color needn't rewrite the math.
  const {color,backgroundColor}=node.children[0];
  // A live snapshot is synchronized by the host, including undo/redo. Keep
  // the mount (and live cursor) when only its serialized content changes.
  const rawSource=node.snapshot?undefined:node.texExpression;
  useLayoutEffect(()=>{
    if(!host||!ref.current)return;
    host.attach(node,ref.current);
    return ()=>host.detach(ref.current!);
  },[host,node.id,rawSource,node.numbered,node.texLabel,display,proseSize]);
  return <PlateElement {...props} style={proseSize===undefined?props.style:{...props.style,fontSize:proseSize}} as={node.type==='equation'?'div':'span'} className={display?'math-block-node':'math-inline-node'}>
    <span contentEditable={false} className={'math-mount-wrapper'+(display?' display-mount-wrapper':'')}
      style={{color:typeof color==='string'?color:undefined,backgroundColor:typeof backgroundColor==='string'?backgroundColor:undefined}}>
      <span ref={ref} className={'inline-formula'+(display?' display-formula':'')} data-math-id={node.id}
        data-tex-label={label||''} data-display={String(display)} data-numbered={String(equationNumberingEnabled&&node.numbered!==false)} tabIndex={0}
        title={label?'\\label{'+label+'}':undefined}
        aria-label={t(display?'Editable display equation':'Editable inline equation')} />
      {label&&<LabelMarker id={node.id} label={label} />}
    </span>
    {props.children}
  </PlateElement>;
}
