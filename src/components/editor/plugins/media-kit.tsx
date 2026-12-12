'use client';

import {createPlatePlugin} from 'platejs/react';
import {withoutVideoFiles} from '@/video-media';
import { CaptionPlugin } from '@platejs/caption/react';
import {
  AudioPlugin,
  FilePlugin,
  ImagePlugin,
  MediaEmbedPlugin,
  PlaceholderPlugin,
} from '@platejs/media/react';
import { KEYS } from 'platejs';

import { AudioElement } from '@/components/ui/media-audio-node';
import { MediaEmbedElement } from '@/components/ui/media-embed-node';
import { FileElement } from '@/components/ui/media-file-node';
import { ImageElement } from '@/components/ui/media-image-node';
import { PlaceholderElement } from '@/components/ui/media-placeholder-node';
import { MediaPreviewDialog } from '@/components/ui/media-preview-dialog';
import { MediaUploadToast } from '@/components/ui/media-upload-toast';
import { VideoElement } from '@/components/ui/media-video-node';

// Intercept unsupported files before Plate creates an upload placeholder or removes an empty paragraph.
const FilterVideoPaste = createPlatePlugin({
  key: 'filter-video-paste',
  priority: 10000,
  handlers: {
    onPaste({editor, event}) {
      const files = event.clipboardData.files;
      const accepted = withoutVideoFiles(files);
      if (accepted === files) return;
      event.preventDefault();
      event.stopPropagation();
      if (accepted.length) editor.getTransforms(PlaceholderPlugin).insert.media(accepted, {nextBlock:false});
      return true;
    },
  },
});

export const MediaKit = [
  FilterVideoPaste,
  ImagePlugin.configure({
    options: { disableUploadInsert: true },
    render: { afterEditable: MediaPreviewDialog, node: ImageElement },
  }),
  MediaEmbedPlugin.withComponent(MediaEmbedElement),
  // Only the stored node type remains for opening and saving older files.
  createPlatePlugin({key:KEYS.video, node:{isElement:true, isVoid:true, component:VideoElement}}),
  AudioPlugin.withComponent(AudioElement),
  FilePlugin.withComponent(FileElement),
  PlaceholderPlugin.configure({
    options: { disableEmptyPlaceholder: true },
    render: { afterEditable: MediaUploadToast, node: PlaceholderElement },
  }),
  CaptionPlugin.configure({
    options: {
      query: {
        allow: [KEYS.img, KEYS.video, KEYS.audio, KEYS.file, KEYS.mediaEmbed],
      },
    },
  }),
];
