// SPDX-License-Identifier: GPL-3.0-or-later
/** A one-device-pixel hairline measures the browser's layout scale. Screen
 * emulation, page zoom and host DPI do not always agree with devicePixelRatio.
 * Lay out at a fixed density, then undo it in the paint transform. */
const units=new WeakMap<Document,{ratio:number;unit:number}>();
export function paperUnit(doc:Document):number{
  const ratio=doc.defaultView?.devicePixelRatio||1;
  const previous=units.get(doc);
  if(previous?.ratio===ratio)return previous.unit;
  const probe=doc.createElement('span');
  probe.style.cssText='position:absolute;top:0;left:0;width:0;height:0;box-sizing:content-box;border-left:.01px solid transparent;pointer-events:none';
  doc.body.append(probe);
  const width=probe.getBoundingClientRect().width;
  probe.remove();
  const unit=width>0?width:1;
  units.set(doc,{ratio,unit});
  return unit;
}

export function installPaperScale(doc:Document){
  const view=doc.defaultView!;
  let query:MediaQueryList|undefined;
  const update=()=>{
    const unit=String(paperUnit(doc)),style=doc.documentElement.style;
    if(style.getPropertyValue('--vn-paper-unit')!==unit)style.setProperty('--vn-paper-unit',unit);
    query?.removeEventListener('change',update);
    query=view.matchMedia?.('(resolution: '+view.devicePixelRatio+'dppx)');
    query?.addEventListener('change',update,{once:true});
  };
  update();
  view.addEventListener('resize',update);
  return ()=>{
    query?.removeEventListener('change',update);
    view.removeEventListener('resize',update);
    doc.documentElement.style.removeProperty('--vn-paper-unit');
  };
}
