import {KEYS} from 'platejs';
import {createPlatePlugin, type PlateElementProps} from 'platejs/react';
import {UnavailableContent} from '@/components/ui/unavailable-content';

function legacyDrawing(props:PlateElementProps) {
  const data = props.element.data as {drawingType?:string} | undefined;
  const feature = !data?.drawingType || data.drawingType === 'Mermaid' ? 'mermaid' : 'drawing';
  return <UnavailableContent {...props} feature={feature} />;
}

// Old nodes keep their data without registering media parsers or loading resources.
export const LegacyMediaKit = [
  createPlatePlugin({key:KEYS.codeDrawing, node:{isElement:true, isVoid:true, component:legacyDrawing}}),
  ...([
    [KEYS.excalidraw, 'excalidraw'],
    [KEYS.audio, 'audio'],
    [KEYS.video, 'video'],
    [KEYS.file, 'file'],
    [KEYS.mediaEmbed, 'embed'],
  ] as const).map(([key, feature]) => createPlatePlugin({
    key,
    node:{isElement:true, isVoid:true, component:props => <UnavailableContent {...props} feature={feature} />},
  })),
];
