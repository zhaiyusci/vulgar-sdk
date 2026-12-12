'use client';

import {withoutVideoFiles} from '@/video-media';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';

import { DndPlugin } from '@platejs/dnd';
import { PlaceholderPlugin } from '@platejs/media/react';


export const DndKit = [
  DndPlugin.configure({
    options: {
      enableScroller: true,
      onDropFiles: ({ dragItem, editor, target }) => {
        const files = withoutVideoFiles(dragItem.files);
        if (!files.length) return;
        editor
          .getTransforms(PlaceholderPlugin)
          .insert.media(files, { at: target, nextBlock: false });
      },
    },
    render: {
      aboveSlate: ({ children }) => (
        <DndProvider backend={HTML5Backend}>{children}</DndProvider>
      ),
    },
  }),
];
