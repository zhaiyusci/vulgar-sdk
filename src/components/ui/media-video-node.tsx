import type {PlateElementProps} from 'platejs/react';
import {UnavailableContent} from './unavailable-content';

/** Keep older document nodes editable and serializable without mounting a player. */
export function VideoElement(props:PlateElementProps) {
  return <UnavailableContent {...props} feature="video" />;
}
