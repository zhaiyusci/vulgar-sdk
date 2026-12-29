import {t,locale,mathLabel,mathRegionLabel} from './i18n';
import {copyInlineMath,currentFormula,recordFormula} from './layout/math-result';
import {selectMathFont} from './mathjax-document-font';
import {texDefinitions,type TexDefinitions} from './mathjax-definitions';
import {isChemical,markNumberDigits,placeholderTex,structuredTex} from './structured-tex';
import {formulaTypesetSource} from './formula-typeset-source';
import {mathFontOrDefault} from './document-typography';
import {registerBlockMathColors} from './block/colors';
import {fontPresentation} from './font-diagnostics';
import {preferredMathCommand} from './letter-variants';
import type {MathDocumentAdapter,MathEditor,MathEditorHooks,MathEditorOptions,MathFormulaEntry,MathSourceEditorContext,RenderedFormula} from './math-editor';
import {EditorModel, structureTex, catalog, symbols, type MathNode, type Region, type CommandCandidate} from './editor-model';
import {normalizeMathSource} from './tex-import';
import {convertMath,convertTypedColorCommand} from './tex-convert';
import {mathClipboard} from './math-clipboard';
import {standaloneMathEnvironmentBounds} from './tex-display-environment';
import {equationNumbering} from './math-equation-numbering';
import {formulaLayouts} from './formula-layouts';
import {equationNumberingEnabled} from './host-features';
import {createMathColorControl} from './math-color-control';
const palette=[...catalog,...symbols];
let instanceNumber=0;
/** Mount explicit elements. Importing this module does not access or create DOM. */
export function createMathEditor(options:MathEditorOptions):MathEditor {
  const elements=options.elements,document=elements.preview.ownerDocument,window=document.defaultView!;
  const blockEditor=document.body.dataset.embeddedEditor==='block';
  const literalSource=blockEditor||options.literalSource===true;
  const {HTMLElement,HTMLTextAreaElement,HTMLSelectElement,Node,Element}=window;
  function eventElement(event:Event):Element {
    const target=event.target;
    if(target instanceof Element)return target;
    if(target instanceof Node&&target.parentElement)return target.parentElement;
    return document.documentElement;
  }
  const overlayRoot=elements.overlayRoot??document.body;
  const instance=++instanceNumber;
  const idFor=(id:string)=>document.getElementById(id)?id+'-'+instance:id;
  const formulaId=elements.formula.id&&document.getElementById(elements.formula.id)===elements.formula?elements.formula.id:idFor('formula');
  const events=new window.AbortController();
  let disposed=false,frame:number|undefined,activeStage:HTMLElement|undefined;
  const ownedBoardNodes:HTMLElement[]=[];
  function listen<K extends keyof HTMLElementEventMap>(target:HTMLElement,type:K,listener:(event:HTMLElementEventMap[K])=>unknown,options?:boolean|AddEventListenerOptions):void;
  function listen<K extends keyof DocumentEventMap>(target:Document,type:K,listener:(event:DocumentEventMap[K])=>unknown,options?:boolean|AddEventListenerOptions):void;
  function listen<K extends keyof WindowEventMap>(target:Window,type:K,listener:(event:WindowEventMap[K])=>unknown,options?:boolean|AddEventListenerOptions):void;
  function listen(target:EventTarget,type:string,listener:EventListener,options?:boolean|AddEventListenerOptions):void;
  function listen(target:EventTarget,type:string,listener:EventListener,options?:boolean|AddEventListenerOptions):void {
    target.addEventListener(type,listener,{...(typeof options==='boolean'?{capture:options}:options),signal:events.signal});
  }
  let model=options.initialModel??new EditorModel(),editing=false,composing=false,sessionStart:string|null=null;
  try{const saved=options.draft?.read();if(saved)model.restore(saved);}catch{/* A failed optional draft must not prevent mounting. */}
  const initialModel=model;
  let revision = 0, rendering:Promise<void>|undefined, scheduled = false;
  let lastRenderFailure:unknown;
  let equationNumberOffset:number|null=null;
  type Environment={before:TexDefinitions;after:TexDefinitions};
  const renderedSources=new WeakMap<HTMLElement,Environment&{key:string;formula:RenderedFormula;count:number;sourceNode?:MathNode;requiresValidation:boolean}>();
  let formula = elements.formula;formula.id=formulaId;
  const preview = elements.preview;
  let flow:MathDocumentAdapter|undefined;
  let colorControl:ReturnType<typeof createMathColorControl>|undefined;
  const input = elements.input, error = elements.error;
  const fontHint=document.createElement('p');
  fontHint.id=idFor('fontHint');fontHint.className='math-font-hint';fontHint.setAttribute('role','status');fontHint.setAttribute('aria-live','polite');
  error.after(fontHint);
  // Editing decorations never enter TeX: even a zero-width kern changes a
  // single-character base into an mrow and changes accent/script placement.
  const caret=document.createElement('span');caret.className='math-caret';caret.setAttribute('aria-hidden','true');caret.hidden=true;
  const decorated=new Set<Element>();
  const highlights=document.createElement('span');
  highlights.dataset.editorUi='';highlights.setAttribute('aria-hidden','true');
  // A band or underline outside the line box must never make the host
  // grow a vertical scrollbar and re-centre the equation. Allow wide rows.
  highlights.style.cssText='position:absolute;inset:0;pointer-events:none;overflow-y:clip';
  const commandMenu=document.createElement('div');
  commandMenu.id=idFor('commandMenu');commandMenu.className='command-menu';commandMenu.hidden=true;
  commandMenu.setAttribute('role','listbox');commandMenu.setAttribute('aria-label',t('LaTeX 命令候选'));overlayRoot.append(commandMenu);
  input.setAttribute('aria-controls',commandMenu.id);input.setAttribute('aria-autocomplete','list');
  let commandChoices:CommandCandidate[]=[],commandChoice=0,commandKey='',dismissedCommand='';
  function syncCommands(){
    const query=editing && !composing?model.commandQuery():null;
    const key=query?`${model.cursor.region}:${query.from}:${query.end}:${query.name}`:'';
    if(key!==commandKey){commandChoice=0;commandKey=key;dismissedCommand='';}
    commandChoices=query?model.commandCandidates().slice(0,80):[];
    commandMenu.hidden=!query || key===dismissedCommand;
    input.setAttribute('aria-expanded',String(!commandMenu.hidden));
    input.removeAttribute('aria-activedescendant');
    commandMenu.replaceChildren();
    if(commandMenu.hidden)return;
    if(!commandChoices.length){const empty=document.createElement('div');empty.className='command-empty';empty.textContent=t('没有匹配的命令');commandMenu.append(empty);}
    commandChoices.forEach((entry,i)=>{
      const option=document.createElement('div');option.id=commandMenu.id+`-option-${i}`;option.dataset.command=entry.name;
      option.setAttribute('role','option');option.setAttribute('aria-selected',String(i===commandChoice));
      const name=document.createElement('code');name.textContent='\\'+entry.name;
      const label=document.createElement('span');label.textContent=locale==='en'||entry.label===entry.name?t(entry.category):mathLabel(entry);
      option.append(name,label);commandMenu.append(option);
    });
    const selected=commandMenu.children[commandChoice] as HTMLElement;
    if(commandChoices.length){
      input.setAttribute('aria-activedescendant',selected.id);
      if(selected.offsetTop<commandMenu.scrollTop)commandMenu.scrollTop=selected.offsetTop;
      else if(selected.offsetTop+selected.offsetHeight>commandMenu.scrollTop+commandMenu.clientHeight)
        commandMenu.scrollTop=selected.offsetTop+selected.offsetHeight-commandMenu.clientHeight;
    }
    positionCommands();
  }
  function positionCommands(){
    if(commandMenu.hidden)return;
    if(caret.hidden)return;
    const rect=caret.getBoundingClientRect();
    commandMenu.style.left=Math.max(8,Math.min(rect.left,window.innerWidth-commandMenu.offsetWidth-8))+'px';
    commandMenu.style.top=Math.max(8,rect.bottom+8+commandMenu.offsetHeight>window.innerHeight?rect.top-commandMenu.offsetHeight-8:rect.bottom+8)+'px';
  }
  listen(commandMenu,'pointerdown',event=>event.preventDefault());
  listen(commandMenu,'click',event=>{
    if(flow?.readOnly||!editing){commandMenu.hidden=true;return;}
    const option=eventElement(event).closest<HTMLElement>('[data-command]');if(!option)return;
    model.commitCommand(true,option.dataset.command);inputEdit=null;input.focus({preventScroll:true});update();
  });
  listen(document,'scroll',positionCommands,true);
  const chemicalStates=new Map<MathNode,Environment&{source:string;valid:boolean}>();
  const needsValidation=(node:MathNode)=>isChemical(node)||node.type==='source-tex'||node.type==='case-text';
  function sourceAtCursor(editor:EditorModel){
    const node=editing&&editor===model?editor.parents.get(editor.cursor.region)?.node:undefined;
    return node&&needsValidation(node)?node:undefined;
  }
  function intrinsicMathLayout(editor:EditorModel):{name:string;numbered:boolean;count:number}|null {
    const layout=editor.formulaLayout()?.formula;
    if(layout){
      const node=editor.root.items[0] as MathNode;
      const body=layout.kind==='cases'?node.regions[1].items[0]:node;
      const count=layout.numbering==='none'?0:layout.numbering==='rows'&&typeof body!=='string'?(body?.rows??1):1;
      return {name:layout.environment,numbered:count>0,count};
    }
    if(editor.root.items.length!==1)return null;
    const node=editor.root.items[0];if(typeof node==='string')return null;
    if(node.type!=='source-tex')return null;
    const source=editing&&editor===model&&editor.cursor.region===node.regions[0].id?node.regions[0].items.join(''):chemicalStates.get(node)?.source??node.regions[0].items.join('');
    const bounds=standaloneMathEnvironmentBounds(source);if(!bounds)return null;
    return {name:bounds.name,numbered:bounds.numbered!==false,count:bounds.numbered===false?0:equationNumbering(source).count};
  }
  let dinish=false;
  function regionTex(root:Region,editor:EditorModel,active:boolean){
    return structuredTex(editor,{dinish,literalSource,blockEditor,chemicalStates,editing:active},root);
  }
  // Awaiting consecutive MathJax promises can keep a single browser task
  // alive for seconds. Yield between complete formulas so the browser can
  // dispatch input and present the partially typeset document. Single-formula
  // edits and cache hits do not need another turn of the event loop.
  let lastInput=-Infinity;
  const noteInput=()=>{lastInput=performance.now();};
  for(const type of ['keydown','input','pointerdown','wheel'])listen(document,type,noteInput,{capture:true,passive:true});
  function documentWorkSlice(passStart:number){
    const {scheduling}=window.navigator as Navigator&{
      scheduling?:{isInputPending(options:{includeContinuous:boolean}):boolean};
    };
    // Use shorter slices on browsers without a pending-input signal.
    const budget=scheduling?.isInputPending?32:8;
    let start:number|undefined;
    return ()=>{
      // A document sweep can still have just one cache miss, e.g. entering
      // a raw source field. Let the first changed expression paint immediately.
      // The initial layout and font measurements can spend this slice's
      // entire budget. Count them before starting a second expression.
      if(start===undefined){start=passStart;return;}
      const input=scheduling?.isInputPending?.({includeContinuous:true});
      // Leave time for the paint following a dispatched key, too.
      const now=performance.now(),interactive=now-lastInput<24;
      if(!input&&now-start<(interactive?6:budget))return;
      const resume=window.scheduler?.postTask
        ?window.scheduler.postTask(()=>{},{priority:input||interactive?'background':'user-visible'})
        :new Promise<void>(resolve=>window.setTimeout(resolve,0));
      return resume.then(()=>{start=performance.now();});
    };
  }
  async function validateChemistry(
    entries:MathFormulaEntry[]=[{element:formula,model}],definitions=texDefinitions(),
    rendered=revision,pause?:ReturnType<typeof documentWorkSlice>,
  ):Promise<void>{
    const live=new Set<MathNode>();
    let before:TexDefinitions=null;
    for(const {model:editor} of entries)for(const node of editor.nodes.values()){
      if(!needsValidation(node))continue;
      live.add(node);
      if(editing && editor===model && editor.cursor.region===node.regions[0].id)continue;
      const source=structureTex(node,r=>regionTex(r,editor,false));
      const cached=chemicalStates.get(node);
      if(cached?.source===source&&cached.before===before){
        if(cached.after!==before)definitions.restore(cached.after);
        before=cached.after;
        continue;
      }
      const resume=pause?.();
      if(resume){
        await resume;
        if(disposed||rendered!==revision)return;
        definitions.restore(before);
      }
      let valid=true;
      try {
        const output=await MathJax.tex2svgPromise(node.type==='case-text'?`\\textnormal{${node.regions[0].items.join('')}}`:source,{display:false});
        valid=!output.querySelector('[data-mml-node="merror"]');
      } catch {valid=false;}
      if(disposed)return;
      const after=definitions.capture(before);
      chemicalStates.set(node,{source,valid,before,after});
      before=after;
    }
    for(const id of chemicalStates.keys())if(!live.has(id))chemicalStates.delete(id);
  }
  function syncInput() {
    if (!editing || composing) return;
    const projection = model.projection(), {offset, anchor} = model.cursor;
    if (input.value !== projection) input.value = projection;
    const units = Array.from(projection);
    const toNative = (index:number) => units.slice(0, index).join('').length;
    const start = toNative(Math.min(offset, anchor)), end = toNative(Math.max(offset, anchor));
    const direction = offset < anchor ? 'backward' : 'forward';
    if (input.selectionStart !== start || input.selectionEnd !== end || (start !== end && input.selectionDirection !== direction)) input.setSelectionRange(start, end, direction);
    input.setAttribute('aria-label',t('Edit')+' '+mathRegionLabel(model.current.label));
  }
  // Follow the next committed edit, never a passive resize, zoom gesture,
  // export, or the provisional cursor used for pointer hit testing.
  let followCursor=false;
  function update(sync=true,scope:'formula'|'document'|'cursor'='formula',follow=scope==='formula') {
    if(disposed)return;
    followCursor=editing&&(followCursor||follow);
    colorControl?.update();
    syncCommands();
    try { options.draft?.write(model.snapshot()); } catch { /* Editing also works without storage. */ }
    if (sync) syncInput();
    if(!editing)decorateEditing();
    const pending=model.pendingFont?catalog.find(d=>d.type===model.pendingFont)?.command:null;
    elements.pendingFontHint.textContent=editing&&pending&&locale==='en'?`${pending}: applies to the next letter or digit. Use arrows or Backspace to cancel.`:editing&&pending?`\\${preferredMathCommand(pending.slice(1))}：仅作用于下一个字母或数字；方向键或 Backspace 取消。`:'';
    if(scope!=='cursor')flow?.syncMath(formula);
    const layout=elements.layout;
    const intrinsic=intrinsicMathLayout(model);
    layout.disabled=!formula.isConnected||!!intrinsic;layout.value=intrinsic||flow?.isDisplay(formula)?'display':'inline';
    layout.title=intrinsic?t('This environment defines its own display layout and numbering.'):'';
      if(defaultSource)defaultSource.button.disabled=!formula.isConnected||!!flow?.readOnly;
    if(scope==='cursor'&&editing){
      // A wrap has two caret positions at the same offset. Move the caret
      // synchronously, even when no new SVG will be needed.
      decorateEditing();positionInput();annotateFontWarnings();
      const drawing=renderedSources.get(formula);
      if(!scheduled&&!rendering&&drawing&&drawing.sourceNode===sourceAtCursor(model)&&currentFormula(formula)===drawing.formula)return;
    }
    scheduleRender(scope==='document'?undefined:formula);
  }
  // Keep the union until the paint succeeds. A second target, a remount,
  // or a width change during async MathJax work requires a document pass.
  let pendingTarget:HTMLElement|null|undefined;
  function scheduleRender(target?:HTMLElement){
    // Reuse measurements across a burst in one field while the initial
    // document pass is still in progress. A second target or a document
    // change invalidates the whole set as usual.
    if(inProgress){
      if(!target||inProgress.target&&inProgress.target!==target)inProgress=undefined;
      else inProgress.target=target;
    }
    pendingTarget=target&&(pendingTarget===undefined||pendingTarget===target)?target:null;
    revision++;
    if (!scheduled) {
      scheduled = true;
      frame=window.requestAnimationFrame(() => { frame=undefined;scheduled = false;if(!disposed&&pendingTarget!==undefined)void render(); });
    }
  }

  function annotateFontWarnings() {
    const warnings=model.fontWarnings();
    for(const warning of warnings){
      const item=formula.querySelector<HTMLElement>(`.item-${warning.region}-${warning.index}`);
      if(!item)continue;
      item.classList.add('font-warning');
      item.setAttribute('title',locale==='en'?'This command does not change this character’s style under the default unicode-math mapping. Input and export are preserved.':warning.message);
      item.setAttribute('aria-invalid','true');
    }
    const active=warnings.find(w=>w.region===model.cursor.region && (w.index===model.cursor.offset || w.index===model.cursor.offset-1));
    fontHint.textContent=locale==='en'?(warnings.length?'Some style commands do not change these characters under the default unicode-math mapping. Marked with a red underline; input and export are preserved.':''):active?.message || (warnings.length?`${warnings.length} 处数学样式命令未作用于字符（按 unicode-math 默认映射），已标红线；悬停可查看原因。输入不受影响。`:'');
  }
  // A soft wrap has two visual positions for the same model offset. Track
  // the clicked side only for this cursor, never in the saved expression.
  let trailingCursor:EditorModel['cursor']|undefined;
  // A macro can paint one argument twice (both orders of a derivative).
  // Preserve the clicked occurrence across redraws of that argument.
  let clickedCopy:{id:string;index:number}|undefined;
  function begin(id:string, offset:number, anchor = offset, trailing = false, target?:Element) {
    if(flow?.readOnly)return;
    model.pendingFont=undefined;
    if (!editing) sessionStart = model.snapshot();
    editing = true; model.setCursor(id, offset, anchor);
    trailingCursor=trailing?model.cursor:undefined;
    clickedCopy=undefined;
    if(target&&id!==model.root.id){
      const selector='.region-'+id,region=target.closest(selector);
      const index=region?[...formula.querySelectorAll(selector)].indexOf(region):-1;
      if(index>0)clickedCopy={id,index};
    }
    input.hidden = false; syncInput(); input.focus({preventScroll:true}); update(true,'cursor');
  }
  function finish(cancel = false) {
    closeVariantMenu();
    colorControl?.close();
    if (!editing) return;
    // A host-driven switch can hide the textarea before its native blur or
    // compositionend arrives. Commit to the old model before activating another.
    if (composing) { composing = false; if (!cancel) acceptInput(); }
    inputEdit = null;
    editing = false;
    model.pendingFont=undefined;
    if (cancel && sessionStart) { model.record(); model.restore(sessionStart); }
    sessionStart = null; input.hidden = true; update();
  }
  function insertStructure(type:string) {
    if(flow?.readOnly)return;
    if (composing) { composing = false; acceptInput(); }
    if (!editing && flow)flow.insertFormula();
    else if (!editing) begin(model.cursor.region, model.cursor.offset, model.cursor.anchor);
    if(palette.find(entry=>entry.type===type)?.atom)model.insertSymbol(type);else model.insertStructure(type);
    inputEdit = null;
    syncInput(); input.focus({preventScroll:true}); update();
  }
  listen(elements.toolbar,'pointerdown', event => {
    // Preserve the native selection and focus while the user clicks a tool.
    if (eventElement(event).closest<HTMLElement>('button')) event.preventDefault();
  });
  listen(elements.toolbar,'click', event => {
    const button = eventElement(event).closest<HTMLElement>('button[data-insert]');
    if (button?.dataset.insert) insertStructure(button.dataset.insert);
    const category = eventElement(event).closest<HTMLElement>('button[data-category]');
    if (category?.dataset.category) showCategory(category.dataset.category);
  });
  // Queue category changes with the first paint. Initializing a document
  // should not wait for hundreds of samples in unopened categories.
  let boardTypeset=Promise.resolve(),boardDirty=true;
  function typesetVisibleBoard():Promise<void> {
    if(!boardDirty)return boardTypeset;
    boardDirty=false;
    boardTypeset=boardTypeset.catch(()=>{}).then(async()=>{
      if(disposed)return;
      const samples=elements.toolbar.querySelectorAll<HTMLElement>('.structure-preview');
      const pending=Array.from(samples).filter(el=>!el.closest('[hidden]')&&!el.querySelector('mjx-container'));
      if(pending.length)await MathJax.typesetPromise(pending);
    });
    return boardTypeset;
  }
  function showCategory(name:string) {
    closeVariantMenu();
    elements.toolbar.querySelectorAll<HTMLElement>('[data-category]').forEach(button=>{
      button.setAttribute('aria-pressed',String(button.dataset.category===name));
    });
    elements.toolbar.querySelectorAll<HTMLElement>('.structure-group').forEach(panel=>{panel.hidden=panel.dataset.group!==name});
    boardDirty=true;
    if(window.ready)void typesetVisibleBoard().catch(err=>{if(!disposed)error.textContent=String(err);});
  }
  function buildBoard() {
    const board=elements.toolbar,nav=document.createElement('div');
    nav.className='structure-categories';nav.setAttribute('aria-label',t('结构分类'));board.append(nav);ownedBoardNodes.push(nav);
    const visible=palette.filter(entry=>entry.scope!=='formula'&&!entry.hidden&&!entry.legacy);
    const alphabets=['拉丁字母','希腊字母','数字'];
    const categoryOf=(entry:typeof visible[number])=>alphabets.includes(entry.category)?'字母与数字':entry.category;
    const categories=[...new Set(['字母与数字',...visible.filter(entry=>entry.category!=='文字').map(categoryOf)])];
    const categorySamples:Record<string,string>={
      '字母与数字':'a\\alpha',
      '分式与根式':'\\frac{a}{b}',
      '上下标':'x^{2}',
      '括号与定界符':'\\langle x\\rangle',
      '大型算符':'\\sum',
      '矩阵与多行':'\\left[\\begin{smallmatrix}a&b\\\\c&d\\end{smallmatrix}\\right]',
      '重音与修饰':'\\hat{a}',
      '标注与箭头':'\\overbrace{ab}',
      '运算符号':'+\\times',
      '物理记号':'\\lvert\\psi\\rangle',
      '化学与单位':'\\mathrm{H_2O}',
      '函数名称':'\\sin',
      '关系符号':'\\leq',
      '箭头符号':'\\rightarrow',
      '其他符号':'\\infty',
    };
    categories.forEach(category=>{
      const label=category==='矩阵与多行'?'Matrices and inner blocks':category;
      const tab=document.createElement('button');tab.type='button';tab.dataset.category=category;tab.title=t(label);tab.setAttribute('aria-label',t(label));tab.setAttribute('aria-pressed','false');
      const icon=document.createElement('span');icon.className='structure-preview category-preview';icon.setAttribute('aria-hidden','true');icon.textContent='\\('+categorySamples[category]+'\\)';tab.append(icon);nav.append(tab);
      const panel=document.createElement('div');panel.className='structure-group';panel.dataset.group=category;panel.setAttribute('role','group');panel.setAttribute('aria-label',t(label));
      const rows=new Map<string,HTMLElement>();
      if(category==='字母与数字')for(const name of alphabets){
        const row=document.createElement('div');row.className='alphabet-row';
        const label=document.createElement('span');label.className='alphabet-label';label.textContent=t(name);
        const keys=document.createElement('div');keys.className='alphabet-keys';keys.setAttribute('role','group');keys.setAttribute('aria-label',t(name));
        row.append(label,keys);panel.append(row);rows.set(name,keys);
      }
      visible.filter(entry=>categoryOf(entry)===category && (!entry.variantOf || entry.variantOf===entry.type)).forEach(entry=>{
        const card=document.createElement('button');card.dataset.insert=entry.type;card.className='structure-card';card.setAttribute('aria-label',t('Insert')+' '+mathLabel(entry));
        card.title=mathLabel(entry)+' · '+(entry.command?entry.command+' · ':'')+(entry.font?t('Apply this style to the selection, or type in this style'):(entry.labels||[]).map(mathRegionLabel).join(' / '));
        if(entry.letter)card.title=mathLabel(entry)+' · '+t('Insert this letter; right-click for available styles');
        const coverage=entry.font?fontPresentation(entry.command)?.coverage:undefined;
        if(coverage)card.title+=' · '+coverage;
        if(entry.operator)card.title=mathLabel(entry)+' · \\'+entry.operatorCommand+' · '+t('Insert the operator; use ^ / _ or right-click to add limits');
        if(entry.scope==='component'&&entry.rowEnvironment)card.title=mathLabel(entry)+' · '+t('Insert inside the current formula')+' · '+entry.command;
        if(entry.atom || entry.font || entry.category==='函数名称')card.classList.add('compact-card');
        if(entry.variantOf){card.title+=' · '+t('Right-click for variants');card.setAttribute('aria-haspopup','menu');card.setAttribute('aria-expanded','false');}
        const sample=entry.atom?entry.tex:entry.render(entry.previewArgs||entry.labels.map(()=>placeholderTex));
        const preview=document.createElement('span');preview.className='structure-preview';preview.setAttribute('aria-hidden','true');preview.textContent='\\(\\displaystyle '+sample+'\\)';
        const label=document.createElement('span');label.className='structure-label';label.textContent=mathLabel(entry);card.append(preview,label);
        if(entry.type==='chem-ce'||entry.type==='chem-pu'){
          card.classList.add('chemical-card');
          const command=document.createElement('code');command.textContent=entry.command+'{…}';card.append(command);
        }
        (rows.get(entry.category)??panel).append(card);
      });
      board.append(panel);ownedBoardNodes.push(panel);
    });
    const textButton=document.createElement('button');textButton.type='button';textButton.dataset.insert='text-normal';textButton.className='insert-text';textButton.textContent='Aa';textButton.title=t('Insert descriptive text')+' · \\textnormal{…}';textButton.setAttribute('aria-label',t('Insert descriptive text'));nav.append(textButton);
    const colorActions:Parameters<typeof createMathColorControl>[0]={
      mount:elements.panel.querySelector<HTMLElement>('.board-heading')??nav,panel:elements.panel,
      canApply:target=>editing&&!flow?.readOnly&&model.canSetColor(target),
      canReset:target=>model.canResetColor(target),
      apply:(color,target)=>{if(model.setColor(color,target)){inputEdit=null;update();}},
      focus:()=>{if(editing)input.focus({preventScroll:true});}
    };
    colorControl=blockEditor
      ? registerBlockMathColors({...colorActions,active:()=>editing,session:()=>model})
      : createMathColorControl(colorActions);
    colorControl.update();
    elements.structureCount.textContent=t('Right-click for variants · {count} categories',{count:categories.length});
    (elements.countLabels??[]).forEach(cell=>{cell.textContent=t('{count} presets; hover for exact syntax',{count:catalog.filter(entry=>entry.category===cell.dataset.countCategory).length});});
    showCategory(categories[0]);
  }
  const variantMenu = document.createElement('div');
  variantMenu.className='variant-menu';variantMenu.id=idFor('variantMenu');variantMenu.hidden=true;
  variantMenu.setAttribute('role','menu');overlayRoot.append(variantMenu);
  let variantTrigger:HTMLElement|null=null, variantNodeId:string|undefined, variantCellId:string|undefined;
  let variantLetter:{region:string;index:number}|null=null;
  interface SourceSession {owner:HTMLElement;editor:EditorModel;host:MathDocumentAdapter|undefined;context:MathSourceEditorContext}
  let sourceSession:SourceSession|undefined,sourceFocusAfterClose:SourceSession|undefined;
  const defaultSource=options.sourceEditor?undefined:createDefaultSourceEditor();
  function sourceOwnerIsCurrent(session:SourceSession):boolean {
    return !disposed&&!flow?.readOnly&&flow===session.host&&formula===session.owner&&model===session.editor&&session.owner.isConnected&&
      (!flow||flow.entries().some(entry=>entry.element===session.owner&&entry.model===session.editor));
  }
  function isSourceCurrent(session:SourceSession):boolean {return sourceSession===session&&sourceOwnerIsCurrent(session);}
  function resumeSourceOwner(session:SourceSession){
    if(!sourceOwnerIsCurrent(session))return;
    if(flow)flow.enter(session.owner,'end');else begin(model.root.id,model.root.items.length);
  }
  function closeSourceSession(session=sourceSession,restoreFocus=false){
    if(!session||sourceSession!==session)return;
    const resume=restoreFocus&&isSourceCurrent(session);
    sourceSession=undefined;
    // Browsers queue the dialog's close event. Resume there so late input/blur
    // events from its old hidden textarea cannot replay pre-conversion text.
    if(defaultSource?.dialog.open){sourceFocusAfterClose=resume?session:undefined;defaultSource.dialog.close();}
    else if(resume)resumeSourceOwner(session);
    options.sourceEditor?.close?.();
  }
  function applyFormulaSource(session:SourceSession,source:string):boolean {
    if(!isSourceCurrent(session))return false;
    // Commit any pending IME input before replacing the same formula. A hosted
    // editor may stay open while the user moves between source and visual math.
    finish();
    if(!isSourceCurrent(session))return false;
    if(flow?.replaceFormulaSource)flow.replaceFormulaSource(session.owner,source);
    else{const converted=convertMath(source).snapshot();model.record();model.restore(converted);}
    inputEdit=null;update();
    return true;
  }
  function openSource(owner=formula){
    if(disposed||flow?.readOnly||!owner.isConnected)return;
    if(flow&&!flow.entries().some(entry=>entry.element===owner))return;
    sourceFocusAfterClose=undefined;
    closeSourceSession();
    if(owner!==formula)flow?.enter(owner,'end');
    if(owner!==formula)return;
    finish();closeVariantMenu();flow?.syncMath();
    const context:MathSourceEditorContext={
      source:flow?.getFormulaSource?.(owner)??model.exportLatex(),
      apply:source=>applyFormulaSource(session,source),
      cancel:()=>closeSourceSession(session,true),
      isCurrent:()=>isSourceCurrent(session),
    };
    const session:SourceSession={owner,editor:model,host:flow,context};sourceSession=session;
    if(options.sourceEditor)options.sourceEditor.open(context);
    else if(defaultSource){defaultSource.input.value=context.source;defaultSource.dialog.showModal();defaultSource.input.focus();defaultSource.input.setSelectionRange(0,0);}
  }
  function createDefaultSourceEditor(){
    const dialog=document.createElement('dialog');dialog.id=idFor('formulaSourceDialog');dialog.className='document-unsaved-dialog formula-source-dialog';
    const title=document.createElement('h2');title.id=idFor('formulaSourceTitle');title.textContent=t('Edit LaTeX source');dialog.setAttribute('aria-labelledby',title.id);
    const help=document.createElement('p');help.textContent=t('Edit the existing source and convert it back to editable math. Unsupported fragments keep their source.');
    const source=document.createElement('textarea');source.id=idFor('formulaSourceInput');source.setAttribute('aria-label',t('LaTeX source'));source.spellcheck=false;
    const actions=document.createElement('div');actions.className='document-unsaved-actions';
    const cancel=document.createElement('button');cancel.type='button';cancel.textContent=t('Cancel');
    const apply=document.createElement('button');apply.type='button';apply.dataset.choice='save';apply.textContent=t('Apply and convert');
    actions.append(cancel,apply);dialog.append(title,help,source,actions);overlayRoot.append(dialog);
    listen(cancel,'click',()=>closeSourceSession(sourceSession,true));
    listen(dialog,'close',()=>{
      if(dialog.open)return;
      const resume=sourceFocusAfterClose;sourceFocusAfterClose=undefined;
      if(resume&&!sourceSession)resumeSourceOwner(resume);else closeSourceSession(sourceSession,true);
    });
    listen(apply,'click',()=>{const session=sourceSession;if(!session)return;if(session.context.apply(source.value))closeSourceSession(session,true);else closeSourceSession(session);});
    const button=document.createElement('button');button.id=idFor('formulaSourceButton');button.className='formula-source-button';button.type='button';button.textContent='LaTeX';button.title=t('Edit LaTeX source');button.setAttribute('aria-label',t('Edit LaTeX source'));
    (elements.layout.closest('.document-actions')??elements.panel).append(button);
    listen(button,'pointerdown',event=>event.preventDefault());listen(button,'click',()=>openSource());
    return {dialog,input:source,button};
  }
  function appendSourceMenu(owner:HTMLElement,x:number,y:number){
    if(variantMenu.hidden){variantMenu.replaceChildren();variantMenu.setAttribute('aria-label',t('Formula'));}
    const option=document.createElement('button');option.type='button';option.dataset.editFormulaSource=owner.dataset.mathId??'';option.textContent=options.sourceEditor?.label??t('Edit LaTeX source');option.setAttribute('role','menuitem');variantMenu.append(option);
    variantMenu.hidden=false;const rect=variantMenu.getBoundingClientRect();variantMenu.style.left=Math.max(8,Math.min(x,window.innerWidth-rect.width-8))+'px';variantMenu.style.top=Math.max(8,Math.min(y,window.innerHeight-rect.height-8))+'px';
  }
  function closeVariantMenu(restoreFocus=false){
    variantMenu.hidden=true;
    variantTrigger?.setAttribute('aria-expanded','false');
    if(restoreFocus){if(editing)input.focus({preventScroll:true});else variantTrigger?.focus({preventScroll:true});}
    variantTrigger=null;variantNodeId=undefined;variantCellId=undefined;
    variantLetter=null;
  }
  function openVariantMenu(button:HTMLElement,x:number,y:number,node:MathNode|null=null,cellRegionId?:string){
    const definition=node?palette.find(entry=>entry.type===node.type):null;
    const entries=palette.filter(entry=>entry.scope!=='formula' && !entry.hidden && !entry.legacy && entry.variantOf===(node?definition?.variantOf:button.dataset.insert) && entry.variantOf && !(node && entry.type==='matrix3'));
    if(!entries.length && !definition?.matrixEnvironment && !definition?.rowEnvironment && !definition?.operator)return;
    closeVariantMenu();variantTrigger=button;variantNodeId=node?.id;MathJax.typesetClear([variantMenu]);variantMenu.replaceChildren();
    variantMenu.setAttribute('aria-label',t('Formula variants'));
    if(node && definition?.operator){
      definition.scriptSlots!.forEach((slot,i)=>{
        const option=document.createElement('button');option.type='button';option.setAttribute('role','menuitem');
        option.dataset.scriptSlot=slot;option.textContent=t(node.regions.some(r=>r.slot===slot)?'Remove':'Add')+' '+t(definition.scriptLabels![i]);variantMenu.append(option);
      });
      if(entries.length){const divider=document.createElement('div');divider.setAttribute('role','separator');variantMenu.append(divider);}
    }
    if(node && (definition?.matrixEnvironment || definition?.rowEnvironment)){
      const matrix=Boolean(definition.matrixEnvironment);
      const cell=model.tableCell(node.id,cellRegionId)||model.tableCell(node.id)||model.tableCell(node.id,node.regions[0].id);
      if(!cell)return;
      variantCellId=node.regions[cell.index].id;
      const heading=document.createElement('div');heading.className='menu-heading';
      heading.textContent=t(matrix?'Matrix {rows} × {columns} · row {row}, column {column}':'{rows} rows · current row {row}',{rows:node.rows!,columns:node.columns!,row:cell.row+1,column:cell.column+1});variantMenu.append(heading);
      for(const [action,label] of [['rowBefore','在此行上方插入行'],['rowAfter','在此行下方插入行'],['columnBefore','在此列左侧插入列'],['columnAfter','在此列右侧插入列'],['deleteRow','删除此行'],['deleteColumn','删除此列']]){
        if(!matrix && action.toLowerCase().includes('column'))continue;
        const option=document.createElement('button');option.type='button';option.setAttribute('role','menuitem');
        option.dataset.matrixAction=action;option.textContent=t(label);
        option.disabled=(action==='deleteRow' && node.rows===1)||(action==='deleteColumn' && node.columns===1);
        if(option.disabled)option.title=t(matrix?'Keep at least one row and column':'Keep at least one row');
        variantMenu.append(option);
      }
      if(entries.length){const divider=document.createElement('div');divider.setAttribute('role','separator');variantMenu.append(divider);}
    }
    for(const entry of entries){
      const option=document.createElement('button');option.type='button';option.setAttribute('role','menuitem');
      option.dataset.variant=entry.type;
      const sample=(entry.atom?entry.tex:entry.render(entry.previewArgs||entry.labels.map(()=>placeholderTex)))!.trim();
      const glyph=document.createElement('span');glyph.className='variant-preview';glyph.setAttribute('aria-hidden','true');
      const command=document.createElement('code');command.textContent=(entry.equivalentTex??[entry.exportTex??sample.replaceAll(placeholderTex,'…')]).join(' = ');
      option.setAttribute('aria-label',command.textContent);option.title=command.textContent;option.classList.add('rendered-variant');
      option.append(glyph,command);
      // Render into this option only: a closed/reopened menu must not receive stale results.
      glyph.textContent='\\('+sample+'\\)';
      void MathJax.typesetPromise([glyph]).then(()=>{
        if(disposed||!option.isConnected)return;
        if(!variantMenu.hidden){
          const rect=variantMenu.getBoundingClientRect();
          variantMenu.style.left=Math.max(8,Math.min(x,window.innerWidth-rect.width-8))+'px';
          variantMenu.style.top=Math.max(8,Math.min(y,window.innerHeight-rect.height-8))+'px';
        }
      }).catch(()=>{if(!disposed){glyph.textContent='—';glyph.title=t('预览暂不可用');}});
      if(entry.font){const coverage=fontPresentation(entry.command)?.coverage;if(coverage)option.title+=' · '+coverage;}
      if(node){
        option.setAttribute('role','menuitemradio');option.setAttribute('aria-checked',String(entry.type===node.type || (!!entry.glyphKey&&entry.glyphKey===definition?.glyphKey) || (!!entry.tex&&entry.tex===definition?.tex) || (node.type==='matrix3' && entry.type==='matrix')));
        option.disabled=!!node.id&&!model.canSwitchVariant(node.id,entry.type);
        if(option.disabled){option.title=t('This variant cannot preserve the current contents.');}
      }
      variantMenu.append(option);
    }
    button.setAttribute('aria-expanded','true');variantMenu.hidden=false;
    const rect=variantMenu.getBoundingClientRect();
    variantMenu.style.left=Math.max(8,Math.min(x,window.innerWidth-rect.width-8))+'px';
    variantMenu.style.top=Math.max(8,Math.min(y,window.innerHeight-rect.height-8))+'px';
  }
  listen(elements.toolbar,'contextmenu',event=>{
    const button=eventElement(event).closest<HTMLElement>('button[data-insert]');if(!button?.hasAttribute('aria-haspopup'))return;
    event.preventDefault();openVariantMenu(button,event.clientX,event.clientY);
  });
  listen(elements.toolbar,'keydown',event=>{
    const button=eventElement(event).closest<HTMLElement>('button[aria-haspopup]');
    if(button && (event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10'))){
      event.preventDefault();const rect=button.getBoundingClientRect();openVariantMenu(button,rect.left,rect.bottom);
    }
  });
  listen(variantMenu,'pointerdown',event=>event.preventDefault());
  function appendLayoutMenu(owner:HTMLElement,x:number,y:number){
    if(!flow?.isDisplay(owner))return;
    const entry=flow.entries().find(entry=>entry.element===owner),layout=entry?.model.formulaLayout()?.formula;
    if(entry&&!layout&&intrinsicMathLayout(entry.model))return;
    if(!equationNumberingEnabled&&layout?.kind!=='align')return;
    if(variantMenu.hidden){MathJax.typesetClear([variantMenu]);variantMenu.replaceChildren();variantMenu.setAttribute('aria-label',t('Display'));}
    else {const divider=document.createElement('div');divider.setAttribute('role','separator');variantMenu.append(divider);}
    if(layout){
      const numbering=equationNumberingEnabled?layout.numbering:'none';
      const group=(label:string,field:'numbering'|'alignment',choices:readonly (readonly [string,string])[])=>{
        const heading=document.createElement('div');heading.className='menu-heading';heading.textContent=t(label);variantMenu.append(heading);
        for(const [value,label] of choices){
          const target=formulaLayouts.find(item=>item.kind===layout.kind&&item[field]===value&&
            (field==='numbering'?item.alignment===layout.alignment:item.numbering===numbering));
          if(!target)continue;
          const option=document.createElement('button');option.type='button';option.dataset.formulaVariant=target.type;
          option.dataset.formulaId=owner.dataset.mathId;option.textContent=t(label);option.setAttribute('role','menuitemradio');
          option.setAttribute('aria-checked',String(layout[field]===value));variantMenu.append(option);
        }
      };
      if(equationNumberingEnabled)group('Numbering','numbering',[['single','One number'],['rows','Number each row'],['subrows','Number subrows'],['none','Unnumbered']]);
      if(layout.kind==='align')group('Alignment','alignment',[['standard','Standard spacing'],['compact','Compact spacing'],['spread','Full width']]);
    }else for(const [value,label] of [['true','编号'],['false','不编号']]){
      const option=document.createElement('button');option.type='button';option.dataset.numbered=value;
      option.dataset.formulaId=owner.dataset.mathId;option.textContent=t(label);option.setAttribute('role','menuitemradio');
      option.setAttribute('aria-checked',String(flow.isNumbered(owner)===(value==='true')));variantMenu.append(option);
    }
    variantMenu.hidden=false;const rect=variantMenu.getBoundingClientRect();
    variantMenu.style.left=Math.max(8,Math.min(x,window.innerWidth-rect.width-8))+'px';
    variantMenu.style.top=Math.max(8,Math.min(y,window.innerHeight-rect.height-8))+'px';
  }
  listen(variantMenu,'click',event=>{
    if(flow?.readOnly){closeVariantMenu();return;}
    const source=eventElement(event).closest<HTMLButtonElement>('[data-edit-formula-source]');
    if(source){const owner=flow?.entries().find(e=>e.element.dataset.mathId===source.dataset.editFormulaSource)?.element??formula;openSource(owner);return;}
    const numbering=eventElement(event).closest<HTMLButtonElement>('[data-numbered]');
    if(numbering){const owner=flow?.entries().find(e=>e.element.dataset.mathId===numbering.dataset.formulaId)?.element;
      if(equationNumberingEnabled&&owner)flow?.setNumbered(owner,numbering.dataset.numbered==='true');closeVariantMenu();return;}
    const formulaVariant=eventElement(event).closest<HTMLButtonElement>('[data-formula-variant]');
    if(formulaVariant){
      const entry=flow?.entries().find(entry=>entry.element.dataset.mathId===formulaVariant.dataset.formulaId);
      const node=entry?.model.root.items[0];
      if(entry&&node&&typeof node!=='string'){
        entry.model.switchVariant(node.id,formulaVariant.dataset.formulaVariant!);
        flow?.syncMath();closeVariantMenu();inputEdit=null;update();
        if(editing)input.focus({preventScroll:true});
      }
      return;
    }
    const option=eventElement(event).closest<HTMLButtonElement>('[data-variant],[data-matrix-action],[data-script-slot]');if(!option)return;
    if(option.disabled)return;
    const nodeId=variantNodeId,cellId=variantCellId,letter=variantLetter;closeVariantMenu();
    if(letter && option.dataset.variant){model.switchLetter(letter.region,letter.index,option.dataset.variant);update();}
    else if(nodeId){
      if(option.dataset.scriptSlot){
        if(!editing)begin(model.cursor.region,model.cursor.offset,model.cursor.anchor);
        const slot=option.dataset.scriptSlot;
        if(slot==='lower'||slot==='upper'||slot==='leftLower'||slot==='leftUpper')model.toggleOperatorScript(nodeId,slot);
      }else if(option.dataset.matrixAction){
        if(!editing)begin(model.cursor.region,model.cursor.offset,model.cursor.anchor);
        if(cellId)model.editTable(nodeId,cellId,option.dataset.matrixAction);
      }else{
        if(!editing && option.dataset.variant==='nthroot')begin(model.cursor.region,model.cursor.offset,model.cursor.anchor);
        if(option.dataset.variant)model.switchVariant(nodeId,option.dataset.variant);
      }
      inputEdit=null;syncInput();
      if(editing)input.focus({preventScroll:true});update();
    }else if(option.dataset.variant)insertStructure(option.dataset.variant);
  });
  listen(document,'pointerdown',event=>{
    if(!variantMenu.hidden&&!variantMenu.contains(eventElement(event)))closeVariantMenu();
  },true);
  listen(document,'keydown',event=>{
    if(variantMenu.hidden)return;
    if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();closeVariantMenu(true);}
    else if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
      event.preventDefault();event.stopImmediatePropagation();
      const options=[...variantMenu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')],i=options.findIndex(option=>option===document.activeElement);
      const next=event.key==='Home'?0:event.key==='End'?options.length-1:(i+(event.key==='ArrowUp'?-1:1)+options.length)%options.length;
      options[next].focus({preventScroll:true});
    }else if(event.key==='Tab')closeVariantMenu();
  },true);
  listen(window,'resize',()=>closeVariantMenu());
  listen(document,'scroll',event=>{if(!variantMenu.contains(eventElement(event)))closeVariantMenu();},true);
  buildBoard();
  function decorateEditing(){
    for(const element of decorated)element.classList.remove('math-active-region','math-selected');
    decorated.clear();
    if(!editing||disposed){highlights.remove();caret.hidden=true;return;}
    for(const region of formula.querySelectorAll('.region-'+model.cursor.region)){
      region.classList.add('math-active-region');decorated.add(region);
    }
    const [start,end]=model.range;
    if(start===end)return;
    // A joined glyph can carry several offsets, and a wrapped item can
    // occur on multiple lines. Visit the matching glyphs just once.
    const prefix='item-'+model.cursor.region+'-';
    for(const item of formula.querySelectorAll(`[class*="${prefix}"]`)){
      if(![...item.classList].some(name=>{
        if(!name.startsWith(prefix))return false;
        const index=Number(name.slice(prefix.length));
        return start<=index&&index<end;
      }))continue;
      item.classList.add('math-selected');decorated.add(item);
    }
  }
  // Use one continuous band per visual line, including the spaces between
  // operators. A minus sign alone still gets a caret-height selection.
  function selectionBounds(selector:string){
    const rows=new Map<Element,{left:number;top:number;right:number;bottom:number;inset:number}>();
    for(const item of decorated){
      if(!item.classList.contains('math-selected'))continue;
      const row=item.closest(selector)??item,r=item.getBoundingClientRect();
      let range=rows.get(row);
      if(!range){
        const line=row instanceof window.SVGGraphicsElement?row.getScreenCTM():null;
        const em=line?1000*Math.hypot(line.a,line.b):0;
        range={left:r.left,right:r.right,top:line?line.f-.8*em:r.top,bottom:line?line.f+.2*em:r.bottom,inset:.04*em};
        rows.set(row,range);
      }
      range.left=Math.min(range.left,r.left);range.right=Math.max(range.right,r.right);
      // Leave a little leading above and below tall structures as well.
      range.top=Math.min(range.top,r.top-range.inset);range.bottom=Math.max(range.bottom,r.bottom+range.inset);
    }
    return [...rows.values()];
  }
  // Work in screen coordinates for the outer scrollport. A block scales
  // the entire paper, while a document scales only its content column.
  function revealCursor(x:number,baseline:number,em:number,box:DOMRect,scale:number,viewport:DOMRect){
    const view=blockEditor?preview.closest<HTMLElement>('#blockViewport')??preview:preview;
    const rect=view===preview?viewport:view.getBoundingClientRect();
    const horizontal=(left:number,width:number)=>{
      const pad=Math.min(width*.2,Math.max(8,em*.6));
      return x<left+pad?x-left-pad:Math.max(0,x-left-width+pad);
    };
    // Wide display math and standalone inline math can scroll inside
    // the paper. The textarea lives outside that inner scroller.
    const inner=formula.classList.contains('display-formula')?formula:flow?null:elements.content;
    if(inner&&inner.scrollWidth>inner.clientWidth){
      const bounds=inner===formula?box:inner.getBoundingClientRect();
      const unit=inner===formula?scale:inner.offsetWidth?bounds.width/inner.offsetWidth:1;
      const dx=horizontal(bounds.left+inner.clientLeft*unit,inner.clientWidth*unit);
      if(dx){
        const start=inner.scrollLeft;
        inner.scrollLeft+=dx/unit;
        x-=(inner.scrollLeft-start)*unit;
      }
    }
    const dx=horizontal(rect.left+view.clientLeft,view.clientWidth);
    const height=view.clientHeight,top=rect.top+view.clientTop;
    // The visible cursor extends 0.8 em above and 0.2 em below the baseline.
    const low=top+Math.min(.8*em,height*.8),high=top+height-Math.min(.2*em,height*.2);
    const dy=baseline<low?baseline-low:Math.max(0,baseline-high);
    if(Math.abs(dx)>=.5||Math.abs(dy)>=.5)view.scrollBy({left:dx,top:dy,behavior:'instant'});
    return x;
  }
  function positionInput(currentReady=false){
    if(disposed||!editing)return;
    if(!formula.isConnected){caret.hidden=true;return;}
    if(clickedCopy?.id!==model.cursor.region)clickedCopy=undefined;
    const find=(query:string)=>{
      if(!clickedCopy)return formula.querySelector<HTMLElement>(query);
      const copies=formula.querySelectorAll<HTMLElement>(query);
      return copies[clickedCopy.index]??copies.item(0);
    };
    let next=find(`.item-${model.cursor.region}-${model.cursor.offset}`);
    const previous=model.cursor.offset?find(`.item-${model.cursor.region}-${model.cursor.offset-1}`):null;
    // MathJax repeats the region wrapper on each line. Probe the baseline
    // of the fragment containing the insertion point, including at the end.
    const selector='.region-'+model.cursor.region;
    // End a forward selection at its last glyph, before any operator space.
    if(previous&&next&&(model.cursor.offset>model.cursor.anchor||
      (trailingCursor===model.cursor&&previous.closest(selector)!==next.closest(selector))))next=null;
    const region=(next??previous)?.closest<HTMLElement>(selector)??find(selector);
    if(!region){caret.hidden=true;return;}
    const empty=region.querySelector<HTMLElement>('.math-placeholder');
    const reference=next??previous??empty??region,rect=reference.getBoundingClientRect();
    const number=(value:string)=>Number.parseFloat(value)||0;
    const scaleOf=(style:CSSStyleDeclaration,rendered:number)=>{
      const width=number(style.width)+(style.boxSizing==='border-box'?0:number(style.paddingLeft)+number(style.paddingRight)+number(style.borderLeftWidth)+number(style.borderRightWidth));
      return width&&rendered?rendered/width:1;
    };
    const referenceStyle=window.getComputedStyle(reference);
    const padding=next?number(referenceStyle.paddingLeft):previous?-number(referenceStyle.paddingRight):0;
    const x=(next||!previous?rect.left:rect.right)+(padding?padding*scaleOf(referenceStyle,rect.width):0);
    // All SVG math regions use a local baseline of zero and a 1000-unit
    // em. The CTM includes scripts, fraction shifts, scrolling and zoom.
    const box=formula.getBoundingClientRect(),scale=scaleOf(window.getComputedStyle(formula),box.width);
    const matrix=region instanceof window.SVGGraphicsElement?region.getScreenCTM?.():null;
    if(!matrix){caret.hidden=true;return;}
    const baseline=matrix.f,em=1000*Math.hypot(matrix.a,matrix.b),fontSize=(em/scale)+'px';
    const left=(px:number)=>(px-box.left)/scale+formula.scrollLeft-formula.clientLeft;
    const top=(px:number)=>(px-box.top)/scale+formula.scrollTop-formula.clientTop;
    const selecting=model.cursor.offset!==model.cursor.anchor;
    const ranges=selecting?selectionBounds(selector):[...decorated]
      .filter(el=>!el.classList.contains('math-placeholder')).map(el=>el.getBoundingClientRect());
    const marks=ranges.map(r=>{
      const mark=document.createElement('span');
      // Chromium snaps CSS backgrounds before the paper transform. Keep
      // fractional edges in the transform so 1500% zoom preserves them.
      const w=(r.right-r.left)/scale,h=(r.bottom-r.top)/scale;
      const width=Math.max(1,Math.round(w)),height=Math.max(1,Math.round(h));
      mark.style.cssText=`width:${width}px;height:${height}px;transform:translate(${left(r.left)}px,${top(r.top)}px) scale(${w/width},${h/height})`;
      mark.dataset.mathHighlight=selecting?'selection':'region';
      return mark;
    });
    // The input and caret share a screen point. Read all coordinates before
    // writing the overlay, so placing the IME does not force a second layout.
    const viewport=preview.getBoundingClientRect(),zoom=blockEditor?(Number(preview.dataset.officePaperScale)||1):1;
    const caretLeft=left(x),caretTop=top(baseline);
    const originX=viewport.left+(preview.clientLeft-preview.scrollLeft)*zoom;
    const inputTop=(baseline-viewport.top)/zoom-preview.clientTop+preview.scrollTop;
    let screenX=x;
    if(followCursor&&(currentReady||pendingTarget===undefined)){
      followCursor=false;
      if(document.activeElement===input)screenX=revealCursor(x,baseline,em,box,scale,viewport);
    }
    const inputLeft=(screenX-originX)/zoom;
    highlights.replaceChildren(...marks);
    if(highlights.parentElement!==formula)formula.prepend(highlights);
    caret.style.translate=caretLeft+'px '+caretTop+'px';
    caret.style.fontSize=fontSize;caret.hidden=false;
    if(caret.parentElement!==formula)formula.append(caret);
    input.style.left=inputLeft+'px';
    input.style.top=inputTop+'px';
    positionCommands();
  }
  function render():Promise<void> {
    if (disposed||!window.ready) return Promise.resolve();
    // Exports share the in-flight repaint rather than snapshotting stale math.
    return rendering??=renderCurrent().finally(()=>{rendering=undefined;});
  }
  function formulaWidth(element:HTMLElement):number{
    // Read the containing line's content width in unzoomed CSS pixels.
    // The editor surface also includes page gutters, list markers and padding.
    for(let parent=element.parentElement;parent;parent=parent.parentElement){
      const style=window.getComputedStyle(parent);
      if(style.display!=='inline'&&style.display!=='contents'){
        let width=parseFloat(style.width);
        if(style.boxSizing==='border-box'){
          width-=parseFloat(style.paddingLeft)+parseFloat(style.paddingRight)+
            parseFloat(style.borderLeftWidth)+parseFloat(style.borderRightWidth);
        }
        if(width>0)return width;
      }
      if(parent===elements.content)break;
    }
    return elements.content.clientWidth;
  }
  function measureEntry({element,model}:MathFormulaEntry){
    const style=window.getComputedStyle(element);
    return {element,model,width:formulaWidth(element),fontFamily:style.fontFamily,fontSize:style.fontSize,label:element.dataset.texLabel};
  }
  type MeasuredEntry=ReturnType<typeof measureEntry>;
  let inProgress:{typography:string;entries:MeasuredEntry[];target?:HTMLElement}|undefined;
  let completed:{revision:number;typography:string;entries:MeasuredEntry[];byModel:Map<EditorModel,MeasuredEntry>}|undefined;
  function sameMetrics(a:MeasuredEntry,b:MeasuredEntry){
    return a.width===b.width&&a.fontFamily===b.fontFamily&&a.fontSize===b.fontSize&&a.label===b.label;
  }
  function measuredEntries(typography:string){
    const prior=inProgress;
    if(prior?.target===formula&&formula.isConnected&&prior.typography===typography){
      const item=prior.entries.find(entry=>entry.model===model&&entry.element===formula);
      if(item&&sameMetrics(item,measureEntry(item)))return prior.entries;
    }
    const entries=(flow?.entries()??[{element:formula,model}]).map(measureEntry);
    inProgress=entries.length>1?{typography,entries}:undefined;
    return entries;
  }
  function moveDrawing(owner:HTMLElement,element:HTMLElement){
    const cached=renderedSources.get(owner);
    if(!cached||owner.isConnected||element.hasChildNodes()||currentFormula(owner)!==cached.formula)return false;
    element.append(owner.querySelector('mjx-container')!);
    element.toggleAttribute('data-math-scroll',owner.hasAttribute('data-math-scroll'));
    renderedSources.set(element,cached);
    return true;
  }
  function remount(element:HTMLElement,editor:EditorModel){
    if(!completed||disposed||rendering||scheduled||editing&&editor===model)return false;
    const prior=completed.byModel.get(editor);
    if(!prior||prior.element.isConnected)return false;
    const next=measureEntry({element,model:editor});
    if(!sameMetrics(next,prior)||prior.element.dataset.display!==element.dataset.display||
       prior.element.dataset.numbered!==element.dataset.numbered||!moveDrawing(prior.element,element))return false;
    prior.element=element;
    return true;
  }
  function localDrawing(typography:string){
    if(!completed||completed.typography!==typography||pendingTarget!==formula||!formula.isConnected)return;
    const cached=renderedSources.get(formula);
    // Raw TeX can change later definitions. While the caret stays in a
    // source field its characters are rendered literally. Validate on
    // entry/exit and whenever another executable fragment is present.
    const sourceNode=sourceAtCursor(model);
    if(!cached||cached.before!==cached.after||cached.requiresValidation||
      cached.sourceNode!==sourceNode||currentFormula(formula)!==cached.formula)return;
    for(const node of model.nodes.values())if(node!==sourceNode&&needsValidation(node))return;
    const prior=completed.byModel.get(model);
    if(prior?.element!==formula)return;
    const entry=measureEntry({element:formula,model});
    if(sameMetrics(prior,entry))return {entry,cached};
  }
  async function renderCurrent() {
    let stage:HTMLDivElement|undefined;
    try {
      lastRenderFailure=undefined;
      // ES modules can finish loading after MathJax's initial page scan.
      await typesetVisibleBoard();if(disposed)return;
      let rendered;
      do {
        rendered = revision;
        const passStart=performance.now();
        const surface=elements.content.closest<HTMLElement>('.document-zoom-surface');
        const font=mathFontOrDefault(surface?.dataset.mathFont??elements.content.dataset.mathFont??document.documentElement.dataset.mathFont);
        await selectMathFont(font,document);
        if(dinish!==(font==='mathjax-dinish'))chemicalStates.clear();
        dinish=font==='mathjax-dinish';
        if(rendered!==revision)continue;
        const typographyKey=JSON.stringify([surface?.dataset.typeSizes,font,surface?.style.getPropertyValue('--vn-body-font'),equationNumberOffset]);
        const local=localDrawing(typographyKey);
        const entries=local?[local.entry]:measuredEntries(typographyKey);
        if(!entries.length){
          pendingTarget=undefined;completed=undefined;chemicalStates.clear();
          flow?.updateEquationNumbers?.();error.textContent='';fontHint.textContent='';return;
        }
        if(!local&&completed?.revision===rendered&&completed.typography===typographyKey&&
          completed.entries.length===entries.length&&entries.every((entry,i)=>{
            const prior=completed!.entries[i];
            return entry.element===prior.element&&entry.model===prior.model&&sameMetrics(entry,prior)&&
              currentFormula(entry.element)===renderedSources.get(entry.element)?.formula;
          })){
          pendingTarget=undefined;
          break;
        }
        const definitions=texDefinitions();
        const pause=entries.length>1&&!flow?.readOnly?documentWorkSlice(passStart):undefined;
        if(!local){
          definitions.clear();
          await validateChemistry(entries,definitions,rendered,pause);if(disposed)return;
          if(rendered!==revision)continue;
        }
        let before:TexDefinitions=local?.cached.before??null;
        definitions.restore(before);
        if(stage?.hasChildNodes())MathJax.typesetClear([stage]);
        const drawings=entries.length>1?new Map<string,Element>():undefined;
        let equationNumber=local?.cached.formula.firstNumber??equationNumberOffset??0;
        for(const entry of entries){
          const intrinsic=intrinsicMathLayout(entry.model),display=flow?.isDisplay(entry.element)||!!intrinsic;
          const numbered=equationNumberingEnabled&&(intrinsic?intrinsic.numbered:display&&flow?.isNumbered(entry.element));
          const firstNumber=equationNumber;
          const estimatedCount=numbered?intrinsic?.count??1:0;
          const {label,width,fontFamily,fontSize}=entry;
          const content=regionTex(entry.model.root,entry.model,editing&&entry.model===model);
          const source=formulaTypesetSource(content,display,!!numbered,true,!!intrinsic);
          // A standalone sheet without a host-specified page width supports
          // horizontal scrolling. The viewport alone is not a print measure.
          const scrollInline=!display&&elements.content.closest('.formula-sheet')&&
            !document.documentElement.style.getPropertyValue('--vn-embed-width');
          const measure=scrollInline?'max-content':width+'px';
          const cacheKey=typographyKey+(label||'')+`${firstNumber}:${measure}:${fontSize}:${fontFamily}:`+source;
          // Splitting a paragraph can remount an unchanged formula. Its
          // drawing belongs to the same model and environment, even when
          // the old wrapper left the DOM. Never steal a live drawing.
          let owner=entry.element;
          if(!renderedSources.has(owner)&&completed&&!owner.hasChildNodes()){
            const old=completed.byModel.get(entry.model)?.element;
            if(old&&!old.isConnected)owner=old;
          }
          const cached=renderedSources.get(owner);
          if(cached?.key===cacheKey&&cached.before===before&&
            (owner===entry.element?currentFormula(owner)===cached.formula:moveDrawing(owner,entry.element))){
            if(cached.after!==before)definitions.restore(cached.after);
            before=cached.after;equationNumber+=cached.count;
            continue;
          }
          const resume=pause?.();
          if(resume){
            await resume;
            if(disposed)return;
            if(rendered!==revision)break;
            definitions.restore(before);
          }
          const result={source,display,firstNumber,containerWidthPx:width,mathFont:font};
          const sourceNode=sourceAtCursor(entry.model);
          const requiresValidation=Array.from(entry.model.nodes.values()).some(node=>node!==sourceNode&&needsValidation(node));
          // Limit reuse to this pass and to identical geometry and hit targets.
          // A raw fragment, macro environment, tag or active cursor is not shared.
          const reusable=drawings&&!before&&!display&&!label&&!requiresValidation&&!(editing&&entry.model===model);
          const template=reusable?drawings.get(cacheKey):undefined;
          const copy=template&&copyInlineMath(template);
          if(copy){
            entry.element.replaceChildren(copy);
            entry.element.removeAttribute('data-math-scroll');
            recordFormula(entry.element,result);
            renderedSources.set(entry.element,{key:cacheKey,count:0,formula:result,before,after:before,sourceNode,requiresValidation});
            continue;
          }
          if(!stage){
            stage=document.createElement('div');activeStage=stage;stage.id=idFor('renderStage');stage.className='math-render-stage';stage.setAttribute('aria-hidden','true');
            document.body.append(stage);
          }
          stage.style.fontSize=fontSize;stage.style.fontFamily=fontFamily;
          stage.style.width=measure;stage.dataset.mathMeasure=String(scrollInline?1e6:width);
          stage.textContent=source;
          // Let MathJax generate the tag, seeded by this equation's document order.
          // Cursor redraws must not increment numbering; moved equations invalidate the cache.
          if(display)MathJax.texReset(firstNumber);
          // MathJax 4 caches explicit-font advances by family and character,
          // without the size/scale used when measuring them. Isolate block
          // labels and inherited text as well as literal source characters.
          MathJax.startup?.output?.unknownCache?.clear();
          await MathJax.typesetPromise([stage]);if(disposed)return;
          if(rendered!==revision)break;
          const failed=stage.querySelector('[data-mml-node="merror"]');
          if(failed)throw new Error(failed.getAttribute('data-mjx-error') || failed.textContent || t('MathJax 无法排版'));
          let count=estimatedCount;
          if(display&&equationNumberingEnabled){
            // MathJax 4's input counter advances only for auto-numbered tags.
            const counter=MathJax.startup?.input?.[0]?.parseOptions?.tags?.allCounter;
            if(typeof counter==='number'&&Number.isSafeInteger(counter))count=Math.max(0,counter-firstNumber);
            else if(equationNumberOffset!==null)throw Error('MathJax could not count the rendered equation numbers.');
          }
          equationNumber+=count;
          markNumberDigits(stage);
          // The SDK owns the finished SVG and its source. Forget MathJax's
          // temporary MathItem before moving the drawing out of the stage.
          // Otherwise removing a paragraph leaves its detached SVG registered
          // and each later typesetClear has to walk those old drawings too.
          MathJax.typesetClear([stage,entry.element]);
          entry.element.replaceChildren(...stage.childNodes);
          if(blockEditor)entry.element.toggleAttribute('data-math-scroll',
            display&&entry.element.scrollWidth>entry.element.clientWidth);
          recordFormula(entry.element,result);
          entry.element.querySelectorAll<HTMLElement>('.math-source-region').forEach(region=>{region.title=t('Click to edit this fragment’s LaTeX source');});
          const after=definitions.capture(before);
          if(reusable&&!after&&!template&&entry.element.childElementCount===1)drawings.set(cacheKey,entry.element.firstElementChild!);
          renderedSources.set(entry.element,{key:cacheKey,count,formula:result,before,after,sourceNode,requiresValidation});
          // Replacing children also removes the active caret. Put it back
          // before yielding to paint any remaining offscreen formulas.
          if(pause&&editing&&entry.element===formula){decorateEditing();positionInput(true);}
          if(local&&(count!==local.cached.count||after!==before))scheduleRender();
          before=after;
        }
        if(rendered===revision){
          pendingTarget=undefined;
          if(local&&completed)completed.revision=rendered;
          else completed={revision,typography:typographyKey,entries,byModel:new Map(entries.map(e=>[e.model,e]))};
          if(!local||formula.dataset.texLabel)flow?.updateEquationNumbers?.();
        }
      } while (rendered !== revision);
      error.textContent = [...chemicalStates].some(([node,state])=>isChemical(node)&&!state.valid)?t('化学语法尚未完整，已保留源码；点击该区域可继续编辑。'):'';
      annotateFontWarnings();decorateEditing();positionInput();
    } catch (err) { if(disposed)return;completed=undefined;pendingTarget=null;lastRenderFailure=err;error.textContent = t('公式排版失败：') + String(err); }
    finally {
      inProgress=undefined;
      if(stage){
        try{MathJax.typesetClear([stage]);}
        catch{/* Removing owned DOM must not depend on a healthy renderer. */}
        finally{stage.remove();if(activeStage===stage)activeStage=undefined;}
      }
    }
  }
  function renderedLayout(){
    if(disposed)throw Error('The formula editor is no longer mounted.');
    const formulas=new Map<HTMLElement,RenderedFormula>();
    let equationNumberCount=0;
    for(const entry of flow?.entries()??[{element:formula,model}]){
      const cached=renderedSources.get(entry.element);
      if(!cached)throw Error('The formula is not ready for layout capture.');
      formulas.set(entry.element,{...cached.formula});
      equationNumberCount+=cached.count;
    }
    return {formulas,equationNumberCount};
  }
  function setEquationNumberOffset(offset:number|null){
    if(disposed)throw Error('The formula editor is no longer mounted.');
    if(offset!==null&&(!Number.isSafeInteger(offset)||offset<0))throw Error('Invalid equation number offset.');
    if(!equationNumberingEnabled||offset===equationNumberOffset)return;
    equationNumberOffset=offset;update(true,'document');
  }

  // Hit testing maps glyphs to offsets in their enclosing sequence. These DOM
  // markers do not create editing fields; a, + and a fraction share one region.
  function regionId(element:Element):string { return [...element.classList].find(c => c.startsWith('region-'))?.slice(7) || ''; }
  function itemIndex(element:Element, id:string) {
    const prefix = 'item-' + id + '-';
    const marker=[...element.classList].find(c=>c.startsWith(prefix));
    return marker?Number(marker.slice(prefix.length)):-1;
  }
  function hit(target:Element, x:number, y:number):{id:string;offset:number;trailing?:boolean}|null {
    if(!formula.contains(target))return null;
    const rows=formula.querySelectorAll<HTMLElement>('.region-'+model.root.id);
    // At low zoom an entire script slot can fall inside the 2px edge
    // shortcut. A direct hit on a slot always belongs to that slot.
    if(rows.length<=1&&!formula.classList.contains('display-formula')&&!target.closest('.math-placeholder')){
      const box=formula.getBoundingClientRect();
      const edgeWidth=Math.min(2,box.width/4);
      if(edgeWidth>0&&x>=box.left&&x<=box.left+edgeWidth)return {id:model.root.id,offset:0};
      if(edgeWidth>0&&x<=box.right&&x>=box.right-edgeWidth)return {id:model.root.id,offset:model.root.items.length};
    }
    let regionElement = target.closest('.math-region');
    if(!regionElement&&(rows.length>1||formula.classList.contains('display-formula'))){
      // The short last line and centred displays can leave blank space
      // inside the formula. Resolve it on the nearest visual line.
      let distance=Infinity;
      for(const row of rows){
        const rect=row.getBoundingClientRect(),dy=Math.max(rect.top-y,y-rect.bottom,0);
        if(dy<distance){regionElement=row;distance=dy;}
      }
    }
    if (!regionElement || !formula.contains(regionElement)) return null;
    const id = regionId(regionElement), region = model.regions.get(id); if (!region) return null;
    // A text slot can share one SVG group with its parent's item. It
    // has a valid insertion point but no item index of its own.
    if(!region.items.length)return {id,offset:0};
    const owner=model.parents.get(id)?.node;
    if(owner && isChemical(owner) && !formula.querySelector(`.item-${id}-0`))return {id,offset:region.items.length};
    const itemElement = target.closest('.math-item');
    const index=itemElement?itemIndex(itemElement,id):-1;
    if (itemElement && index>=0 && itemElement.closest('.math-region') === regionElement) {
      const item = region.items[index];
      if (typeof item !== 'string' && item && !item.atom && item.regions.length) return {id: item.regions[0].id, offset: 0};
      const rect = itemElement.getBoundingClientRect();
      const count=itemElement.classList.contains('item-'+id+'-'+(index+1))?2:1;
      const trailing=x>(rect.left+rect.right)/2;
      return {id, offset:index+(trailing?count:0),trailing};
    }
    let offset = 0, distance = Infinity, trailing=false;
    region.items.forEach((_, i) => {
      const el = regionElement.querySelector('.item-' + id + '-' + i); if (!el) return;
      const rect = el.getBoundingClientRect();
      for (const [px, pos] of [[rect.left, i], [rect.right, i + 1]]) {
        if (Math.abs(x - px) < distance) { distance = Math.abs(x - px); offset = pos; trailing=pos>i; }
      }
    });
    return {id, offset, trailing};
  }
  let drag:{id:string;anchor:number;x:number;y:number}|null = null;
  listen(preview,'pointerdown', event => {
    if(flow?.readOnly)return;
    const target=eventElement(event).closest<HTMLElement>('.inline-formula');if(!target)return;
    if(eventElement(event).closest('svg[data-labels]')){event.preventDefault();event.stopPropagation();document.dispatchEvent(new CustomEvent('edit-tex-label',{detail:target.dataset.mathId}));return;}
    if(event.button!==0){event.preventDefault();return;}
    if(target!==formula||!editing)flow?.enter(target,'end');
    const point = hit(eventElement(event), event.clientX, event.clientY) || {id:model.root.id,offset:model.root.items.length};
    event.preventDefault(); event.stopPropagation();
    const anchor = event.shiftKey && editing && model.cursor.region === point.id ? model.cursor.anchor : point.offset;
    begin(point.id, point.offset, anchor, point.trailing, eventElement(event));
    drag = {id: point.id, anchor, x: event.clientX, y: event.clientY};
    formula.setPointerCapture(event.pointerId);
  });
  listen(preview,'pointermove', event => {
    if (!drag || Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 3) return;
    const target = document.elementFromPoint(event.clientX, event.clientY); if (!target) return;
    const point = hit(target, event.clientX, event.clientY);
    if (point?.id === drag.id) {
      model.setCursor(point.id, point.offset, drag.anchor);
      trailingCursor=point.trailing?model.cursor:undefined;
      update(true,'cursor');
    }
  });
  listen(preview,'pointerup', () => { drag = null; });
  listen(preview,'pointercancel', () => { drag = null; });
  listen(preview,'click', event => { if(eventElement(event).closest('.inline-formula')){event.preventDefault();event.stopPropagation();} });
  listen(preview,'contextmenu',event=>{
    if(flow?.readOnly)return;
    const owner=eventElement(event).closest<HTMLElement>('.inline-formula');if(!owner)return;
    if(owner!==formula)flow?.enter(owner,'end');
    closeVariantMenu();
    const target=eventElement(event),rElement=target.closest('.math-region'),iElement=target.closest<HTMLElement>('.math-item');
    if(rElement&&iElement){
      const rid=regionId(rElement),index=itemIndex(iElement,rid),item=model.regions.get(rid)?.items[index];
      const def=typeof item==='string'?symbols.find(d=>d.letter===item&&d.variantOf===d.type):symbols.find(d=>d.type===item?.type);
      if(def?.letter&&model.parents.get(rid)?.node.type!=='text-normal'){
        event.preventDefault();event.stopPropagation();
        openVariantMenu(iElement,event.clientX,event.clientY,typeof item==='string'?{id:'',type:def.type,atom:true,regions:[]}:item!);
        variantLetter={region:rid,index};appendLayoutMenu(owner,event.clientX,event.clientY);appendSourceMenu(owner,event.clientX,event.clientY);return;
      }
    }
    let element:HTMLElement|null=eventElement(event).closest<HTMLElement>('.structure-node');
    while(element && formula.contains(element)){
      const id=[...element.classList].find(name=>/^structure-n\d+$/.test(name))?.slice(10);
      const node=id?model.nodes.get(id):undefined;
      const definition=catalog.find(entry=>entry.type===node?.type);
      if(node && !definition?.font && (definition?.operator || definition?.variantOf || definition?.matrixEnvironment || definition?.rowEnvironment)){
        const regionElement=eventElement(event).closest<HTMLElement>('.math-region');
        event.preventDefault();event.stopPropagation();openVariantMenu(element,event.clientX,event.clientY,node,regionElement?regionId(regionElement):undefined);appendLayoutMenu(owner,event.clientX,event.clientY);appendSourceMenu(owner,event.clientX,event.clientY);return;
      }
      element=element.parentElement?.closest<HTMLElement>('.structure-node') || null;
    }
    event.preventDefault();event.stopPropagation();appendLayoutMenu(owner,event.clientX,event.clientY);appendSourceMenu(owner,event.clientX,event.clientY);
  },true);
  listen(preview,'keydown', event => {
    const target=eventElement(event).closest<HTMLElement>('.inline-formula');if(!target)return;
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); flow?.enter(target,'end'); }
  });
  listen(input,'keydown', event => {
    if(flow?.readOnly){event.preventDefault();return;}
    if (event.isComposing || event.keyCode === 229) return;
    if(!event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&['Tab','Enter'].includes(event.key)&&completeColorInput(true)){
      event.preventDefault();inputEdit=null;update();return;
    }
    if(!commandMenu.hidden && !event.ctrlKey && !event.metaKey && !event.altKey){
      if(event.key==='Escape'){event.preventDefault();dismissedCommand=commandKey;syncCommands();return;}
      if(commandChoices.length && ['ArrowUp','ArrowDown','Tab','Enter'].includes(event.key)){
        event.preventDefault();
        if(event.key==='ArrowUp'||event.key==='ArrowDown'){
          commandChoice=(commandChoice+(event.key==='ArrowDown'?1:-1)+commandChoices.length)%commandChoices.length;syncCommands();
        }else{model.commitCommand(true,commandChoices[commandChoice].name);inputEdit=null;update();}
        return;
      }
    }
    const ctrl = event.ctrlKey || event.metaKey;
    if (ctrl && ['z','y'].includes(event.key.toLowerCase())) {
      event.preventDefault();
      if (event.key.toLowerCase() === 'y' || event.shiftKey) model.redo(); else model.undo();
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const direction=event.key==='ArrowLeft'?-1:1;
      const whole=blockEditor&&model.formulaLayout()?model.root.items[0]:undefined;
      const edge=whole&&typeof whole!=='string'?whole.regions.at(direction<0?0:-1):undefined;
      const atBoundary=model.current===model.root||model.current===edge;
      if(!event.shiftKey && atBoundary && model.range[0]===model.range[1] && model.cursor.offset===(direction<0?0:model.current.items.length)){
        event.preventDefault();flow?.exit(formula,direction);return;
      }
      event.preventDefault(); model.move(event.key === 'ArrowLeft' ? -1 : 1, event.shiftKey);
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault(); model.vertical(event.key === 'ArrowUp' ? -1 : 1);
    } else if (event.key === 'Home' || event.key === 'End') {
      model.pendingFont=undefined;
      event.preventDefault(); model.setCursor(model.cursor.region, event.key === 'Home' ? 0 : model.current.items.length, event.shiftKey ? model.cursor.anchor : undefined);
    } else if (event.key === 'Tab') {
      event.preventDefault(); if(event.shiftKey || !model.commitCommand())model.tab(event.shiftKey ? -1 : 1);
    } else if (event.key === 'Backspace' || event.key === 'Delete') {
      if(model.cursor.region===model.root.id && !model.root.items.length && !model.pendingFont){event.preventDefault();flow?.removeEmpty(formula);return;}
      event.preventDefault(); model.remove(event.key === 'Backspace' ? -1 : 1);
    } else if (event.key === 'Enter' || event.key === 'Escape') {
      if(event.key==='Enter' && model.commitCommand()){event.preventDefault();update();return;}
      event.preventDefault();finish(event.key==='Escape');flow?.exit(formula,1);return;
    } else return;
    update(true,event.key.startsWith('Arrow')||event.key==='Home'||event.key==='End'?'cursor':'formula',true);
  });
  let inputEdit:{region:string;start:number;end:number}|null = null;
  listen(input,'beforeinput', event => {
    if(flow?.readOnly){event.preventDefault();return;}
    if (!editing || composing) return;
    let start = Array.from(input.value.slice(0, input.selectionStart)).length;
    let end = Array.from(input.value.slice(0, input.selectionEnd)).length;
    if (start === end && event.inputType === 'deleteContentBackward') start = Math.max(0, start - 1);
    if (start === end && event.inputType === 'deleteContentForward') end = Math.min(model.current.items.length, end + 1);
    inputEdit = {region: model.cursor.region, start, end};
  });
  function acceptInput() {
    if(flow?.readOnly){inputEdit=null;syncInput();return;}
    if (!editing || composing) return;
    const before = Array.from(model.projection()), after = Array.from(input.value);
    const edit = inputEdit; inputEdit = null;
    if (before.join('') === after.join('')) return;
    // Use the native insertion range rather than a longest-prefix diff: typing
    // another '+' immediately before '+' must not move past the existing one.
    if (edit?.region === model.cursor.region) {
      const length = after.length - before.length + edit.end - edit.start;
      if (length >= 0) {
        model.replaceInput(edit.start, edit.end, after.slice(edit.start, edit.start + length).join(''));
        completeColorInput();
        update(); return;
      }
    }
    let start = 0, suffix = 0;
    while (start < before.length && start < after.length && before[start] === after[start]) start++;
    while (suffix < before.length - start && suffix < after.length - start && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix++;
    model.replaceInput(start, before.length - suffix, after.slice(start, after.length - suffix).join(''));
    completeColorInput();
    update();
  }
  function completeColorInput(explicit=false):boolean {
    if(!editing||composing||flow?.readOnly)return false;
    const parent=model.parents.get(model.cursor.region);
    if(parent?.node.type!=='source-tex'||model.range[0]!==model.range[1]||model.cursor.offset!==model.current.items.length)return false;
    const converted=convertTypedColorCommand(model.current.items.join(''),explicit);if(!converted)return false;
    if(explicit)model.record();
    return model.commitSourceInput(converted.model.root.items,converted.declaration);
  }
  /** Capture an in-progress IME draft for the formula session. */
  function pendingMathSnapshot(){
    if(!editing||input.value===model.projection()||!formula.dataset.mathId)return undefined;
    const draft=new EditorModel();draft.restore(model.snapshot());
    const before=Array.from(draft.projection()),after=Array.from(input.value),edit=inputEdit;
    if(edit?.region===draft.cursor.region){
      const length=after.length-before.length+edit.end-edit.start;
      if(length>=0){draft.replaceInput(edit.start,edit.end,after.slice(edit.start,edit.start+length).join(''));return {formulaId:formula.dataset.mathId,snapshot:draft.snapshot()};}
    }
    let start=0,suffix=0;
    while(start<before.length&&start<after.length&&before[start]===after[start])start++;
    while(suffix<before.length-start&&suffix<after.length-start&&before[before.length-1-suffix]===after[after.length-1-suffix])suffix++;
    draft.replaceInput(start,before.length-suffix,after.slice(start,after.length-suffix).join(''));
    return {formulaId:formula.dataset.mathId,snapshot:draft.snapshot()};
  }
  listen(input,'input', acceptInput);
  listen(input,'compositionstart', () => {
    if(flow?.readOnly)return;
    if (!editing) return;
    inputEdit = {region: model.cursor.region, start: model.range[0], end: model.range[1]};
    composing = true;
    syncCommands();
  });
  listen(input,'compositionend', () => { if (!composing) return; composing = false; acceptInput();flow?.syncMath(formula); });
  listen(document,'selectionchange', () => {
    if (!editing || composing || document.activeElement !== input || input.value !== model.projection()) return;
    const start = Array.from(input.value.slice(0, input.selectionStart)).length;
    const end = Array.from(input.value.slice(0, input.selectionEnd)).length;
    const offset = input.selectionDirection === 'backward' ? start : end, anchor = input.selectionDirection === 'backward' ? end : start;
    if (offset !== model.cursor.offset || anchor !== model.cursor.anchor) { model.setCursor(model.cursor.region, offset, anchor); update(false,'cursor'); }
  });
  listen(input,'blur',event=>{
    const next=event.relatedTarget;
    if(next instanceof Node&&elements.panel.contains(next))return;
    if(blockEditor&&next instanceof Element&&next.closest('[data-office-colors]'))return;
    finish();
  });
  function clipboardSelection(){
    if(input.value!==model.projection())return;
    const start=Array.from(input.value.slice(0,input.selectionStart)).length,end=Array.from(input.value.slice(0,input.selectionEnd)).length;
    model.setCursor(model.cursor.region,input.selectionDirection==='backward'?start:end,input.selectionDirection==='backward'?end:start);
  }
  function copyMath(event:ClipboardEvent,cut=false){
    if(!editing||!event.clipboardData||flow?.readOnly)return;
    if(composing){composing=false;acceptInput();}
    clipboardSelection();const [start,end]=model.range;if(start===end)return;
    event.preventDefault();event.stopPropagation();
    // A cut may delete only after at least its readable representation was written.
    if(!(options.clipboard??mathClipboard).write(event.clipboardData,model.selectionSnapshot(),model.selectionLatex()))return;
    if(cut){model.replace(start,end,'');inputEdit=null;update();}
  }
  listen(input,'copy',event=>copyMath(event));
  listen(input,'cut',event=>copyMath(event,true));
  listen(input,'paste',event=>{
    if(!editing||!event.clipboardData||flow?.readOnly)return;
    if(composing){composing=false;acceptInput();}
    clipboardSelection();const data=event.clipboardData;
    try {
    const native=(options.clipboard??mathClipboard).read(data);
    const plain=data.getData('text/plain');
    let imported:EditorModel|undefined,sourceFallback:string|undefined;
    if(native?.snapshot){
      imported=new EditorModel();imported.restore(native.snapshot);
    }else if(native?.source!==undefined){
      const normalized=normalizeMathSource(native.source);sourceFallback=normalized?.source??native.source;
      imported=(normalized?convertMath(normalized.source):null)??undefined;
    }
    if(model.rawInput){
      const text=plain||(imported?.exportLatex()??sourceFallback??'');if(!text)return;
      event.preventDefault();event.stopPropagation();model.replace(...model.range,text);
    }else if(imported){
      if(!imported.root.items.length)return;
      event.preventDefault();event.stopPropagation();model.replaceFragment(imported.root.items);
    }else{
      // Use an explicit TeX annotation when available; rendered glyphs alone are
      // never enough to reconstruct the formula's source or structure.
      const incoming=sourceFallback??plain;if(!incoming)return;
      const normalized=normalizeMathSource(incoming),source=normalized?.source??incoming;
      const parsed=normalized?convertMath(source):null;
      event.preventDefault();event.stopPropagation();
      if(parsed)model.replaceFragment(parsed.root.items);else model.insertSourceTex(source);
    }
    inputEdit=null;update();
    }catch(cause){
      event.preventDefault();event.stopPropagation();
      const message=cause instanceof Error?cause.message:String(cause);
      error.textContent=message==='A whole formula can only replace the complete formula.'?
        t('A complete display equation must be inserted in the document, not inside another formula.'):
        t('Unable to paste this formula.')+' '+message;
    }
  });
  listen(window,'resize',()=>update(true,'document'));
  if(blockEditor)listen(window,'office-view-zoom',()=>positionInput());
  // Toolbar zoom can preserve keyboard focus. Follow the insertion point
  // after React applies the new scale. Wheel and pinch keep their own anchor.
  const zoomDock=document.getElementById('documentZoomDock');
  if(zoomDock){
    const followZoom=()=>{
      if(!editing||document.activeElement!==input)return;
      window.requestAnimationFrame(()=>{
        if(disposed||!editing||document.activeElement!==input)return;
        followCursor=true;positionInput();
      });
    };
    listen(zoomDock,'change',followZoom);
    listen(zoomDock,'click',event=>{if(eventElement(event).closest('button'))followZoom();});
  }
  let lastWidth:number|undefined;
  const resizeObserver=new window.ResizeObserver(entries=>{
    positionInput();
    for(const entry of entries){
      if(!flow||entry.target!==elements.content)continue;
      const width=entry.contentRect.width;
      if(lastWidth!==undefined&&width!==lastWidth)scheduleRender();
      lastWidth=width;
    }
  });
  resizeObserver.observe(preview);
  const notifyLoadFailure=()=>{if(!disposed)error.textContent=t('MathJax 加载失败，请检查网络连接。');};
  listen(window,'mathjax-ready',()=>render());
  const startupTimer=window.setTimeout(() => { if (!disposed&&!window.ready) error.textContent = t('MathJax 尚未就绪，请检查网络连接。'); }, 10000);
  const hooks:MathEditorHooks={
    remount,
    activate:(element,editor,edge)=>{
      if(disposed)return;
      if(editor!==model||element!==formula){sourceFocusAfterClose=undefined;closeSourceSession();finish();formula.removeAttribute('id');formula=element;formula.id=formulaId;model=editor;}
      begin(model.root.id,edge==='start'?0:model.root.items.length);
    },
    leave:()=>{if(!disposed)finish();},
    change:(scope='document')=>{
      if(scope==='prose'||!rendering&&scheduled&&pendingTarget===scope)return;
      update(true,scope===formula?'formula':'document');
    },
    isComposing:()=>!disposed&&composing,pendingMathSnapshot:()=>disposed?undefined:pendingMathSnapshot(),
    renderForExport:async()=>{
      if(disposed)throw Error('The formula editor is no longer mounted.');
      flow?.syncMath();
      await Promise.resolve();
      if(!flow?.entries().length)return;
      if(!window.ready)await new Promise<void>((resolve,reject)=>{
        const ready=()=>{window.clearTimeout(timeout);events.signal.removeEventListener('abort',aborted);resolve();};
        const aborted=()=>{window.clearTimeout(timeout);reject(Error('The formula editor is no longer mounted.'));};
        const timeout=window.setTimeout(()=>{window.removeEventListener('mathjax-ready',ready);events.signal.removeEventListener('abort',aborted);reject(Error(t('MathJax is not ready. Please try exporting again after the formulas load.')));},10000);
        listen(window,'mathjax-ready',ready,{once:true});
        events.signal.addEventListener('abort',aborted,{once:true});
      });
      // Exports also check model-independent geometry, e.g. resized columns.
      if(rendering&&pendingTarget)await rendering;
      if(pendingTarget)pendingTarget=null;
      await render();
      if(lastRenderFailure!==undefined)throw lastRenderFailure;
      // The first paint after a font change can still use fallback metrics.
      // settle() must expose the final baseline to screenshot/layout callers.
      await document.fonts?.ready;
      positionInput();
    }
  };
  function connect(adapter:MathDocumentAdapter):void {
    if(disposed)throw Error('The formula editor is no longer mounted.');
    if(flow&&flow!==adapter)throw Error('The formula editor is already connected.');
    flow=adapter;
    resizeObserver.observe(elements.content);
    const initial=flow.entries()[0];if(initial){formula=initial.element;formula.id=formulaId;model=initial.model;}
    update(true,'document');
  }
  listen(elements.layout,'change',event=>{
    if(flow?.readOnly)return;
    flow?.setDisplay(formula,(event.target as HTMLSelectElement).value==='display');
    input.focus({preventScroll:true});
  });
  function dispose():void {
    if(disposed)return;
    disposed=true;editing=false;composing=false;inputEdit=null;revision++;
    events.abort();resizeObserver.disconnect();window.clearTimeout(startupTimer);
    colorControl?.dispose();
    decorateEditing();caret.remove();
    if(frame!==undefined)window.cancelAnimationFrame(frame);
    if(activeStage){try{MathJax.typesetClear([activeStage]);}catch{/* A failed renderer cannot prevent component disposal. */}finally{activeStage.remove();activeStage=undefined;}}
    closeSourceSession();defaultSource?.dialog.remove();defaultSource?.button.remove();variantMenu.remove();commandMenu.remove();fontHint.remove();
    for(const node of ownedBoardNodes)node.remove();
    input.hidden=true;input.removeAttribute('aria-controls');input.removeAttribute('aria-autocomplete');input.removeAttribute('aria-expanded');input.removeAttribute('aria-activedescendant');
    chemicalStates.clear();flow=undefined;
  }
  return {initialModel,hooks,connect,openSource,render,renderedLayout,setEquationNumberOffset,notifyLoadFailure,dispose};
}
