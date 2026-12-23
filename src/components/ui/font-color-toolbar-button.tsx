// SPDX-License-Identifier: GPL-3.0-or-later
import * as React from 'react';
import {KEYS} from 'platejs';
import {useEditorRef, useEditorSelector} from 'platejs/react';
import {captureMathColors, colorDocumentVersion, colorVersion, subscribeColors} from '../../block/colors';
import {openColorPicker, type ColorHistory, type ColorPicker} from '../../color-picker';
import {t} from '../../i18n';
import {ToolbarButton} from './toolbar';

export function FontColorToolbarButton({children, nodeType}: {
  children: React.ReactNode;
  nodeType: string;
}) {
  const editor = useEditorRef();
  const selection = useEditorSelector(editor => editor.selection, []);
  const version = React.useSyncExternalStore(subscribeColors, colorVersion);
  const target = nodeType === KEYS.backgroundColor ? 'background' : 'text';
  const label = t(target === 'text' ? 'Text color' : 'Background color');
  const liveMath = captureMathColors();
  const available = liveMath ? liveMath.canApply(target) : !!selection;
  const pendingSelection = React.useRef<typeof editor.selection>(null);
  const history = React.useRef<ColorHistory>({text: [], background: []});
  const active = React.useRef<{picker: ColorPicker; valid(): boolean} | null>(null);
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => () => active.current?.picker.close(), []);
  React.useEffect(() => {
    const session = active.current;
    if (!session) return;
    if (session.valid()) session.picker.update();
    else session.picker.close();
  }, [version]);

  // Slate debounces selectionchange. Capture the highlighted DOM range before
  // the toolbar or a custom color field can take focus.
  function captureSelection() {
    const dom = window.getSelection();
    return dom?.rangeCount
      ? editor.api.toSlateRange(dom, {exactMatch: false, suppressThrow: true}) ?? editor.selection
      : editor.selection;
  }

  function toggle(event: React.MouseEvent<HTMLElement>) {
    const range = pendingSelection.current ?? captureSelection();
    pendingSelection.current = null;
    if (active.current) {
      active.current.picker.close(true);
      return;
    }
    const math = captureMathColors();
    if (!math && !range) return;
    const documentVersion = colorDocumentVersion();
    const valid = () => documentVersion === colorDocumentVersion() && (!math || math.valid());
    const current = math ? undefined : editor.api.mark(nodeType);
    const used = new Set<string>();
    if (!math) {
      for (const [node] of editor.api.nodes({at: [], mode: 'all', match: n => 'text' in n})) {
        const value = (node as Record<string, unknown>)[nodeType];
        if (typeof value === 'string') used.add(value);
      }
    }
    const picker = openColorPicker({
      anchor: event.currentTarget,
      container: document.body,
      target,
      keyboard: event.detail === 0,
      history: history.current,
      current: typeof current === 'string' ? current : undefined,
      used,
      canApply: () => valid() && (!math || math.canApply(target)),
      canReset: () => !math || math.canReset(target),
      apply(color) {
        if (math) math.apply(color, target);
        else if (range) {
          editor.tf.select(range);
          if (color) editor.tf.addMarks({[nodeType]: color});
          else editor.tf.removeMarks(nodeType);
        }
      },
      onClose(restoreFocus) {
        active.current = null;
        setOpen(false);
        if (restoreFocus && valid()) {
          if (math) math.focus();
          else editor.tf.focus();
        }
      },
    });
    active.current = {picker, valid};
    setOpen(true);
  }

  return (
    <ToolbarButton
      data-office-colors="trigger" data-office-color-target={target}
      aria-label={label} aria-haspopup="dialog" aria-expanded={open}
      tooltip={available ? label : t('Select prose or part of a formula first')}
      disabled={!available} pressed={open}
      onPointerDown={event => {
        pendingSelection.current = captureSelection();
        event.preventDefault();
      }}
      onClick={toggle}
    >{children}</ToolbarButton>
  );
}
