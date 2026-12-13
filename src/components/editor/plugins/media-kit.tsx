'use client';

import {createPlatePlugin} from 'platejs/react';
import {imageFiles} from '@/image-files';
import {LegacyMediaKit} from './legacy-media-kit';
import { CaptionPlugin } from '@platejs/caption/react';
import {
  ImagePlugin,
  PlaceholderPlugin,
} from '@platejs/media/react';
import { KEYS } from 'platejs';

import { ImageElement } from '@/components/ui/media-image-node';
import { PlaceholderElement } from '@/components/ui/media-placeholder-node';
import { MediaPreviewDialog } from '@/components/ui/media-preview-dialog';
import { MediaUploadToast } from '@/components/ui/media-upload-toast';

// Intercept unsupported files before Plate creates an upload placeholder or removes an empty paragraph.
const FilterImagePaste = createPlatePlugin({
  key: 'filter-image-paste',
  priority: 10000,
  handlers: {
    onPaste({editor, event}) {
      const files = event.clipboardData.files;
      const accepted = imageFiles(files);
      if (accepted === files) return;
      event.preventDefault();
      event.stopPropagation();
      if (accepted.length) editor.getTransforms(PlaceholderPlugin).insert.media(accepted, {nextBlock:false});
      return true;
    },
  },
});

export const MediaKit = [
  FilterImagePaste,
  ImagePlugin.configure({
    options: { disableUploadInsert: true },
    render: { afterEditable: MediaPreviewDialog, node: ImageElement },
  }),
  ...LegacyMediaKit,
  PlaceholderPlugin.configure({
    options: {
      disableEmptyPlaceholder: true,
      uploadConfig: {image:{mediaType:KEYS.img, minFileCount:1, maxFileCount:3, maxFileSize:'2MB'}},
    },
    render: { afterEditable: MediaUploadToast, node: PlaceholderElement },
  }),
  CaptionPlugin.configure({
    options: {
      query: {
        allow: [KEYS.img],
      },
    },
  }),
];
