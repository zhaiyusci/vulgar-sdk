// SPDX-License-Identifier: GPL-3.0-or-later
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {chromium}=require('playwright');
const {createDemoServer}=require('./demo.cjs');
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
      editor.setFontCatalog(['Test Font','Test Font','Test (CJK)']);
      assert(document.querySelectorAll('#bodyFonts option').length===2,'Font catalog');
      const changes=[];
      const off=editor.onStyleChange(style=>changes.push(style.fontSize));
      const field=document.getElementById('blockSize');
      field.value='20';field.dispatchEvent(new Event('input',{bubbles:true}));off();
      field.value='22';field.dispatchEvent(new Event('input',{bubbles:true}));
      assert(changes.join()==='20','Style notification did not unsubscribe');
      editor.markSaved(saved);assert(editor.isDirty(),'Late save erased changes');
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

  let releaseRenderer;
  const pause=new Promise(resolve=>{releaseRenderer=resolve});
  const vectorFrame=url=>url.pathname==='/vulgar-sdk/block-svg.html';
  await page.route(vectorFrame,async route=>{await pause;await route.fallback()});
  try{
    await page.evaluate(()=>{window.replies.length=0});
    const requested=page.waitForRequest(request=>vectorFrame(new URL(request.url())));
    await page.locator('#officeSave').click();await requested;
    await post({type:'error',session:session-1,message:'Stale Office reply'});
    assert.equal(await page.locator('#officeSave').isDisabled(),true);
    await post({type:'error',session,message:'Retry'});
    await page.getByText('Edited Draft text',{exact:true}).click();
    await page.keyboard.press('End');await page.keyboard.insertText(' after retry');
    await page.locator('#officeSave').click();
    releaseRenderer();await wait('save');
    const retry=await page.evaluate(()=>({
      replies:window.replies.map(reply=>reply.type),
      latex:window.replies.find(reply=>reply.type==='save').data.latex,
      locked:document.body.inert,
    }));
    assert.deepEqual(retry.replies,['saveStarted','saveStarted','save']);
    assert.match(retry.latex,/Edited Draft text after retry/);
    assert.equal(retry.locked,true,'Superseded export unlocked the active retry');
  }finally{
    releaseRenderer();
    await page.unroute(vectorFrame);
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
      expect(root.querySelector('mjx-math')&&!root.querySelector('mjx-labels,mjx-merror'),'Expected unnumbered typeset HTML');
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
      expect(owner?.querySelector('mjx-math')&&!owner.querySelector('mjx-labels'),'The live block still has a number');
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
  const server=createDemoServer();let browser;
  try{
    await once(server.listen(0,'127.0.0.1'),'listening');
    const origin='http://127.0.0.1:'+server.address().port;
    browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||undefined,headless:true});
    for(const test of [checkSDK,checkBridge,checkNumberingPolicy,checkDocumentNumbering,checkDemo]){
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
