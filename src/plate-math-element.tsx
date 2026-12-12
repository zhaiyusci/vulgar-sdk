import {equationNumberingEnabled} from './host-features';
import {LabelMarker} from './components/ui/label-marker';
import {t} from './i18n';
import React,{useContext,useLayoutEffect,useRef} from 'react';
import {PlateElement,useSelected,useFocused,useEditorSelector,type PlateElementProps} from 'platejs/react';
import {mathProseSize} from './block/math-prose-size';
import type {FormulaNode} from './plate-document';
import {HostContext} from './plate-editor-context';
export {HostContext} from './plate-editor-context';

/** React owns the void wrapper and Slate child; MathJax exclusively owns the mount. */
export function MathEquationElement(props:PlateElementProps){
  const selected=useSelected(),focused=useFocused();
  const host=useContext(HostContext),ref=useRef<HTMLSpanElement>(null);
  const node=props.element as FormulaNode,display=node.type==='equation'||node.display===true;
  const label=equationNumberingEnabled?node.texLabel:undefined;
  const block=host?.mount.ownerDocument.body.dataset.embeddedEditor==='block';
  const proseSize=useEditorSelector(editor=>block?mathProseSize(editor,node):undefined,[block,node]);
  useLayoutEffect(()=>{
    if(!host||!ref.current)return;
    host.attach(node,ref.current);
    return ()=>host.detach(ref.current!);
  },[host,node.id,node.snapshot,node.texExpression,node.numbered,node.texLabel,display]);
  return <PlateElement {...props} style={proseSize===undefined?props.style:{...props.style,fontSize:proseSize}} as={node.type==='equation'?'div':'span'} className={display?'math-block-node':'math-inline-node'} attributes={{...props.attributes,'data-formula-selected':selected&&focused?'true':'false'}}>
    <span contentEditable={false} className={'math-mount-wrapper'+(display?' display-mount-wrapper':'')}>
      <span ref={ref} className={'inline-formula'+(display?' display-formula':'')} data-math-id={node.id}
        data-tex-label={label||''} data-display={String(display)} data-numbered={String(equationNumberingEnabled&&node.numbered!==false)} tabIndex={0}
        title={label?'\\label{'+label+'}':undefined}
        aria-label={t(display?'Editable display equation':'Editable inline equation')} />
      {label&&<LabelMarker id={node.id} label={label} />}
    </span>
    {props.children}
  </PlateElement>;
}
