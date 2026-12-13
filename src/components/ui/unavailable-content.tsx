import {PlateElement, type PlateElementProps} from 'platejs/react';
import {t} from '@/i18n';

type UnavailableFeature = keyof typeof labels;
const labels = {
  excalidraw: 'Excalidraw drawing unavailable',
  mermaid: 'Mermaid diagram unavailable',
  drawing: 'Code drawing unavailable',
  audio: 'Audio unavailable',
  file: 'File attachment unavailable',
  embed: 'Embedded media unavailable',
  video: 'Video playback unavailable',
};

export function UnavailableContent({feature, ...props}:PlateElementProps & {feature:UnavailableFeature}) {
  return <PlateElement {...props}>
    <span contentEditable={false} className="text-muted-foreground" data-disabled-feature={feature}>{t(labels[feature])}</span>
    {props.children}
  </PlateElement>;
}
