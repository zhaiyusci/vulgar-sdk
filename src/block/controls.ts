// SPDX-License-Identifier: GPL-3.0-or-later
import {availableMathFonts,mathFontOrDefault} from '../document-typography';
import {hostFeatures} from '../host-features';
import {locale} from '../i18n';
import {parseStyle,type BlockStyle} from './style';

export function installControls() {
  const tr=(en:string,zh:string)=>locale==='zh-CN'?zh:en;
  const panel=document.createElement('section');
  panel.id='officeBlockPanel';
  const field=(id:string,label:string,min:number,max:number,step=0.5,unit='pt')=>
    `<label>${label}<input id="${id}" type="number" min="${min}" max="${max}" step="${step}" required>${unit}</label>`;
  panel.innerHTML=`
    <div class="block-controls">
      ${field('blockWidth',tr('Width','排版宽度'),30,2000)}
      ${field('blockPadding',tr('Padding','留白'),0,144)}
      ${field('blockLeading',tr('Line spacing','行距'),0.5,4,0.05,'')}
    </div>
    <div class="block-controls">
      <label>${tr('Text font','正文字体')}<input id="bodyFont" list="bodyFonts" placeholder="${tr('System font','系统默认')}"><datalist id="bodyFonts"></datalist></label>
      ${field('blockSize',tr('Font size','字号'),1,200)}
      <label>${tr('Math font','公式字体')}<select id="mathFont"></select></label>
      <button type="button" id="followTextSize" hidden></button>
    </div>
    <div class="block-controls">
      <label>${tr('Default text','默认文字色')}<input id="blockColor" type="color"></label>
      <label><input id="blockFillEnabled" type="checkbox">${tr('Fill','块背景')}<input id="blockFill" type="color"></label>
      <label>${tr('Border','边框')}<input id="blockBorder" type="color"></label>
      ${field('blockBorderWidth',tr('Weight','线宽'),0,24)}
      <span id="blockStatus" role="status"></span>
    </div>
    <div class="block-actions">
      <button id="blockInline">${tr('Inline formula','插入行内公式')}</button>
      <button id="blockDisplay">${tr('Display formula','插入独立公式')}</button>
      <select id="blockMultilineKind" aria-label="${tr('Formula layout','多行公式布局')}">
        <option value="formula-align">${tr('Aligned','对齐多行')}</option>
        <option value="formula-gather">${tr('Centered','居中多行')}</option>
        <option value="formula-multline">${tr('Wrapped','长公式折行')}</option>
      </select><button id="blockMultiline">${tr('Insert multiline','插入多行公式')}</button>
      <output id="blockDimensions"></output>
    </div>`;
  document.body.prepend(panel);
  const get=(id:string)=>document.getElementById(id) as HTMLInputElement;
  const zoom=document.getElementById('documentZoomDock')!;
  zoom.prepend(get('blockDimensions'));
  const fontPicker=get('mathFont');
  for(const [value,name] of Object.entries(availableMathFonts))fontPicker.append(new Option(name,value));
  fontPicker.disabled=hostFeatures.mathFonts==='default';
  function setFontCatalog(fonts:readonly string[]){
    const names=new Set(fonts.filter(name=>typeof name==='string'&&name.trim()&&name.length<=200&&!/[\x00-\x1f"\\]/.test(name)));
    if(names.size)get('bodyFonts').replaceChildren(...Array.from(names,name=>new Option(name,name)));
  }
  setFontCatalog(['Arial','Calibri','Cambria','Georgia','Times New Roman','Microsoft YaHei','SimSun','SimHei','KaiTi']);
  get('bodyFont').title=tr('Separate fallback families with commas, e.g. Lato, SimHei.','用逗号分隔字体，按顺序回退，例如 Lato, SimHei。');
  get('blockWidth').title=tr('Width includes padding. Height follows the content.','排版宽度包含两侧留白。高度自动适应内容。');
  get('blockPadding').title=tr('Extra space on each side. Normal line spacing and blank paragraphs are preserved.','内容与外框之间额外的留白。设为零会保留正常行距和空段落。');
  get('blockColor').title=tr('Use the sidebar for selected text and formulas.','整块的默认文字颜色。选中的正文和公式可在右侧工具栏单独设置。');
  const fields={blockWidth:'layoutWidthPt',blockPadding:'paddingPt',blockLeading:'lineSpacing',
    blockColor:'color',blockSize:'fontSize',bodyFont:'bodyFont',mathFont:'mathFont',
    blockBorder:'borderColor',blockBorderWidth:'borderWidthPt'} as const;
  function update(s:BlockStyle){
    for(const [id,key] of Object.entries(fields))get(id).value=key==='mathFont'?mathFontOrDefault(s.mathFont):String(s[key]);
    get('blockFillEnabled').checked=!!s.fillColor;
    get('blockFill').value=s.fillColor||'#ffffff';
    const follow=get('followTextSize');
    follow.hidden=s.mathFontSize==null;
    follow.textContent=tr('Math '+s.mathFontSize+' pt · Match text size','公式 '+s.mathFontSize+' pt · 恢复随正文');
    status('');
  }
  function read(base:BlockStyle){
    const width=get('blockWidth');
    if(width.valueAsNumber!==base.layoutWidthPt&&(width.valueAsNumber<30||width.valueAsNumber>2000))
      throw Error(tr('Width must be between 30 and 2000 pt.','排版宽度应在 30 到 2000 pt 之间。'));
    const input:Record<string,unknown>={};
    for(const [id,key] of Object.entries(fields)){
      if(key==='mathFont'&&hostFeatures.mathFonts==='default')continue;
      const control=get(id);
      input[key]=control.type==='number'?control.valueAsNumber:control.value;
    }
    input.fillColor=get('blockFillEnabled').checked?get('blockFill').value:'';
    return parseStyle(input,base);
  }
  const status=(message:string)=>{get('blockStatus').textContent=message;};
  function dimensions(s:BlockStyle,height:number,automaticHeight:boolean){
    const out=get('blockDimensions');
    out.textContent=`${s.layoutWidthPt} × ${height} pt`;
    out.title=automaticHeight?tr('Width × automatic height','排版宽度 × 自动高度'):
      tr('Width × preview height','排版宽度 × 预览高度');
  }
  return {panel,update,read,dimensions,status,get,setFontCatalog};
}
