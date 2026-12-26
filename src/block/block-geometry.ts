// Shared by the live editable block and the print frame used by Office.
export function paperViewScale(element:Element):number {
  const office=element.closest<HTMLElement>('[data-office-paper-scale]');
  if(office)return Number(office.dataset.officePaperScale)||1;
  // The offscreen block renderer has no zoom dock or transformed paper.
  if(element.ownerDocument?.body?.dataset.embeddedEditor==='block')return 1;
  return Number(element.closest<HTMLElement>('[data-editor-zoom]')?.dataset.editorZoom)/100||1;
}

// Count the outer viewport of each formula once, plus any visible overhang.
export function officeFlowHeight(main:HTMLElement):number {
  const surface=main.querySelector('.document-zoom-surface')??main;
  const box=main.getBoundingClientRect();let bottom=surface.getBoundingClientRect().bottom;
  for(const element of main.querySelectorAll<HTMLElement>('img,svg')){
    if(element.closest('mjx-container')&&!element.matches('mjx-container > svg'))continue;
    const bounds=element.getBoundingClientRect();if(bounds.width&&bounds.height)bottom=Math.max(bottom,bounds.bottom);
  }
  const walker=main.ownerDocument.createTreeWalker(main,NodeFilter.SHOW_TEXT);
  for(let node=walker.nextNode();node;node=walker.nextNode()){
    if(!node.textContent?.trim()||node.parentElement?.closest('mjx-container,style,script,[data-slate-zero-width],[data-slate-spacer]'))continue;
    const range=main.ownerDocument.createRange();range.selectNodeContents(node);
    for(const rect of range.getClientRects())if(rect.width&&rect.height)bottom=Math.max(bottom,rect.bottom);
  }
  // Undo the paint transform before converting to points. Drop insignificant
  // viewport float error so a value at a point boundary rounds consistently.
  const height=(bottom-box.top)/paperViewScale(main);
  return Math.max(1,Math.round(height*10000)/10000);
}
export function officeContentHeightPt(main:HTMLElement):number {
  return Math.max(1,Math.ceil(officeFlowHeight(main)*72/96)+1);
}

/** The live sheet, exported HTML and vector frame share one measurement. */
export function blockDimensions(main:HTMLElement, widthPt:number, paddingPt:number){
  const contentHeightPt=officeContentHeightPt(main);
  return {widthPt,contentHeightPt,heightPt:contentHeightPt+2*paddingPt};
}
