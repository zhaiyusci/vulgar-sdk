// Shared by the live editable block and the print frame used by Office.
export function paperViewScale(element:Element):number {
  return Number(element.closest<HTMLElement>('[data-office-paper-scale]')?.dataset.officePaperScale)||1;
}

// CHTML's internal scroll area includes font boxes which do not paint ink.
export function officeFlowHeight(main:HTMLElement):number {
  const box=main.getBoundingClientRect();let bottom=box.bottom;
  for(const element of main.querySelectorAll<HTMLElement>('mjx-math,img,svg')){
    if(element.closest('mjx-container')&&!element.matches('mjx-math'))continue;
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
