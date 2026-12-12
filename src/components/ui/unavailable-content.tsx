import {PlateElement, type PlateElementProps} from 'platejs/react';
import {t} from '@/i18n';

type UnavailableFeature = 'excalidraw' | 'mermaid' | 'video';
const labels = {
  excalidraw: 'Excalidraw drawing disabled by this host',
  mermaid: 'Mermaid diagram disabled by this host',
  video: 'Video playback unavailable',
};

export function UnavailableContent({feature, ...props}:PlateElementProps & {feature:UnavailableFeature}) {
  return <PlateElement {...props}>
    <span contentEditable={false} className="text-muted-foreground" data-disabled-feature={feature}>{t(labels[feature])}</span>
    {props.children}
  </PlateElement>;
}
