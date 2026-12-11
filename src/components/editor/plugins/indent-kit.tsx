'use client';

import { IndentPlugin } from '@platejs/indent/react';
import { KEYS } from 'platejs';

export const IndentKit = [
  IndentPlugin.configure({
    inject: {
      nodeProps: {
        transformNodeValue: ({ element, getOptions, nodeValue }) => {
          const { offset = 24, unit = 'px' } = getOptions();
          // In a block the first level reserves the measured marker gutter.
          // Only deeper list levels add the paragraph indent.
          const isBlockList = element?.listStyleType &&
            typeof document !== 'undefined' && document.body?.dataset.embeddedEditor === 'block';
          const indent = isBlockList ? Math.max(0, Number(nodeValue) - 1) : Number(nodeValue);
          return indent * offset + unit;
        },
      },
      targetPlugins: [
        ...KEYS.heading,
        KEYS.p,
        KEYS.blockquote,
        KEYS.codeBlock,
        KEYS.toggle,
        KEYS.img,
      ],
    },
    options: {
      offset: 24,
    },
  }),
];
