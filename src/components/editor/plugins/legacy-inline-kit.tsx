import {createPlatePlugin,PlateElement,type PlateElementProps} from 'platejs/react';
import {legacyInlineText,legacyInlineTypes} from '@/legacy-prose';

// Slate needs the original inline/void shape to preserve old nodes between text leaves.
function LegacyInline(props:PlateElementProps){
  return <PlateElement {...props} as="span"><span contentEditable={false}>{legacyInlineText(props.element)}</span>{props.children}</PlateElement>;
}

export const LegacyInlineKit=legacyInlineTypes.map(key=>
  createPlatePlugin({key,node:{isElement:true,isInline:true,isVoid:true,component:LegacyInline}})
);
