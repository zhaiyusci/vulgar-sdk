'use client';

import {
  isOrderedList,
} from '@platejs/list';
import { ListPlugin } from '@platejs/list/react';
import { KEYS, PathApi } from 'platejs';

import { IndentKit } from '@/components/editor/plugins/indent-kit';
import { BlockList } from '@/components/ui/block-list';

export const ListKit = [
  ...IndentKit,
  ListPlugin.configure({
    inject: {
      nodeProps: {
        nodeKey: KEYS.listType,
        query: ({ nodeProps }) => {
          const element = nodeProps.element;

          return !!element?.listStyleType && !isOrderedList(element);
        },
        transformProps: ({ props }) => ({
          ...props,
          role: 'listitem',
          style: {
            ...props.style,
            display: 'list-item',
          },
        }),
      },
      targetPlugins: [
        ...KEYS.heading,
        KEYS.p,
        KEYS.blockquote,
        KEYS.codeBlock,
        KEYS.img,
      ],
    },
    render: {
      belowNodes: BlockList,
    },
  }).overrideEditor(({editor,tf:{insertBreak}})=>({
    transforms:{
      insertBreak(){
        const previous=editor.api.block();
        if(previous?.[0].listStyleType!=='todo')return insertBreak();
        editor.tf.withoutNormalizing(()=>{
          insertBreak();
          const current=editor.api.block();
          if(current?.[0].listStyleType==='todo'&&!PathApi.equals(current[1],previous[1])){
            editor.tf.setNodes({listStyleType:'disc',checked:undefined},{at:current[1]});
          }
        });
      },
    },
  })),
];
