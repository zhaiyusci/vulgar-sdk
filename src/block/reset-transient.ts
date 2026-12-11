// SPDX-License-Identifier: GPL-3.0-or-later

/** Release the outgoing block's UI before Slate replaces its document. */
export function resetTransientUi():void {
  // Radix popovers and the editor's menus listen for Escape at document level.
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  for(const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[open]')){
    dialog.dispatchEvent(new Event('cancel',{cancelable:true}));
    if(dialog.open)dialog.close();
    const source=dialog.querySelector<HTMLTextAreaElement>('#formulaSourceInput');
    if(source)source.value='';
  }

  // Closing a native dialog can synchronously restore its trigger's focus.
  // Blur before the switch so a local point-size draft cannot reach the next block.
  if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
  document.getSelection()?.removeAllRanges();
  for(const area of document.querySelectorAll<HTMLElement>('#blockViewport,#editorSidebarContent')){
    area.scrollTop=0;
    area.scrollLeft=0;
  }
}
