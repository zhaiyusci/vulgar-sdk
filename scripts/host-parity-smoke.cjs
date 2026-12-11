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
  await post({type:'initialize',session:1,data:{kind:'document',document:null,latex:'x'}});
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
    for(const test of [checkSDK,checkBridge,checkDemo]){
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
