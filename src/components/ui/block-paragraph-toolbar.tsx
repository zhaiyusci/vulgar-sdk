// SPDX-License-Identifier: GPL-3.0-or-later
// Content blocks use the reference editor's selection-aware controls,
// scoped to text and paragraph formatting instead of document authoring.
import * as React from 'react';
import {BaselineIcon,BoldIcon,ItalicIcon,PaintBucketIcon,StrikethroughIcon,UnderlineIcon} from 'lucide-react';
import {KEYS} from 'platejs';
import {UndoToolbarButton,RedoToolbarButton} from './history-toolbar-button';
import {FontSizeToolbarButton} from './font-size-toolbar-button';
import {MarkToolbarButton} from './mark-toolbar-button';
import {FontColorToolbarButton} from './font-color-toolbar-button';
import {AlignToolbarButton} from './align-toolbar-button';
import {NumberedListToolbarButton,BulletedListToolbarButton} from './list-toolbar-button';
import {IndentToolbarButton,OutdentToolbarButton} from './indent-toolbar-button';
import {LineHeightToolbarButton} from './line-height-toolbar-button';
import {LinkToolbarButton} from './link-toolbar-button';
import {DocumentTypeTools} from './document-type-tools';

export function BlockParagraphToolbar(){
  return <div className="office-prose-toolbar">
    <div className="office-prose-row"><UndoToolbarButton/><RedoToolbarButton/><FontSizeToolbarButton/><DocumentTypeTools readOnly/></div>
    <div className="office-prose-row">
      <MarkToolbarButton nodeType={KEYS.bold} tooltip="Bold (Ctrl+B)"><BoldIcon/></MarkToolbarButton>
      <MarkToolbarButton nodeType={KEYS.italic} tooltip="Italic (Ctrl+I)"><ItalicIcon/></MarkToolbarButton>
      <MarkToolbarButton nodeType={KEYS.underline} tooltip="Underline (Ctrl+U)"><UnderlineIcon/></MarkToolbarButton>
      <MarkToolbarButton nodeType={KEYS.strikethrough} tooltip="Strikethrough"><StrikethroughIcon/></MarkToolbarButton>
      <FontColorToolbarButton nodeType={KEYS.color}><BaselineIcon/></FontColorToolbarButton>
      <FontColorToolbarButton nodeType={KEYS.backgroundColor}><PaintBucketIcon/></FontColorToolbarButton>
    </div>
    <div className="office-prose-row"><AlignToolbarButton/><NumberedListToolbarButton/><BulletedListToolbarButton/><LinkToolbarButton/></div>
    <div className="office-prose-row"><LineHeightToolbarButton/><OutdentToolbarButton/><IndentToolbarButton/></div>
  </div>;
}
