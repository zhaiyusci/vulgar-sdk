// SPDX-License-Identifier: GPL-3.0-or-later
import type {ApplicationEditor} from '../application-editor';
import {locale,t} from '../i18n';
import {normalizeMathSource} from '../tex-import';

/** Import is an explicit transaction; cancel and file selection never edit the block. */
export function installLatexImport({host,math}:Pick<ApplicationEditor,'host'|'math'>){
  const tr=(en:string,zh:string)=>locale==='zh-CN'?zh:en;
  const button=document.createElement('button');button.id='blockImportLatex';button.type='button';button.textContent=t('Import LaTeX');
  button.addEventListener('pointerdown',event=>event.preventDefault());
  const row=document.createElement('div');row.className='office-math-actions';row.append(button);
  document.getElementById('mathPanel')!.prepend(row);
  const dialog=document.createElement('dialog');dialog.id='blockLatexImport';dialog.className='office-latex-import';
  dialog.setAttribute('aria-labelledby','blockLatexImportTitle');
  dialog.innerHTML=`<h2 id="blockLatexImportTitle">${t('Import LaTeX')}</h2>
<label>${tr('Import mode','导入方式')} <select id="latexImportMode">
  <option value="display">${tr('Insert display formula','插入独立公式')}</option>
  <option value="inline">${t('Insert inline equation')}</option>
  <option value="replace">${tr('Replace current formula','替换当前公式')}</option>
</select></label>
<textarea id="latexImportSource" aria-label="${tr('LaTeX source','待导入的 LaTeX')}" spellcheck="false"></textarea>
<p id="latexImportError" role="status"></p><div class="office-import-actions">
  <button type="button" id="latexImportFile">${tr('Choose .tex file','选择 .tex 文件')}</button><span></span>
  <button type="button" id="latexImportCancel">${t('Cancel')}</button><button type="button" id="latexImportApply">${t('Import')}</button>
</div>`;
  document.body.append(dialog);
  const input=dialog.querySelector<HTMLTextAreaElement>('textarea')!,mode=dialog.querySelector<HTMLSelectElement>('select')!;
  input.placeholder=tr('Paste LaTeX with or without math delimiters.','粘贴公式源码，可包含 $…$、$$…$$、\\(…\\) 或 \\[…\\] 定界符');
  const error=dialog.querySelector<HTMLElement>('[role=status]')!,apply=dialog.querySelector<HTMLButtonElement>('#latexImportApply')!;
  const file=document.createElement('input');file.type='file';file.accept='.tex,.latex,.txt,text/plain';file.hidden=true;dialog.append(file);
  const limit=10*1024*1024;
  let epoch=0,target:HTMLElement|undefined;
  function reset(){++epoch;target=undefined;input.value='';file.value='';error.textContent='';if(dialog.open)dialog.close();}
  function changed(){apply.disabled=!input.value.trim();error.textContent='';}
  button.onclick=()=>{
    reset();
    target=Array.from(document.querySelectorAll<HTMLElement>('#plateMount .inline-formula')).find(el=>el.dataset.mathId===host.activeFormulaId);
    const replacement=mode.querySelector<HTMLOptionElement>('[value=replace]')!;replacement.disabled=!target;
    mode.value=target?'replace':'display';
    math.hooks.leave();changed();dialog.showModal();input.focus();
  };
  input.oninput=()=>{++epoch;changed();};
  dialog.querySelector<HTMLButtonElement>('#latexImportCancel')!.onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{if(!dialog.open)reset();});
  dialog.querySelector<HTMLButtonElement>('#latexImportFile')!.onclick=()=>file.click();
  file.onchange=()=>{
    const selected=file.files?.[0],version=++epoch;file.value='';if(!selected)return;
    void(async()=>{try{
      if(selected.size>limit)throw Error(tr('LaTeX files must be 10 MB or smaller.','LaTeX 文件不能超过 10 MB。'));
      const text=await selected.text();if(version!==epoch||!dialog.open)return;
      input.value=text;changed();input.focus();
    }catch(e){if(version===epoch&&dialog.open)error.textContent=(e as Error).message;}})();
  };
  apply.onclick=()=>{
    if(!input.value.trim())return;
    try{
      if(new TextEncoder().encode(input.value).length>limit)throw Error(tr('LaTeX source must be 10 MB or smaller.','LaTeX 源码不能超过 10 MB。'));
      const normalized=normalizeMathSource(input.value);
      if(!normalized)throw Error(tr('Check the opening and closing math delimiters.','公式定界符不匹配，请检查 $、$$、\\(\\) 或 \\[\\]。'));
      if(!normalized.source.trim())throw Error(tr('Enter a formula.','请输入公式源码。'));
      if(mode.value==='replace'){
        if(!target?.isConnected||host.getFormulaSource(target)===undefined)throw Error(tr('The formula changed. Reopen the import dialog.','当前公式已变化，请重新打开导入。'));
        host.replaceFormulaSource(target,normalized.source);
      }else{
        host.prepareTextInsertion();host.insertFormula(mode.value==='display',normalized.source);
      }
      dialog.close();
    }catch(e){error.textContent=(e as Error).message;}
  };
  return {reset,dispose(){reset();dialog.remove();row.remove();}};
}
