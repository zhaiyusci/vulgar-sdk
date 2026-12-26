// SPDX-License-Identifier: GPL-3.0-or-later
import type {BlockStyle} from './style';
import type {HtmlExportOptions} from '../html-export';
import type {PaperLayout} from '../layout/capture';
import {readPaper} from '../layout/live';
import {paintPaper} from '../layout/paint';

/** A block has one layout, independent of the consumer and of preview zoom.
 * The caller checks document / style revisions before and after the capture. */
export function readBlockLayout(root:HTMLElement,style:BlockStyle,heightPt:number,content:HtmlExportOptions){
  return readPaper(root,{content,office:true,heightPt,widthPt:style.layoutWidthPt-2*style.paddingPt});
}

export function paintBlock(layout:PaperLayout,style:BlockStyle,options:{heightPt?:number;background?:'white'|'transparent'}={}){
  return paintPaper(layout,{marginPt:style.paddingPt,widthPt:style.layoutWidthPt,heightPt:options.heightPt,
    borderWidthPt:style.borderWidthPt,borderColor:style.borderColor,
    background:options.background==='transparent'?'':options.background??style.fillColor});
}
