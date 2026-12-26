// SPDX-License-Identifier: GPL-3.0-or-later
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {startDemoServer}=require('./demo.cjs');
const path=require('node:path');
const equation=texExpression=>({type:'p',children:[{text:''},
  {type:'inline_equation',display:true,numbered:true,id:'f',texExpression,children:[{text:''}]},{text:''}]});
const doc=value=>JSON.stringify({version:1,value});
const data={version:1,kind:'document',blockId:'persist',host:'PowerPoint',objectKind:'block',
  metadata:{custom:{name:'first'}},paddingPt:12,layoutWidthPt:360,fontSize:18,
  bodyFont:"Noto Sans CJK SC (Regular), O'Brien, Arial",document:doc([equation('x=1')])};
async function checkSDK(page,origin){
  await page.goto(origin+'/assets/block.html?locale=en');
  await page.waitForFunction(()=>!!window.vulgarEditor);
  const result=await page.evaluate(async({data,bad})=>{
    const editor=window.vulgarEditor;
    const {createBlockRenderer}=await import('/client/index.js');
    const renderer=await createBlockRenderer({baseUrl:'/assets/',locale:'en'});
    const assert=(value,message)=>{if(!value)throw Error(message)};
    async function mustFail(fn,pattern){
      try{await fn()}catch(error){if(pattern.test(error.message))return;throw error}
      throw Error('Unexpected success '+pattern);
    }
    try{
      editor.loadBlock({document:null,latex:'x'});await editor.settle();
      editor.loadBlock({...data,equationNumberPending:true,mathFontSize:27});
      data.metadata.custom.name='outside';
      assert(await editor.measureEquationNumberCount()===1,'Editing count');
      await mustFail(()=>editor.print({widthPt:360}),/numbering/);
      await mustFail(()=>editor.captureLayout(()=>true),/numbering/);
      await mustFail(()=>editor.exportVectorBlock(),/numbering/);
      await mustFail(()=>editor.save(),/numbering/);
      editor.setEquationNumberOffset(5);
      assert(!editor.isDirty(),'External numbering marked dirty');
      const vector=await editor.exportVectorBlock();
      assert(vector.equationNumberOffset===5&&vector.equationNumberCount===1,'Offset lost');
      assert(vector.metadata.custom.name==='first','Caller mutated snapshot');
      vector.metadata.custom.name='changed';
      assert(editor.saveBlock().metadata.custom.name==='first','Output leaked host metadata');
      const saved=editor.save();
      editor.load(saved);
      assert(editor.saveBlock().blockId==='persist'&&editor.saveBlock().objectKind==='block','Lost identity');
      assert(!document.getElementById('followTextSize').hidden,'No legacy size indication');
      document.getElementById('followTextSize').click();
      assert(editor.getStyle().mathFontSize===null&&document.getElementById('followTextSize').hidden,'Restore follow');
      editor.setFontCatalog(['Test Font','  Test Font','Test (CJK)','Invalid\x7fFont']);
      assert(document.querySelectorAll('#bodyFonts option').length===2,'Font catalog');
      editor.setFontCatalog([]);
      assert(!document.querySelector('#bodyFonts option'),'Old font catalog was not cleared');
      const changes=[];
      const off=editor.onStyleChange(style=>changes.push(style.fontSize));
      const field=document.getElementById('blockSize');
      field.value='20';field.dispatchEvent(new Event('input',{bubbles:true}));off();
      field.value='22';field.dispatchEvent(new Event('input',{bubbles:true}));
      assert(changes.join()==='20','Style notification did not unsubscribe');
      editor.markSaved(saved);assert(editor.isDirty(),'Late save erased changes');
      // A JSON file with no document used to open as an empty, clean block.
      const draft=editor.save();
      for(const invalid of [{},{version:1},{version:1,value:null},{kind:'document',document:''},{latex:'   '}]){
        await mustFail(()=>editor.load(JSON.stringify(invalid)),/invalid|not a valid/i);
        assert(editor.save()===draft&&editor.isDirty(),'Failed open replaced unsaved work');
      }
      editor.load(saved);
      editor.setWidth(380);
      await mustFail(()=>editor.markSaved(JSON.stringify({...editor.saveBlock(),document:'{}'})),/invalid|not a valid/i);
      assert(editor.isDirty(),'A failed acknowledgement marked the new width as saved');
      editor.load(data.document);
      assert(editor.exportLatex().includes('x=1'),'Native document could not be reopened');
      editor.loadBlock({...data,color:'#0A0B0C',borderColor:'#AABBCC',fillColor:'#FFEEAA'});
      for(const size of [20,data.fontSize]){
        field.value=String(size);field.dispatchEvent(new Event('input',{bubbles:true}));
        assert(editor.isDirty()===(size!==data.fontSize),'Hex letter case affected dirty state');
      }
      editor.loadBlock({});
      assert(!editor.isDirty()&&!editor.exportLatex(),'New blank block initialization failed');
      const value=['a','b\\notag','c\\tag{C}','d\\nonumber','e'].map((texExpression,i)=>({
        type:'p',children:[{text:''},{type:'inline_equation',id:'number'+i,display:true,numbered:true,
          texExpression,children:[{text:''}]},{text:''}]}));
      editor.loadBlock({document:JSON.stringify({version:1,value})});
      for(const offset of [null,7,null]){
        editor.setEquationNumberOffset(offset);
        const start=offset??0;
        const first=await editor.captureLayout(view=>Array.from(view.formulas.values(),item=>item.firstNumber));
        assert(first.join()===[start,...Array(4).fill(start+1)].join(),'Suppressed or explicit tag consumed a number');
        const block=await editor.exportBlock();
        assert(block.equationNumberCount===2&&block.equationNumberOffset===offset,'Lost local numbering mode');
        const print=new DOMParser().parseFromString(await editor.print({widthPt:360}),'text/html');
        assert(print.querySelectorAll('[data-vn-equation-id="'+(start+2)+'"]').length>0,'Print skipped an automatic number');
      }
      editor.setEquationNumberOffset(2147483646);
      await mustFail(()=>editor.exportBlock(),/supported range/);
      await mustFail(()=>editor.print({widthPt:360}),/supported range/);
      editor.loadBlock(bad);
      const invalid=/invalid formulas/;
      await mustFail(()=>editor.exportBlock(),invalid);
      await mustFail(()=>editor.exportVectorBlock(),invalid);
      assert(editor.saveBlock().document,'Invalid drafts must still be recoverable');
      await mustFail(()=>renderer.render(bad),invalid);
      await mustFail(()=>renderer.renderVector(bad),invalid);
      await mustFail(()=>renderer.render({...data,equationNumberPending:true}),/numbering/);
      const [count,block,none]=await Promise.all([renderer.measureEquationNumberCount({...data,equationNumberPending:true}),
        renderer.renderVector(data),renderer.measureEquationNumberCount({document:null})]);
      return [count,none,block.vectorScene.widthPt,block.blockId];
    }finally{renderer.dispose()}
  },{data,bad:{document:doc([equation('\\unknowncommandxyz{1}')])}});
  assert.deepEqual(result,[1,0,336,'persist']);
  const sizes=await page.evaluate(async()=>{
    const {createPrintRenderer}=await import('/client/index.js');
    const editor=window.vulgarEditor,layout={widthPt:420};
    const value=[9,18,27,36].map((size,i)=>({type:'p',children:[{text:'A'},
      {type:'inline_equation',id:'term'+i,texExpression:'C_1^\\prime + \\text{abc}',
        children:[{text:'',fontSize:size+'pt',...(i?{color:'#ee1234'}:{})}]},{text:'B'}]}));
    editor.loadBlock({bodyFont:'Arial',mathFont:'mathjax-dinish',layoutWidthPt:420,color:'#154f68',
      document:JSON.stringify({version:1,value})});
    const metrics=root=>Array.from(root.querySelectorAll('.inline-formula'),element=>{
      const style=root.ownerDocument.defaultView.getComputedStyle(element);
      if(element.matches('svg')){
        const size=Math.round(+element.dataset.vnSizePt*4/3*1000)/1000;
        return [size+'px',style.color,element.width.baseVal.value*element.parentElement.getScreenCTM().a];
      }
      return [style.fontSize,style.color,element.querySelector('mjx-container > svg').getBoundingClientRect().width];
    });
    const live=await editor.captureLayout(view=>metrics(view.root));
    const printMetrics=async options=>{
      const frame=document.createElement('iframe');
      try{
        const html=await editor.print(layout,options);
        await new Promise(resolve=>{frame.onload=resolve;frame.srcdoc=html;document.body.append(frame)});
        await frame.contentDocument.fonts.ready;
        return metrics(frame.contentDocument.body);
      }finally{frame.remove()}
    };
    const print=await createPrintRenderer({baseUrl:'/assets/'});
    try{
      const printed=await printMetrics();
      const override=await printMetrics({textColor:'#609824'});
      const documentSizes=()=>print.captureDocument(editor.saveBlock().document,layout,{},view=>
        metrics(view.root).map(row=>row[0]));
      const local=await documentSizes();
      editor.setStyle({mathFontSize:15});
      const fixed=await documentSizes();
      // A pre-source document contains an editable formula snapshot only.
      const old=JSON.parse(editor.saveBlock().document);
      old.value.forEach((paragraph,i)=>{
        const term=paragraph.children.find(child=>child.type==='inline_equation');
        if(i===0)delete term.texExpression;
        if(i===1)term.texExpression='';
        if(i===2)term.texExpression='  ';
      });
      const native=JSON.stringify(old);
      editor.load(native);
      const saved=editor.save();
      editor.load(saved);
      const terms=JSON.parse(editor.saveBlock().document).value.map(paragraph=>
        paragraph.children.find(child=>child.type==='inline_equation').texExpression);
      if(editor.isDirty()||terms.some(term=>!term?.includes('abc'))||terms[3]!==old.value[3].children[1].texExpression)
        throw Error('Snapshot recovery did not preserve the source and saved state');
      for(const output of [await editor.print(layout),await print.document(native,layout)]){
        const result=new DOMParser().parseFromString(output,'text/html');
        if(result.querySelectorAll('.inline-formula [data-mml-node=msubsup]').length!==4)
          throw Error('A legacy formula disappeared from print output');
      }
      return {live,printed,local,fixed,override};
    }finally{print.dispose()}
  });
  assert.deepEqual(sizes.local,['12px','24px','36px','48px']);
  assert.deepEqual(sizes.fixed,Array(4).fill('20px'));
  assert.equal(sizes.live.length,4);
  assert.equal(sizes.live[0][1],'rgb(21, 79, 104)');
  assert.equal(sizes.override[0][1],'rgb(96, 152, 36)');
  sizes.live.forEach(([size,color,width],i)=>{
    assert.deepEqual(sizes.printed[i].slice(0,2),[size,color]);
    assert.ok(Math.abs(sizes.printed[i][2]-width)<1,'Block print changed the inherited text family');
  });
}
async function checkBridge(page,origin){
  await page.addInitScript(()=>{
    const listeners=new Set();
    window.replies=[];
    Object.defineProperty(window.chrome,'webview',{value:{
      postMessage(message){window.replies.push(message)},
      addEventListener(type,fn){listeners.add(fn)},removeEventListener(type,fn){listeners.delete(fn)}
    }});
    window.sendPacket=async data=>{await Promise.all([...listeners].map(fn=>fn({data})))};
  });
  const post=packet=>page.evaluate(data=>window.sendPacket(data),packet);
  const wait=type=>page.waitForFunction(type=>window.replies.some(x=>x.type===type),type);
  await page.goto(origin+'/document.html?document=test');
  await wait('ready');
  await post({type:'initialize',session:1,data:{kind:'document',document:null,latex:'x',
    bodyFont:null,mathFont:null,fillColor:null,mathFontSize:null,equationNumberOffset:null}});
  assert.equal(await page.evaluate(()=>window.replies.some(x=>x.type==='initialized'&&x.session===1)),true);
  assert.deepEqual(await page.evaluate(()=>{
    const {bodyFont,mathFont,fillColor,mathFontSize,equationNumberOffset}=window.vulgarEditor.getStyle();
    return [bodyFont,mathFont,fillColor,mathFontSize,equationNumberOffset];
  }),['','mathjax-newcm','',null,null]);
  await post({type:'initialize',session:2,data:{...data,equationNumberPending:true}});
  assert.equal(await page.locator('#officeSave').isDisabled(),true);
  await post({type:'equationNumberOffset',session:1,data:{equationNumberOffset:97}});
  assert.equal(await page.locator('#officeSave').isDisabled(),true);
  await post({type:'equationNumberOffsetFailed',session:2,message:'retry'});
  assert.equal(await page.locator('#blockStatus').innerText(),'retry');
  await post({type:'equationNumberOffset',session:2,data:{equationNumberOffset:3}});
  await wait('equationNumberOffsetApplied');
  await page.locator('#officeSave').click();await wait('save');
  const saved=await page.evaluate(()=>{
    const {data,session}=window.replies.find(x=>x.type==='save');
    return [session,data.blockId,data.equationNumberOffset,data.equationNumberCount,
      data.vectorScene.widthPt,data.equationNumberPending,document.body.inert,window.Tormulaext.isDirty()];
  });
  assert.deepEqual(saved,[2,'persist',3,1,336,false,true,false]);
  await post({type:'error',session:2,message:'Retry'});
  assert.equal(await page.evaluate(()=>document.body.inert),false);
  assert.equal(await page.evaluate(()=>{
    document.getElementById('blockSize').value='23';
    return window.Tormulaext.isDirty();
  }),true,'The close handler must also see pending control edits.');
  await page.evaluate(()=>window.Tormulaext.save());
  await post({type:'initialize',session:3,data:{...data,blockId:'next'}});
  assert.ok(await page.evaluate(()=>!window.replies.some(x=>x.type==='save'&&x.session===3)));
  await page.goto(origin+'/document.html?document=test&renderOnly=1');await wait('ready');
  assert.deepEqual(await page.evaluate(async data=>{
    const api=window.Tormulaext;await api.load({...data,renderOnly:true});
    return [await api.measureEquationNumberCount(),(await api.exportVectorBlock()).blockId];
  },data),[1,'persist']);

  const session=4;
  await page.goto(origin+'/document.html?document=retry');await wait('ready');
  await post({type:'initialize',session,data:{latex:null,document:doc([{type:'p',children:[{text:'Draft text'}]}])}});
  await page.getByText('Draft text',{exact:true}).click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.insertText('Edited ');
  await page.keyboard.press('Control+Home');
  await page.locator('#blockDisplay').click();
  await page.waitForFunction(()=>document.activeElement?.id==='mathInput');
  await page.keyboard.insertText('y');
  const placement=await page.evaluate(async()=> (await window.Tormulaext.exportBlock()).latex);
  assert.match(placement,/Edited Draft text/,'Formula insertion split prose at a stale caret');
  assert.ok(placement.indexOf('y')>=0&&placement.indexOf('y')<placement.indexOf('Edited Draft text'),
    'Display formula did not use the latest Ctrl+Home caret');

  // Stall the first capture after the bridge locks, then let an editing
  // retry supersede it. Vector export no longer requests another runtime.
  await page.evaluate(()=>{
    window.replies.length=0;
    const ready=document.fonts.ready;
    Object.defineProperty(document.fonts,'ready',{configurable:true,get(){
      if(!window.replies.some(reply=>reply.type==='saveStarted'))return ready;
      delete document.fonts.ready;
      return new Promise(resolve=>{window.releaseCapture=()=>resolve(ready);});
    }});
  });
  try{
    await page.locator('#officeSave').click();
    await page.waitForFunction(()=>!!window.releaseCapture);
    await post({type:'error',session:session-1,message:'Stale Office reply'});
    assert.equal(await page.locator('#officeSave').isDisabled(),true);
    await post({type:'error',session,message:'Retry'});
    await page.getByText('Edited Draft text',{exact:true}).click();
    await page.keyboard.press('End');await page.keyboard.insertText(' after retry');
    await page.locator('#officeSave').click();
    await page.evaluate(()=>window.releaseCapture());await wait('save');
    const retry=await page.evaluate(()=>({
      replies:window.replies.map(reply=>reply.type),
      latex:window.replies.find(reply=>reply.type==='save').data.latex,
      locked:document.body.inert,
    }));
    assert.deepEqual(retry.replies,['saveStarted','saveStarted','save']);
    assert.match(retry.latex,/Edited Draft text after retry/);
    assert.equal(retry.locked,true,'Superseded export unlocked the active retry');
  }finally{
    await page.evaluate(()=>{window.releaseCapture?.();delete document.fonts.ready;});
  }
}
async function checkNumberingPolicy(page,origin){
  await page.route(origin+'/feature-test',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><main style="height:650px"></main>'}));
  await page.goto(origin+'/feature-test');
  await page.evaluate(async sample=>{
    const sdk=await import('/client/index.js');
    const options={baseUrl:'/assets/',features:{equationNumbering:false}};
    const expect=(condition,message)=>{if(!condition)throw Error(message)};
    const checkHtml=html=>{
      const root=new DOMParser().parseFromString(html,'text/html');
      expect(root.querySelector('[data-mml-node=math]')&&!root.querySelector('svg[data-labels],[data-mml-node=merror]'),'Expected unnumbered typeset HTML');
    };
    const restricted=await sdk.mountBlockEditor(document.querySelector('main'), options);
    const renderer=await sdk.createBlockRenderer(options);
    const print=await sdk.createPrintRenderer(options);
    const svg=await sdk.createSvgRenderer(options);
    try {
      const input={...sample,equationNumberOffset:7,equationNumberPending:true};
      restricted.loadBlock(input);
      restricted.setEquationNumberPending(true);
      await restricted.settle();
      const doc=restricted.frame.contentDocument;
      const owner=doc.querySelector('#plateMount .inline-formula');
      expect(owner?.querySelector('[data-mml-node=math]')&&!owner.querySelector('svg[data-labels]'),'The live block still has a number');
      owner.dispatchEvent(new doc.defaultView.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
      const menu=doc.querySelector('.variant-menu:not([hidden])');
      expect(menu?.querySelector('[data-edit-formula-source]'),'Expected formula context menu with source editing');
      expect(!menu.querySelector('[data-numbered]'),'Disabled numbering menu still available');
      expect(await restricted.measureEquationNumberCount()===0,'Restricted count is nonzero');
      checkHtml((await restricted.exportBlock()).html);
      const output=await renderer.renderVector(input);
      const formula=output.vectorScene.items.find(item=>item.kind==='svg');
      expect(output.equationNumberCount===0 && formula && !formula.svg.includes('data-labels='),'Restricted vector contains an equation number');
      checkHtml(await print.document(input.document,{widthPt:300},{equationNumberOffset:10}));
      const source='\\begin{align}a&=b\\tag{CUSTOM}\\\\c&=d\\end{align}';
      const vector=await svg.formula({latex:source,fontSizePt:16,display:true});
      const shape=new DOMParser().parseFromString(vector.svg,'image/svg+xml');
      expect(shape.querySelector('path')&&!shape.querySelector('[data-labels],[data-mml-node="merror"]'),'Explicit or automatic equation tag in SVG');
      checkHtml(await print.formula({latex:source,numbered:true},{widthPt:300},{equationNumberOffset:7}));
      const enabled=await sdk.createBlockRenderer({baseUrl:'/assets/'});
      try {
        expect(await enabled.measureEquationNumberCount({...input,equationNumberPending:false})===1,'Restricted editor affected another host');
      } finally { enabled.dispose(); }
    } finally {
      restricted.dispose(); renderer.dispose(); print.dispose(); svg.dispose();
    }
  },data);
}
async function checkRenderedReferences(page,origin){
  const body=['x','y\\notag','z\\tag{D}','\\begin{align}a&=1\\\\b&=2\\tag{B}\\\\c&=3\\end{align}','w'];
  const value=body.map((tex,i)=>{
    const row=equation(tex);
    Object.assign(row.children[1],{id:'term'+i,texLabel:'eq:t'+i});
    return row;
  });
  value.push({type:'p',children:[...body.flatMap((_,i)=>[{text:' See '},
    {type:'tex_reference',command:i===4?'ref':'eqref',keys:['eq:t'+i],children:[{text:''}]}]),{text:'.'}]});
  for(const mode of ['document','block']){
    await page.goto(origin+'/assets/'+mode+'.html?locale=en');
    await page.waitForFunction(()=>!!window.vulgarEditor);
    const result=await page.evaluate(async source=>{
      const e=window.vulgarEditor,layout={widthPt:500};
      const read=root=>Array.from(root.querySelectorAll('.tex-reference-content'),el=>el.textContent);
      const parse=html=>new DOMParser().parseFromString(html,'text/html');
      e.load(source);
      const local=await e.captureLayout(v=>read(v.root));
      // A block envelope retains the host's offset separately from its document.
      const native=()=>e.saveBlock?e.saveBlock().document:e.save();
      const saved=native();
      for(const node of [{type:'p',children:[]},{type:'p',children:[{text:3}]}]){
        const bad=JSON.stringify({version:1,value:[node]});
        let rejected=false;
        try{e.markSaved(e.saveBlock?JSON.stringify({...e.saveBlock(),document:bad}):bad)}
        catch{rejected=true}
        if(!rejected||e.isDirty()||native()!==saved)throw Error('Invalid acknowledgement replaced the saved baseline');
      }
      e.setEquationNumberOffset(7);
      const live=await e.captureLayout(v=>({refs:read(v.root),count:v.equationNumberCount}));
      const print=parse(await e.print(layout,{equationNumberOffset:20}));
      const links=Array.from(print.querySelectorAll('.tex-reference-content'),el=>{
        const href=el.getAttribute('href');
        return href?print.getElementById(href.slice(1))?.dataset.texLabel:null;
      });
      const same=native()===saved&&!e.isDirty()&&(!e.getStyle||e.getStyle().equationNumberOffset===7);
      e.setEquationNumberOffset(null);
      const restored=await e.captureLayout(v=>read(v.root));
      const {createPrintRenderer}=await import('/client/index.js');
      const printer=await createPrintRenderer({baseUrl:'/assets/'});
      try{
        const independent=read(parse(await printer.document(source,layout)));
        return {local,live,printed:read(print),links,same,restored,independent};
      }finally{printer.dispose()}
    },doc(value));
    const local=['(1)','(??)','(D)','(3)','4'];
    assert.deepEqual(result.local,local);
    assert.deepEqual(result.live,{refs:['(8)','(??)','(D)','(10)','11'],count:4});
    assert.deepEqual(result.printed,['(21)','(??)','(D)','(23)','24']);
    assert.deepEqual(result.links,['eq:t0',null,'eq:t2','eq:t3','eq:t4']);
    assert.ok(result.same,'An offset or print operation changed the document');
    assert.deepEqual(result.restored,local);
    assert.deepEqual(result.independent,local);
    // Falling back to literal LaTeX must not consume an automatic number,
    // even if no formula has been successfully typeset yet.
    const valid=equation('a=b');
    valid.children[1].id='after-literal';
    const literal=await page.evaluate(async source=>{
      const editor=window.vulgarEditor;
      editor.load(source);
      const html=await editor.print({widthPt:500},{invalidFormula:'literal'});
      const page=new DOMParser().parseFromString(html,'text/html');
      return Array.from(page.querySelectorAll('.inline-formula'),el=>{
        const tag=el.querySelector('[data-vn-equation-id]')?.getAttribute('data-vn-equation-id');
        return tag?'('+tag+')':el.textContent;
      });
    },doc([equation('\\frac{'),valid]));
    assert.deepEqual(literal,['\\frac{','(1)']);
  }
}
async function checkDocumentNumbering(page,origin){
  for(const enabled of [false,true]){
    await page.goto(origin+'/assets/document.html?locale=en'+(enabled?'':'&equationNumbering=0'));
    await page.waitForFunction(()=>!!window.vulgarEditor);
    const formula=equation('a=b');
    formula.children[1].texLabel='eq:old';
    const value=[{type:'p',children:[{text:'Write here'}]},formula];
    await page.evaluate(async source=>{
      window.vulgarEditor.load(source);await window.vulgarEditor.settle();
    },doc(value));
    const math=page.locator('#textFlow .inline-formula');
    assert.equal(await math.getAttribute('data-tex-label'),enabled?'eq:old':'');
    assert.equal(await math.getAttribute('data-numbered'),String(enabled));
    const latex=await page.evaluate(()=>window.vulgarEditor.exportLatex());
    assert.ok(latex.includes(enabled?'\\begin{equation}':'\\begin{equation*}'));
    assert.equal(latex.includes('\\label{eq:old}'),enabled);
    await math.dispatchEvent('contextmenu',{button:2,clientX:100,clientY:110});
    const menu=page.locator('.variant-menu:visible');
    await menu.waitFor();
    assert.equal(await menu.locator('button[data-numbered]').count(),enabled?2:0);
    await page.keyboard.press('Escape');

    await page.getByRole('button',{name:'Cross-reference',exact:true}).click();
    const dialog=page.getByRole('dialog');
    assert.equal(await dialog.locator('option[value="eqref"]').count(),Number(enabled));
    await dialog.getByRole('button',{name:'Cancel'}).click();

    await page.locator('#textFlow [data-slate-string]').filter({hasText:'Write here'}).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' \\eqref{eq:old} \\ref{sec:intro}');
    const stored=await page.evaluate(()=>JSON.parse(window.vulgarEditor.save()).value);
    const prose=stored[0].children;
    assert.equal(prose.some(node=>node.command==='eqref'),enabled);
    assert.equal(prose.some(node=>node.text?.includes('\\eqref{eq:old}')),!enabled);
    assert.ok(prose.some(node=>node.command==='ref'),'Regular references remain available');
    const original=stored[1].children.find(node=>node.type==='inline_equation');
    assert.equal(original.numbered,true);
    assert.equal(original.texLabel,'eq:old');

    await page.getByRole('button',{name:'Insert display equation',exact:true}).click();
    await page.getByRole('menuitem',{name:'Aligned equations',exact:true}).click();
    const inserted=await page.evaluate(()=>{
      const value=JSON.parse(window.vulgarEditor.save()).value;
      return value.flatMap(block=>block.children).find(node=>node.type==='inline_equation'&&node.id!=='f');
    });
    assert.ok(inserted);
    assert.equal(inserted.numbered,enabled);
    assert.ok(inserted.texExpression.includes(enabled?'\\begin{equation}':'\\begin{align*}'));
    if(!enabled)assert.ok(await page.getByRole('button',{name:'Set label',exact:true}).isDisabled());
  }
}
async function checkDemo(page,origin){
  await page.goto(origin+'/');await page.locator('#status[data-ready]').waitFor();
  const frame=page.frameLocator('#editor iframe');
  await frame.locator('#blockSize').fill('17');
  await page.evaluate(()=>{window.showSaveFilePicker=async()=>{throw new DOMException('cancel','AbortError')}});
  await page.locator('#save').click();
  await page.waitForFunction(()=>window.vulgarDemo.state()==='dirty');
  assert.match(await page.locator('#status').innerText(),/取消/);
  await page.evaluate(()=>{window.showSaveFilePicker=async()=>({createWritable:async()=>({
    async write(value){window.written=JSON.parse(value)},async close(){throw Error('disk full')},async abort(){}
  })})});
  await page.locator('#save').click();
  await page.waitForFunction(()=>window.vulgarDemo.state()==='dirty');
  assert.equal(await page.locator('#status').innerText(),'disk full');
  await page.evaluate(()=>{window.showSaveFilePicker=async()=>({createWritable:async()=>({
    async write(value){window.written=JSON.parse(value)},async close(){}
  })})});
  await page.locator('#save').click();
  await page.waitForFunction(()=>window.vulgarDemo.state()==='clean');
  assert.equal(await page.evaluate(()=>window.written.fontSize),17);
  await page.locator('#sample').selectOption('blank');
  await page.locator('#save:enabled').waitFor();
  assert.equal(await frame.locator('#blockSize').inputValue(),'17');
}
(async()=>{
  const server=await startDemoServer();let browser;
  try{
    const origin='http://127.0.0.1:'+server.address().port;
    browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||undefined,headless:true});
    for(const test of [checkSDK,checkBridge,checkNumberingPolicy,checkDocumentNumbering,checkRenderedReferences,checkDemo]){
      const page=await browser.newPage();page.setDefaultTimeout(20000);
      const errors=[];page.on('pageerror',error=>errors.push(error.message));
      await page.route('**/*',route=>{
        const url=new URL(route.request().url());
        if(url.origin!==origin)return route.abort();
        if(test===checkBridge&&url.pathname==='/document.html')
          return route.fulfill({path:path.resolve(__dirname,'../dist/powerpoint/document.html'),contentType:'text/html; charset=utf-8'});
        if(url.pathname.startsWith('/vulgar-sdk/'))return route.continue({url:origin+'/assets/'+url.pathname.slice(12)+url.search});
        return route.continue();
      });
      try{await test(page,origin);assert.deepEqual(errors,[]);console.log('PASS '+test.name)}
      catch(error){console.error(errors.slice(0,4));throw error}
      finally{await page.close()}
    }
  }finally{await browser?.close();server.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
