// SPDX-License-Identifier: GPL-3.0-or-later
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {startDemoServer} = require('./demo.cjs');

const inline = (id, texExpression) => ({id, type:'inline_equation', texExpression, children:[{text:''}]});
const source = letter => JSON.stringify({version:1, typography:{
  bodyFont:'Times New Roman, SimSun, serif', bodyPt:10, mathPt:null, mathFont:'mathjax-noto',
}, value:[
  {type:'p',children:[{text:'中文 gy ',underline:true},inline('define','\\newcommand{\\sdkLetter}{'+letter+'}\\sdkLetter'),
    {text:' = '},inline('use','\\sdkLetter'),{text:' 结果。',italic:true}]},
  {type:'p',children:[{text:'第二行 '},inline('fraction','\\frac{a}{b}+\\sqrt{\\frac{a}{b}}'),{text:' end',strikethrough:true}]},
  ...Array.from({length:8},(_,i)=>({type:'p',children:[{text:'Line '+(i+1)+' • 正文 '+('abcd '.repeat(8))}]})),
]});

async function inspect(page,kind,widthPt) {
  return page.evaluate(async ({kind,widthPt})=>{
    const editor=window.vulgarEditor;
    await editor.settle();
    await document.fonts.ready;
    const root=document.querySelector('[data-slate-editor]');
    const first=root.querySelector('[data-slate-string]');
    if(!first||getComputedStyle(first).webkitTextFillColor==='rgba(0, 0, 0, 0)'||
       document.querySelector('[data-vn-ink],[data-vn-paint],[data-vn-source]'))throw Error('Editor text was replaced or hidden');
    const live=root.getBoundingClientRect();
    const count=()=>document.querySelectorAll('iframe[title="PDF preparation"]').length;
    const calls={math:0,frames:0};
    const runtime=MathJax.typesetPromise;
    MathJax.typesetPromise=function(...args) { calls.math++;return runtime.apply(this,args); };
    const observer=new MutationObserver(records=>{
      for (const {addedNodes} of records) for (const node of addedNodes)
        if (node.nodeName==='IFRAME') calls.frames++;
    });
    observer.observe(document.body,{subtree:true,childList:true});
    try {
      const layout=await editor.exportLayout();
      const print=await editor.print({widthPt});
      const paged=await editor.exportLayout({widthPt,heightPt:84});
      if (kind==='block') {
        const cropped=await editor.print({widthPt:widthPt-2*layout.paddingPt});
        if (!cropped.includes('data-vn-page')) throw Error('Missing unpadded layout');
        await editor.exportVectorBlock();
      }
      const page=layout.pages[0];
      const parsed=new DOMParser().parseFromString(page.svg,'image/svg+xml');
      if(parsed.querySelector('text')?.getAttribute('text-decoration')!=='underline'||
        !parsed.querySelector('text[text-decoration~="line-through"]'))
        throw Error('Text lost its native decoration during export');
      // Compare the exported line fragments to the text a reader sees in
      // the editable DOM, independently of how the file is serialized.
      const runs=Array.from(parsed.querySelectorAll('text')).filter(el=>!el.closest('svg.inline-formula'));
      const nodes=Array.from(root.querySelectorAll('[data-slate-string]'),el=>el.firstChild);
      const style=getComputedStyle(root);
      const zoom=Number(root.closest('[data-editor-zoom]').dataset.editorZoom)/100;
      const factor=.75/zoom;
      const left=live.left+(parseFloat(style.paddingLeft)+parseFloat(style.borderLeftWidth)-root.scrollLeft)*zoom;
      const top=live.top+(parseFloat(style.paddingTop)+parseFloat(style.borderTopWidth)-root.scrollTop)*zoom;
      const range=document.createRange();
      const sample=document.createElement('div'),mark=document.createElement('span');
      sample.style.cssText='position:fixed;top:0;left:-1500px;visibility:hidden;white-space:nowrap';
      mark.style.cssText='display:inline-block;vertical-align:baseline;width:0;height:0';
      sample.append('H',mark);document.body.append(sample);
      let index=0,from=0;
      const screen=[],body=[];
      try{
        for(const run of runs){
          while(index<nodes.length&&from===nodes[index].length){index++;from=0;}
          const node=nodes[index],s=run.textContent;
          if(!node||node.data.slice(from,from+s.length)!==s)throw Error('Line does not match editor text '+s);
          const font=getComputedStyle(node.parentElement);
          range.setStart(node,from);range.setEnd(node,from+s.length);
          const r=range.getBoundingClientRect();
          from+=s.length;
          for(const prop of ['fontFamily','fontWeight','fontSize','fontStyle'])sample.style[prop]=font[prop];
          range.selectNodeContents(sample.firstChild);
          const base=mark.getBoundingClientRect().top-range.getBoundingClientRect().top;
          const actual=[(r.left-left)*factor,(r.top-top)*factor+base*.75,r.width*factor];
          const saved=['x','y','textLength'].map(a=>Number(run.getAttribute(a)));
          if(actual.some((v,i)=>Math.abs(v-saved[i])>.04))
            throw Error('Text coordinates '+JSON.stringify({s,actual,saved,zoom}));
          screen.push([node.data.slice(from-s.length,from),font.fontFamily,Number(font.fontWeight)]);
          body.push([s,run.getAttribute('font-family'),Number(run.getAttribute('font-weight'))]);
        }
        if(from!==nodes[index]?.length||index!==nodes.length-1)throw Error('Missing editor text at end');
      }finally{sample.remove();}
      const glyphs=parent=>Array.from(parent.querySelectorAll('use'),el=>el.dataset.c);
      const paths=parent=>Array.from(parent.querySelectorAll('path'),el=>el.getAttribute('d'));
      const crosslinks=Array.from(parsed.querySelectorAll('use'),el=>!!parsed.getElementById(el.href.baseVal.slice(1)));
      return {calls,frames:count(),body,screen,sameLayer:first===root.querySelector('[data-slate-string]'),
        sameGlyphs:JSON.stringify(glyphs(root))===JSON.stringify(glyphs(parsed)),
        samePaths:JSON.stringify(paths(root))===JSON.stringify(paths(parsed)),
        letters:glyphs(parsed).slice(0,2),resolved:crosslinks.length>0&&crosslinks.every(Boolean),
        sameHtml:print===layout.html,exact:layout.html.includes(page.svg),markup:page.svg,html:layout.html,
        pageCount:paged.pages.length,allPages:paged.pages.every(p=>paged.html.includes(p.svg))};
    } finally { MathJax.typesetPromise=runtime;observer.disconnect(); }
  },{kind,widthPt});
}

async function check(browser,origin,kind) {
  const page=await browser.newPage({viewport:{width:1400,height:930}});
  const errors=[];
  page.on('pageerror',error=>errors.push(String(error)));
  await page.addInitScript(()=>{
    const serialize=XMLSerializer.prototype.serializeToString;
    window.drawings=0;
    XMLSerializer.prototype.serializeToString=function(node){
      if(node?.localName==='svg')window.drawings++;
      return serialize.call(this,node);
    };
  });
  await page.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  await page.goto(origin+'/assets/'+kind+'.html');
  await page.waitForFunction(()=>window.vulgarEditor?.version===1&&window.ready);
  const widthPt=204.82;
  async function load(letter) {
    await page.evaluate(async ({kind,widthPt,document})=>{
      const e=window.vulgarEditor;
      if (kind==='block') e.loadBlock({layoutWidthPt:widthPt,paddingPt:3.2,document});
      else {e.setWidth(widthPt);e.load(document);}
      await e.settle();
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    },{kind,widthPt,document:source(letter)});
  }
  await load('q');
  let reference;
  for (const scale of [100,1500,50,100]) {
    await page.locator('#documentZoomDock select').selectOption(String(scale));
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const result=await inspect(page,kind,widthPt);
    const context=kind+' '+scale+'%';
    assert.deepEqual(result.calls,{math:0,frames:0},context);
    assert.equal(result.frames,0);
    assert.ok(result.sameLayer,context+' replaced the displayed text during export');
    assert.deepEqual(result.letters,['1D45E','1D45E']);
    assert.deepEqual(result.screen,result.body,context+' text runs');
    assert.ok(result.screen.length>=10);
    assert.ok(result.samePaths&&result.sameGlyphs&&result.resolved,context+' math');
    assert.ok(result.sameHtml&&result.exact&&result.pageCount>1&&result.allPages,context+' sheet serialization');
    assert.doesNotMatch(result.html,/<(?:script|iframe|mjx-container|foreignObject)\b|data-vn-(?:paint|source|ink)\b/i);
    reference??=result.markup;
    if (reference!==result.markup) {
      let i=0;
      while (reference[i]===result.markup[i]) i++;
      assert.fail(context+' changed the exported coordinates at '+i+'\n'+
        [reference,result.markup].map(s=>s.slice(Math.max(0,i-50),i+60)).join('\n'));
    }
  }
  await load('r');
  const edited=await inspect(page,kind,widthPt);
  assert.deepEqual(edited.letters,['1D45F','1D45F']);
  assert.ok(edited.markup!==reference);
  await checkComposition(page,kind);
  await checkParagraphReflow(page,kind);
  await checkDisplayCaret(page,kind);
  await checkZoomedEditing(page,kind);
  await checkRapidNavigation(page,kind);
  await checkOverflow(page,kind);
  if (kind==='document') {
    await checkLongDocument(page);
    await checkLocalEditing(page);
    await checkReload(page);
    await checkInterruptedLayout(page);
    await checkTable(page,browser);
  }
  assert.deepEqual(errors,[]);
  await page.close();
}

async function checkComposition(page,kind) {
  const input=page.locator('[data-slate-string]').first();
  await input.click({position:{x:5,y:6}});
  await page.keyboard.press('Control+Home');
  const session=await page.context().newCDPSession(page);
  try {
    await session.send('Input.imeSetComposition',{text:'ceshi',selectionStart:5,selectionEnd:5});
    const composing=await input.evaluate(el=>({text:el.textContent,hidden:!!el.closest('[data-vn-paint]'),
      fill:getComputedStyle(el).webkitTextFillColor}));
    assert.match(composing.text,/^ceshi中文/);
    assert.equal(composing.hidden,false);
    assert.notEqual(composing.fill,'rgba(0, 0, 0, 0)');
    await session.send('Input.insertText',{text:'测试'});
    for (const [key,expected] of [[null,'测试中文'],['Control+z','中文'],['Control+y','测试中文']]) {
      if(key)await page.keyboard.press(key);
      await page.waitForFunction(prefix=>document.querySelector('[data-slate-string]')?.textContent.startsWith(prefix),expected);
      const match=await page.evaluate(async()=>{
        const layout=await window.vulgarEditor.exportLayout();
        const exported=new DOMParser().parseFromString(layout.pages[0].svg,'image/svg+xml').querySelector('text');
        const text=document.querySelector('[data-slate-string]').textContent;
        return exported.textContent===text&&!document.querySelector('[data-vn-ink],[data-vn-paint]');
      });
      assert.ok(match,kind+' input '+key);
    }
  } finally {await session.detach();}
}

async function checkParagraphReflow(page,kind) {
  // Shift a paragraph containing a fraction and styled text by several
  // lines. A fresh full measurement must produce exactly the same page.
  const before=await page.evaluate(async()=>{
    const layout=await window.vulgarEditor.exportLayout();
    return layout.heightPt;
  });
  await page.keyboard.insertText('换行后核对上一段与下一段的基线。'.repeat(5));
  const check=await page.evaluate(async()=>{
    const editor=window.vulgarEditor;
    await editor.settle();
    const partial=await editor.exportLayout();
    const screen=document.querySelector('[data-slate-editor]').innerText;
    window.dispatchEvent(new Event('resize'));
    const fresh=await editor.exportLayout();
    return {same:partial.html===fresh.html,screen:screen===document.querySelector('[data-slate-editor]').innerText,
      height:fresh.heightPt};
  });
  assert.ok(check.height>before+10,kind+' paragraph failed to reflow');
  assert.ok(check.same&&check.screen,kind+' incremental and full layouts differ');
}

async function checkDisplayCaret(page,kind) {
  const source=JSON.stringify({version:1,value:[{type:'p',children:[
    {text:''},{...inline('show','c=\\sqrt{a^2+b^2}=5'),display:true,numbered:true},{text:''},
  ]}]});
  const first=await page.evaluate(async({source,kind})=>{
    const e=window.vulgarEditor;
    if(kind==='block')e.loadBlock({document:source,layoutWidthPt:330,paddingPt:8});
    else {e.setWidth(330);e.load(source);}
    await e.settle();
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    const {html}=await e.exportLayout();
    window.drawings=0;
    return html;
  },{source,kind});
  for(const scale of [1500,100]){
    await page.locator('#documentZoomDock select').selectOption(String(scale));
    const data=await page.evaluate(async()=>{
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      const {html}=await vulgarEditor.exportLayout();
      return {html,copies:window.drawings};
    });
    assert.ok(data.html===first,kind+' caret changed the displayed formula');
    assert.equal(data.copies,0,kind+' caret triggered another formula export');
  }
}

async function checkZoomedEditing(page,kind) {
  const source=JSON.stringify({version:1,value:[{type:'p',children:[
    {text:'Heading 正文和 Latin 字符一同测试，'},inline('zoom','a+b'),{text:' end'},
  ]}]});
  const idle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const zoom=async scale=>{await page.locator('#documentZoomDock select').selectOption(String(scale));await idle();};
  const input=async key=>{for(let n=0;n<16;n++)await page.keyboard.press(key);await idle();};
  await page.evaluate(async({kind,source})=>{
    const e=window.vulgarEditor;
    if(kind==='block')e.loadBlock({document:source,layoutWidthPt:420,paddingPt:4});
    else {e.setWidth(420);e.load(source);}
    await e.settle();
  },{kind,source});
  const visible=async (step,math=true)=>{
    await idle();
    const result=await page.evaluate(math=>{
      const view=document.getElementById('blockViewport')??document.getElementById('preview');
      const area=view.getBoundingClientRect();
      const marker=document.querySelector(math?'.math-caret:not([hidden])':'[data-slate-editor] [data-slate-string]');
      const r=marker.getBoundingClientRect(),input=document.getElementById('mathInput');
      const ime=input.getBoundingClientRect();
      return {inside:r.left>=area.left-1&&r.left<area.left+view.clientWidth+1&&r.top>=area.top-1&&r.top<=area.top+view.clientHeight+1,
        aligned:!math||input===document.activeElement&&Math.abs(ime.left-r.left)<1.5&&Math.abs(ime.top-r.top)<1.5};
    },math);
    assert.deepEqual(result,{inside:true,aligned:true},kind+' at 1500% '+step);
  };
  const top=page.locator('[data-slate-editor] [data-slate-string]').first();
  await top.click({position:{x:4,y:5}});await page.keyboard.press('Control+Home');
  await zoom(1500);await input('x');await input('Backspace');
  await visible('back to start of paragraph',false);
  await zoom(100);
  await page.locator('[data-math-id="zoom"]').focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(()=>document.activeElement.id==='mathInput');
  await page.keyboard.press('End');await idle();
  await zoom(1500);await visible('after zoom');
  await input('x');await visible('after insertion');
  for(const key of ['Home','End','ArrowLeft','ArrowRight']){
    await page.keyboard.press(key);await visible(key);
  }
  await input('Backspace');await visible('after deletion');
  await zoom(100);
  const saved=await page.evaluate(kind=>JSON.parse(kind==='block'?vulgarEditor.saveBlock().document:vulgarEditor.save()).value[0],kind);
  assert.deepEqual(saved.children.map(n=>n.texExpression??n.text),JSON.parse(source).value[0].children.map(n=>n.texExpression??n.text));
}

// Committing CJK text may change the width and line of a composition.
// Check the native caret in the actual SDK frame after each conversion.
async function checkZoomedComposition(browser,origin,kind) {
  const page=await browser.newPage({viewport:{width:1440,height:1000},locale:'zh-CN'});
  const session=await page.context().newCDPSession(page);
  try{
    await page.goto(origin+'/assets/render.html');
    await page.evaluate(async kind=>{
      const sdk=await import('/client/index.js');
      const host=document.createElement('main');
      host.style.cssText='position:fixed;inset:0';
      document.body.append(host);
      const mount=kind==='block'?sdk.mountBlockEditor:sdk.mountDocumentEditor;
      const e=window.editor=await mount(host,{baseUrl:'/assets/',locale:'zh-CN'});
      const source=JSON.stringify({version:1,value:[{type:'p',children:[{text:'Heading 0 '+ '正文和 Latin 字符一同测试，'.repeat(3)}]}]});
      if(kind==='block')e.loadBlock({document:source,layoutWidthPt:360,paddingPt:0,fontSize:12,bodyFont:'Times New Roman, SimSun, serif',mathFont:'mathjax-noto'});
      else {e.setWidth(440);e.load(source);}
      await e.settle();
    },kind);
    const frame=page.frames().find(f=>f.url().includes('/assets/'+kind+'.html'));
    const idle=()=>frame.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await frame.locator('[data-slate-string]').first().click({position:{x:6,y:6}});
    await page.keyboard.press('Control+Home');
    await frame.locator('#documentZoomDock select').selectOption('1500');
    await idle();
    let expected='';
    for(const [keys,word] of [
      ['gongshi','公式'],['zhengwen','正文'],['zhongwen','中文'],['shuru','输入'],
      ['bianji','编辑'],['ceshi','测试'],['weizhi','位置'],['kaiqi','开启'],
      ['jisuan','计算'],['jiaodu','角度'],['juli','距离'],['fenmu','分母'],
    ]){
      for(const k of [1,3,keys.length]){
        await session.send('Input.imeSetComposition',{text:keys.slice(0,k),selectionStart:k,selectionEnd:k});
        await idle();
      }
      await session.send('Input.insertText',{text:word});
      await idle();
      expected+=word;
      const current=await frame.evaluate(()=>{
        const port=document.getElementById('blockViewport')??document.getElementById('preview');
        const box=port.getBoundingClientRect(),selection=getSelection();
        const r=selection.getRangeAt(0).getBoundingClientRect();
        const x=r.left-box.left-port.clientLeft,y=r.top-box.top-port.clientTop;
        return {text:document.querySelector('[data-slate-string]').textContent,
          visible:selection.isCollapsed&&r.height>0&&x>=-1&&x<port.clientWidth+1&&y+r.height>0&&y<port.clientHeight};
      });
      assert.ok(current.text.startsWith(expected+'Heading 0 '));
      assert.ok(current.visible,kind+' at 1500% lost the IME caret after '+word);
    }
    await page.evaluate(()=>window.editor.dispose());
  }finally{
    await session.detach();
    await page.close();
  }
}

async function checkRapidNavigation(page,kind) {
  const source=JSON.stringify({version:1,value:[{type:'p',children:[
    {text:'ABC'},inline('nav','a+b'),{text:' end'},
  ]}]});
  await page.evaluate(async({kind,source})=>{
    const e=window.vulgarEditor;
    if(kind==='block')e.loadBlock({document:source,layoutWidthPt:420,paddingPt:4});
    else {e.setWidth(420);e.load(source);}
    await e.settle();
  },{kind,source});
  const read=()=>page.evaluate(async kind=>{
    const e=window.vulgarEditor;
    await e.settle();
    const node=JSON.parse(kind==='block'?e.saveBlock().document:e.save()).value[0];
    return {content:node.children.map(c=>c.texExpression??c.text),selected:!!document.querySelector('[data-formula-selected=true]')};
  },kind);
  await page.locator('[data-slate-editor] [data-slate-string]').first().click({position:{x:4,y:5}});
  const initial={content:['ABC','a+b',' end'],selected:false};
  for(const [keys,first,last=' end'] of [
    [['Shift+ArrowRight','ArrowLeft','x'],'xABC'],
    [['Shift+ArrowRight','ArrowRight','x'],'AxBC'],
    [['Shift+ArrowRight','Delete'],'BC'],
    [['Shift+ArrowRight','ArrowRight','Delete'],'AC'],
    [['Control+a','Control+Home','x'],'xABC'],
    [['Control+a','Control+End','Backspace'],'ABC',' en'],
  ]){
    await page.keyboard.press('Control+Home');
    await page.evaluate(()=>vulgarEditor.settle());
    // Keep these events back-to-back so a delayed selectionchange can race the edit.
    for(const key of keys)await page.keyboard.press(key);
    const label=kind+' '+keys.join(' ');
    assert.deepEqual(await read(),{content:[first,'a+b',last],selected:false},label);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await read(),initial,label+' undo');
  }
}

async function checkOverflow(page,kind) {
  const document=JSON.stringify({version:1,value:[{type:'p',children:[
    {text:''},inline('wide','\\text{'+('abcdefghijk'.repeat(8))+'}'),{text:''},
  ]}]});
  const results=await page.evaluate(async ({kind,document})=>{
    const e=window.vulgarEditor;
    if(kind==='block')e.loadBlock({document,layoutWidthPt:120,paddingPt:0});
    else {e.setWidth(120);e.load(document);}
    await e.settle();
    const operations=[()=>e.exportLayout(),()=>e.print({widthPt:120}),()=>e.print({widthPt:125})];
    if(kind==='block')operations.push(()=>e.exportVectorBlock());
    const errors=[];
    for(const run of operations){
      try{await run();errors.push('Clipped sheet');}
      catch(e){errors.push(e.message);}
    }
    return errors;
  },{kind,document});
  for(const message of results)assert.match(message,/formula is wider/);
}

// A host can reuse an editor for many files. Keep neither retired MathJax
// drawings nor the previous file's undo batch when the document changes.
async function checkReload(page){
  const small=[{id:'only',type:'p',children:[{text:'Small'}]}];
  const large=Array.from({length:40},(_,i)=>({
    ...(i?{id:'paragraph'+i}:{}),type:'p',children:[
      {text:'Line '+i+' '},inline('reload'+i,'\\sqrt{\\frac{a}{b}}'),{text:'.'},
    ],
  }));
  const load=value=>page.evaluate(async value=>{
    const e=window.vulgarEditor,typeset=MathJax.typesetPromise;
    let calls=0;
    MathJax.typesetPromise=function(...args){
      if(args[0]?.[0]?.matches('.math-render-stage'))calls++;
      return typeset.apply(this,args);
    };
    try{e.load(JSON.stringify({version:1,value}));await e.settle();}
    finally{MathJax.typesetPromise=typeset;}
    return {
      calls,saved:JSON.parse(e.save()).value,
      formulas:document.querySelectorAll('#plateMount .inline-formula mjx-container > svg').length,
      stale:Array.from(MathJax.startup.document.math).filter(m=>m.typesetRoot&&!m.typesetRoot.isConnected).length,
    };
  },value);
  const saved=()=>page.evaluate(()=>JSON.parse(vulgarEditor.save()).value);
  const first=page.locator('[data-slate-editor] [data-slate-string]').first();
  const press=async key=>{
    await page.keyboard.press(key);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  };
  const start=await load(small);
  let rows=large;
  for(let round=0;round<2;round++){
    const opened=await load(rows);
    assert.equal(opened.formulas,large.length);
    // The same editor must still track distant groups after replacing a
    // multi-group document with one line and then a new multi-group one.
    if(round){
      const slider=page.locator('#documentZoomDock select');
      await slider.selectOption('1500');
      const visible=await page.evaluate(async()=>{
        const view=document.getElementById('preview');
        const first=document.querySelector('[data-math-id="reload0"]');
        const last=document.querySelector('[data-math-id="reload39"]');
        const frame=()=>new Promise(requestAnimationFrame);
        const shown=node=>node.querySelector('mjx-container > svg > g').getBoundingClientRect().width>0;
        const results=[];
        for(const target of [first,last,first]){
          target.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
          await frame();await frame();
          results.push([shown(first),shown(last)]);
        }
        view.scrollTo({top:0,left:0,behavior:'instant'});
        return results;
      });
      await slider.selectOption('100');
      assert.deepEqual(visible,[[true,false],[false,true],[true,false]],'Lost formula paint tracking after reload');
    }
    assert.equal(opened.calls,1,'Repeated identical expressions were typeset more than once');
    assert.ok(opened.saved[0].id,'Missing paragraph ID after loading');
    assert.doesNotMatch(JSON.stringify(opened.saved),/"_id":/);
    for(const [i,row] of opened.saved.entries()){
      if(rows[i].id)assert.equal(row.id,rows[i].id);
      assert.equal(row.children[1].id,'reload'+i);
      assert.ok(row.children[1].snapshot);
    }
    rows=opened.saved;
    const isolated=await page.evaluate(()=>{
      const drawings=[...document.querySelectorAll('#plateMount .inline-formula mjx-container > svg')];
      const paths=drawings.flatMap(svg=>[...svg.querySelectorAll('defs > path[id]')]);
      const ids=new Set(paths.map(path=>path.id));
      return paths.length>0&&ids.size===paths.length&&drawings.every(svg=>
        [...svg.querySelectorAll('use')].every(use=>svg.contains(document.getElementById(use.href.baseVal.slice(1)))));
    });
    assert.ok(isolated,'Repeated expressions shared glyph IDs or used another SVG’s glyphs');
    if(!round){
      await page.locator('[data-math-id="reload1"]').click();
      await page.waitForFunction(()=>document.activeElement.id==='mathInput');
      await press('End');await press('x');
      const changed=await page.evaluate(async()=>{
        const e=vulgarEditor;await e.settle();
        const items=JSON.parse(e.save()).value;
        const sheet=await e.exportLayout();
        return {
          edits:items.filter(row=>row.children[1].texExpression.includes('x')).map(row=>row.children[1].id),
          glyphs:[0,1,2].map(i=>document.querySelectorAll('[data-math-id="reload'+i+'"] [data-mml-node="mi"]').length),
          exported:sheet.pages.filter(p=>p.svg.includes('1D465')).length,
        };
      });
      assert.deepEqual(changed,{edits:['reload1'],glyphs:[2,3,2],exported:1});
    }
    await first.click({position:{x:3,y:6}});
    await press('Control+Home');await press('x');
    assert.equal((await saved())[0].children[0].text,'xLine 0 ');
    const closed=await load(small);
    assert.equal(closed.formulas,0);
    assert.equal(closed.stale,start.stale,'MathJax retained detached formula drawings after switching files');
    await first.click({position:{x:3,y:6}});
    await press('Control+Home');await press('Control+z');
    assert.deepEqual(await saved(),start.saved,'Undo reached the previous document');
    for(const [key,text] of [['y','ySmall'],['Control+z','Small'],['Control+y','ySmall']]){
      await press(key);
      assert.equal((await saved())[0].children[0].text,text,'Reload then '+key);
    }
  }
  const duplicate=await load([small[0],small[0]]);
  assert.equal(duplicate.saved[0].id,'only');
  assert.ok(duplicate.saved[1].id&&duplicate.saved[1].id!=='only','Duplicate ID on fallback path');
}

// A long typeset pass must yield to input without making a partial document
// exportable. Force a pending event instead of assuming a particular CPU speed.
async function checkInterruptedLayout(page){
  const original=JSON.stringify({version:1,value:Array.from({length:24},(_,i)=>({
    type:'p',children:[{text:'Before '+i},inline('old'+i,'\\sqrt{a+'+i+'}'),{text:'.'}],
  }))});
  const stats=await page.evaluate(async({original,replacement})=>{
    const e=vulgarEditor,descriptor=Object.getOwnPropertyDescriptor(navigator,'scheduling');
    const typeset=MathJax.typesetPromise;
    let calls=0,atSwitch,replace;
    Object.defineProperty(navigator,'scheduling',{configurable:true,value:{isInputPending:()=>calls===1}});
    MathJax.typesetPromise=async function(...args){
      const result=await typeset.apply(this,args);
      if(args[0]?.[0]?.matches('.math-render-stage')&&++calls===1){
        const swap=()=>{atSwitch=calls;e.load(replacement);};
        replace=window.scheduler?.postTask?window.scheduler.postTask(swap,{priority:'user-blocking'}):
          new Promise(resolve=>setTimeout(()=>{swap();resolve();},0));
      }
      return result;
    };
    try{
      e.load(original);
      const stale=await e.exportLayout().then(()=>true,()=>false);
      await replace;await e.settle();
      const result=await e.exportLayout();
      return {atSwitch,stale,old:result.html.includes('Before '),fresh:result.html.includes('1D45F'),
        count:document.querySelectorAll('#plateMount .inline-formula mjx-container svg').length,
        stages:document.querySelectorAll('.math-render-stage').length};
    }finally{
      MathJax.typesetPromise=typeset;
      if(descriptor)Object.defineProperty(navigator,'scheduling',descriptor);
      else delete navigator.scheduling;
    }
  },{original,replacement:source('r')});
  assert.deepEqual(stats,{atSwitch:1,stale:false,old:false,fresh:true,count:3,stages:0},'Load during math typesetting');
}

// Count work on trusted input. Wall-clock limits are too noisy for CI.
async function checkLocalEditing(page) {
  const definition=letter=>'\\newcommand{\\sdkLetter}{'+letter+'}\\sdkLetter';
  const rows=Array.from({length:96},(_,i)=>({type:'p',children:[
    {text:'P'+i+' 正文 '},inline('key'+i,i===0?definition('q'):i===95?'\\sdkLetter':i===2?'\\ce{H2O}':'\\sqrt{\\frac{a}{b}}'),{text:' end'},
  ]}));
  const idle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await page.evaluate(async text=>{
    const e=window.vulgarEditor;
    // Appending a paragraph probes the next sibling. Formatting a caught
    // missing-path error with the entire editor for each row is quadratic.
    const stringify=JSON.stringify;
    let editorDumps=0;
    JSON.stringify=function(value,...rest){
      if(Array.isArray(value?.operations)&&Array.isArray(value.children)&&typeof value.apply==='function')editorDumps++;
      return stringify.call(this,value,...rest);
    };
    try{e.setWidth(255);e.load(text);await e.settle();}
    finally{JSON.stringify=stringify;}
    if(editorDumps>2)throw Error('Loading 96 paragraphs serialized the editor '+editorDumps+' times');
    const byId=id=>document.querySelector('[data-math-id="'+id+'"]');
    const svg=id=>byId(id)?.querySelector('mjx-container > svg');
    const calls={typeset:0,validate:0,measure:0};
    let snapshots=0,active='key1';
    JSON.stringify=function(value,...rest){
      if(value?.cursor&&value?.root)snapshots++;
      return stringify.call(this,value,...rest);
    };
    const draw=MathJax.typesetPromise,validate=MathJax.tex2svgPromise,style=window.getComputedStyle;
    MathJax.typesetPromise=function(...args){calls.typeset++;return draw.apply(this,args);};
    MathJax.tex2svgPromise=function(...args){calls.validate++;return validate.apply(this,args);};
    window.getComputedStyle=function(element,...args){
      if(element?.matches?.('.inline-formula')&&element.dataset.mathId!==active)calls.measure++;
      return style.call(this,element,...args);
    };
    window.editCheck={
      reset(id='key1'){calls.typeset=calls.validate=calls.measure=snapshots=0;active=id;},
      snapshots(){return snapshots;},
      read(){return {...calls};},
      svg,
      stop(){JSON.stringify=stringify;MathJax.typesetPromise=draw;MathJax.tex2svgPromise=validate;window.getComputedStyle=style;},
    };
  },JSON.stringify({version:1,value:rows}));
  try{
    const reset=()=>page.evaluate(()=>editCheck.reset());
    const counts=()=>page.evaluate(()=>editCheck.read());
    const first=page.locator('[data-slate-string]').first();
    await first.click({position:{x:6,y:6}});
    await page.keyboard.press('Control+Home');
    await idle();await reset();
    for(const key of ['x','Backspace','x','Backspace','ArrowRight','ArrowLeft','Enter','Backspace']){
      await page.keyboard.press(key);await idle();
    }
    const prose=await counts();
    assert.equal(prose.typeset,0,'Prose edits rerendered math');
    assert.equal(prose.validate,0,'Prose edits replayed raw TeX');
    assert.ok(prose.measure<10,'A paragraph edit remeasured the entire document');
    await reset();
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('Shift+ArrowRight');
    for(const bold of [true,false]){
      // Do not wait for Slate's debounced selectionchange before the shortcut.
      await page.keyboard.press('Control+b');
      await page.waitForFunction(enabled=>{
        const start=document.querySelector('#textFlow [data-slate-string]');
        return start.textContent.startsWith('P')&&(Number(getComputedStyle(start).fontWeight)>=600)===enabled;
      },bold);
      await idle();
    }
    assert.deepEqual(await counts(),{typeset:0,validate:0,measure:0},'A text mark scanned unrelated equations');
    assert.equal(await page.evaluate(()=>editCheck.snapshots()),0,'A text mark serialized formulas');
    await page.keyboard.press('ArrowLeft');await idle();
    await page.locator('[data-math-id="key1"]').click();
    await page.keyboard.press('End');await idle();await reset();
    await page.keyboard.press('x');
    await page.waitForFunction(()=>editCheck.svg('key1')?.querySelectorAll('[data-mml-node="mi"]').length===3);
    await idle();
    const inserted=await counts();
    assert.equal(inserted.typeset,1,'A math key should redraw one formula');
    assert.equal(inserted.validate,0,'An ordinary math key replayed distant definitions');
    assert.equal(inserted.measure,0,'A math key measured unrelated formulas');
    await reset();
    for(const key of ['ArrowLeft','ArrowRight']){await page.keyboard.press(key);await idle();}
    assert.deepEqual(await counts(),{typeset:0,validate:0,measure:0},'Cursor movement remeasured unrelated formulas');
    // The document history may reuse the same set_node object on redo.
    // Saving between steps must not put the old live model back over it.
    await first.click({position:{x:6,y:6}});await idle();
    for(const [key,hasX] of [['Control+z',false],['Control+y',true],['Control+z',false]]){
      await page.keyboard.press(key);
      await idle();
      const state=await page.evaluate(async()=>{
        const glyphs=editCheck.svg('key1')?.querySelectorAll('[data-mml-node="mi"]').length;
        const source=JSON.parse(vulgarEditor.save()).value[1].children.find(n=>n.id==='key1').texExpression;
        const sheet=await vulgarEditor.exportLayout();
        return {glyphs,saved:source.includes('x'),exported:/data-slate-tex-expression="[^"]*x/.test(sheet.pages[0].svg)};
      });
      assert.deepEqual(state,{glyphs:hasX?3:2,saved:hasX,exported:hasX},'Formula history after '+key);
    }
    // An immediately following key must reach the body after exiting math.
    await page.locator('[data-math-id="key1"]').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.activeElement?.id==='mathInput');
    await page.keyboard.press('End');await idle();await reset();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('j');
    await idle();
    const handoff=await page.evaluate(()=>({
      text:document.querySelector('[data-math-id="key1"]').closest('.slate-p').innerText.endsWith('j end'),
      focus:document.activeElement.hasAttribute('data-slate-editor'),
      snapshots:editCheck.snapshots(),
    }));
    assert.ok(handoff.text&&handoff.focus&&handoff.snapshots<10,'Slow or lost input on exit '+JSON.stringify(handoff));
    await page.keyboard.press('Backspace');
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(()=>document.activeElement?.id==='mathInput');
    await first.click({position:{x:6,y:6}});await idle();
    // The visible source of a chemical expression is literal. Crossing a
    // field boundary must still switch to the validated chemical drawing.
    await page.locator('[data-math-id="key2"]').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.activeElement?.id==='mathInput');
    await page.keyboard.press('Home');await page.keyboard.press('ArrowRight');
    await page.waitForFunction(()=>document.activeElement.value==='H2O');
    await page.keyboard.press('End');await idle();
    await page.evaluate(()=>editCheck.reset('key2'));
    for(const key of ['ArrowLeft','ArrowRight']){await page.keyboard.press(key);await idle();}
    assert.deepEqual(await counts(),{typeset:0,validate:0,measure:0},'Moving within source rebuilt math');
    await page.keyboard.press('2');await idle();
    assert.deepEqual(await counts(),{typeset:1,validate:0,measure:0},'Editing literal source touched distant formulas');
    await page.keyboard.press('ArrowRight');await idle();
    assert.ok((await counts()).validate>0,'Leaving the source field did not validate the new chemical expression');
    await first.click({position:{x:6,y:6}});await idle();
    assert.equal(await page.evaluate(()=>JSON.parse(vulgarEditor.save()).value[2].children[1].texExpression),'\\ce{H2O2}');
    // A different incoming definition must invalidate the dependent formula
    // even though its own source, id and dimensions have not changed.
    const letter=()=>page.evaluate(()=>editCheck.svg('key95')?.querySelector('use')?.dataset.c);
    assert.equal(await letter(),'1D45E');
    await page.locator('[data-math-id="key0"]').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.activeElement?.id==='mathInput');
    await page.locator('#formulaSourceButton').click();
    await page.locator('#formulaSourceInput').fill(definition('r'));
    await page.locator('#formulaSourceDialog [data-choice="save"]').click();
    await page.waitForFunction(()=>editCheck.svg('key95')?.querySelector('use')?.dataset.c==='1D45F');
    await first.click({position:{x:6,y:6}});await idle();
    for(const [key,letter] of [['Control+z','1D45E'],['Control+y','1D45F']]){
      await page.keyboard.press(key);
      await page.waitForFunction(value=>editCheck.svg('key95')?.querySelector('use')?.dataset.c===value,letter);
    }
    const last=await page.evaluate(async()=>{
      const layout=await vulgarEditor.exportLayout({widthPt:255,heightPt:350});
      const svg=layout.pages.at(-1).svg;
      return {correct:svg.includes('1D45F'),complete:layout.pages.flatMap(p=>p.svg.match(/P\d+ /g)||[]).length};
    });
    assert.deepEqual(last,{correct:true,complete:96});
    const check=await page.evaluate(async()=>{
      const e=window.vulgarEditor;
      const height=()=>document.querySelector('[data-slate-editor]').getBoundingClientRect().height;
      const output=[];
      for(const widthPt of [174,324]){
        e.setWidth(widthPt);await e.settle();
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        const before=height();
        const full=await e.captureLayout(async ({root})=>{
          const chunks=Array.from(root.querySelectorAll('[data-slate-chunk]'));
          if(!chunks.every(c=>getComputedStyle(c).contentVisibility==='visible'))throw Error('Hidden content in capture');
          return height();
        });
        const layout=await e.exportLayout({widthPt,heightPt:350});
        output.push([Math.abs(before-full)<.02,layout.pages.flatMap(p=>p.svg.match(/P\d+ /g)||[]).length]);
      }
      return output;
    });
    assert.deepEqual(check,[[true,96],[true,96]],'Width changes left stale offscreen positions');
    await first.click({position:{x:6,y:6}});
    await page.keyboard.press('Control+End');await idle();
    const labels=()=>page.evaluate(()=>document.querySelector('[data-slate-editor]').innerText.match(/P\d+ /g));
    const expected=rows.map((_,i)=>'P'+i+' ');
    assert.deepEqual(await labels(),expected,'Offscreen text disappeared from the editable document');
    await page.keyboard.press('Control+Home');await idle();
    const scroll=()=>page.locator('#preview').evaluate(e=>[e.scrollLeft,e.scrollTop]);
    const start=await scroll();
    await page.keyboard.press('Control+a');await idle();
    assert.deepEqual(await scroll(),start,'Select All jumped to the end of the document');
    const selected=page.locator('#textFlow [data-formula-selected="true"]');
    assert.equal(await selected.count(),rows.length,'Whole-document selection omitted formula mounts');
    const copied=await page.evaluate(()=>{
      const data=new DataTransfer();
      const editor=document.querySelector('[data-slate-editor]');
      editor.dispatchEvent(new ClipboardEvent('copy',{clipboardData:data,bubbles:true,cancelable:true}));
      return data.getData('text/plain').match(/P\d+ /g);
    });
    assert.deepEqual(copied,expected,'Select All omitted distant paragraphs');
    await page.keyboard.press('Control+Home');
    await page.waitForFunction(()=>!document.querySelector('#textFlow [data-formula-selected="true"]'));
    await page.keyboard.press('Shift+End');
    await page.waitForFunction(()=>document.querySelectorAll('#textFlow [data-formula-selected="true"]').length===1);
    assert.equal(await selected.first().getAttribute('data-math-id'),'key0');
  }finally{
    await page.evaluate(()=>{editCheck.stop();delete window.editCheck;});
  }
}

async function checkLongDocument(page) {
  const source=JSON.stringify({version:1,value:Array.from({length:80},(_,i)=>({
    type:'p',children:[{text:'P'+i+' 正文'},...(i%4===1?[inline('inline'+i,'\\sqrt{a+b}'),{text:' 末尾'}]:[])],
  }))});
  await page.evaluate(async source=>{
    const e=window.vulgarEditor;
    window.drawings=0;
    e.setWidth(242);e.load(source);await e.settle();
    if(window.drawings)throw Error('Loading a document eagerly exported its equations');
    const initial=await e.exportLayout({widthPt:242,heightPt:365});
    if(window.drawings!==20)throw Error('Expected one copy of each formula on first export, got '+window.drawings);
    if(initial.contentHeightPt<2800||initial.pages.length<8)throw Error('Initial layout skipped an offscreen chunk');
    const labels=initial.pages.flatMap(p=>p.svg.match(/P\d+ /g)||[]);
    if(labels.length!==80||labels.some((text,i)=>text!=='P'+i+' '))throw Error('Initial reading order mismatch');
  },source);
  await page.locator('[data-slate-string]').first().click({position:{x:6,y:6}});
  await page.keyboard.press('Control+Home');
  await page.evaluate(async()=>{
    await window.vulgarEditor.settle();
    window.drawings=0;
  });
  await page.keyboard.insertText('校样');
  await page.waitForFunction(()=>document.querySelector('[data-slate-string]').textContent.startsWith('校样P0'));
  const count=await page.evaluate(async()=>{
    await window.vulgarEditor.settle();
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const typed=window.drawings;
    const result=await window.vulgarEditor.exportLayout({widthPt:242,heightPt:365});
    return {typed,exported:window.drawings,changed:result.pages[0].svg.includes('校样P0')};
  });
  assert.deepEqual(count,{typed:0,exported:0,changed:true},'Unchanged formulas should be reused on a local edit');
  await page.keyboard.insertText('这段文字会把后面的公式推到下一行。'.repeat(6));
  const result=await page.evaluate(async()=>{
    const e=window.vulgarEditor,sheet={widthPt:242,heightPt:365};
    await e.settle();
    const partial=await e.exportLayout(sheet);
    const visible=document.querySelector('[data-slate-editor]').innerText;
    window.dispatchEvent(new Event('resize'));
    const full=await e.exportLayout(sheet);
    return {same:partial.html===full.html,sameText:visible===document.querySelector('[data-slate-editor]').innerText,
      ids:full.pages.flatMap(p=>p.svg.match(/P\d+ /g)||[]),pages:full.pages.length};
  });
  assert.ok(result.pages>5&&result.same,'Incremental reflow changed the exported layout');
  assert.ok(result.sameText,'Export changed the text of the editable column');
  assert.deepEqual(result.ids,Array.from({length:80},(_,i)=>'P'+i+' '));

  // Distant SVG paths are the only part allowed to stop painting. Jump
  // between both ends before reading the next frame, then force a fresh
  // capture at the other end so a cached page cannot mask missing glyphs.
  await page.evaluate(async()=>{
    const preview=document.getElementById('preview');
    const drawings=Array.from(document.querySelectorAll('#textFlow .inline-formula > mjx-container > svg'));
    const frame=()=>new Promise(requestAnimationFrame);
    const sheet={widthPt:242,heightPt:365};
    async function capture(){
      window.dispatchEvent(new Event('resize'));
      const {html}=await vulgarEditor.exportLayout(sheet);
      if(html.includes('data-vn-distant'))throw Error('Viewport marker leaked into an export');
      return html;
    }
    const ends=[drawings[0],drawings.at(-1)];
    const top=preview.scrollTop,left=preview.scrollLeft;
    let first;
    for(const target of ends){
      target.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
      await frame();
      const box=target.querySelector(':scope > g').getBoundingClientRect();
      const bounds=preview.getBoundingClientRect();
      if(!box.width||box.top>=bounds.bottom||box.bottom<=bounds.top)throw Error('Blank drawing after a scroll jump');
      const other=target===ends[0]?ends[1]:ends[0];
      if(!other.getBoundingClientRect().width||getComputedStyle(other.querySelector(':scope > g')).display!=='none')
        throw Error('Distant math must retain its viewport and skip its paths');
      const html=await capture();
      if(first&&html!==first)throw Error('Scrolling changed an uncached page');
      first=html;
    }
    preview.scrollTo({top,left,behavior:'instant'});
    await frame();
  });

  // Zoom must neither reflow the column nor discard its previous snapshot.
  await page.evaluate(()=>{window.drawings=0;});
  for(const scale of [1500,100]){
    await page.locator('#documentZoomDock select').selectOption(String(scale));
    const check=await page.evaluate(async()=>{
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const output=await window.vulgarEditor.exportLayout({widthPt:242,heightPt:365});
      return {pages:output.pages.length,copies:window.drawings};
    });
    assert.deepEqual(check,{pages:result.pages,copies:0},'Zoom discarded the long document snapshot');
  }
  await page.locator('#plateMount .inline-formula').first().click();
  await page.waitForFunction(()=>document.activeElement?.id==='mathInput');
  await page.keyboard.press('x');
  await page.waitForFunction(()=>document.querySelector('#plateMount .inline-formula').querySelectorAll('[data-mml-node="mi"]').length===3);
  const edited=await page.evaluate(async()=>{
    const e=window.vulgarEditor,sheet={widthPt:242,heightPt:365};
    await e.settle();
    const typing=window.drawings;
    const local=await e.exportLayout(sheet);
    const copies=window.drawings;
    window.dispatchEvent(new Event('resize'));
    const full=await e.exportLayout(sheet);
    return {typing,copies,same:local.html===full.html,
      updated:local.pages.some(p=>/data-slate-tex-expression="[^"]*x/.test(p.svg))};
  });
  assert.deepEqual(edited,{typing:0,copies:1,same:true,updated:true},'A single equation edit should need a single new copy');
}

async function checkTable(page,browser) {
  const ids=Array.from({length:18},(_,i)=>'T'+String(i+1).padStart(2,'0'));
  const row=(label,head=false)=>({type:'tr',children:[
    [{text:label}],
    [{text:''},inline(label,head?'a/b':'\\left\\lfloor\\frac{a}{b}\\right\\rfloor'),{text:''}],
  ].map(children=>({type:head?'th':'td',children:[{type:'p',children}]}))});
  const source=JSON.stringify({version:1,value:[
    {type:'p',children:[{text:'Table'}]},
    {type:'table',colSizes:[115,195],children:[row('Index',true),...ids.map(id=>row(id))]},
  ]});
  const sheet=await page.evaluate(async source=>{
    const e=window.vulgarEditor;
    e.setWidth(280);
    e.load(source);
    await e.settle();
    return e.exportLayout({widthPt:280,heightPt:260});
  },source);
  assert.ok(sheet.pages.length>=3);
  assert.deepEqual(sheet.pages.flatMap(p=>p.svg.match(/T\d\d/g)||[]),ids);
  for (const {svg} of sheet.pages) {
    assert.equal(svg.match(/>Index</g)?.length,1);
    assert.ok((svg.match(/<rect\b/g)||[]).length>=8,'Missing table rules');
    assert.ok(sheet.html.includes(svg));
  }
  const reader=await browser.newPage();
  try {
    await reader.setContent(sheet.html);
    const links=await reader.evaluate(()=>{
      const ids=[...document.querySelectorAll('svg [id]')].map(el=>el.id);
      return ids.length===new Set(ids).size &&
        [...document.querySelectorAll('use')].every(el=>document.getElementById(el.href.baseVal.slice(1)));
    });
    assert.ok(links,'Header glyphs must be distinct and resolved on every page');
    const pdf=await reader.pdf({preferCSSPageSize:true,printBackground:true});
    assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length,sheet.pages.length);
  } finally {
    await reader.close();
  }
  // Moving a table also moves borders, page bands and repeated headers.
  // Editing a cell must then invalidate the containing table.
  const compare=async()=>page.evaluate(async()=>{
    const e=window.vulgarEditor,options={widthPt:280,heightPt:260};
    await e.settle();
    const partial=await e.exportLayout(options);
    const copies=window.drawings;
    window.dispatchEvent(new Event('resize'));
    const full=await e.exportLayout(options);
    return {height:full.contentHeightPt,copies,same:partial.html===full.html,
      edited:full.html.includes('校订'),rows:full.pages.flatMap(p=>p.svg.match(/T\d\d/g)||[])};
  });
  await page.locator('[data-slate-string]').first().click();
  await page.keyboard.press('Control+Home');
  await page.evaluate(()=>{window.drawings=0;});
  await page.keyboard.insertText('新增说明文字使表格整体向下移动。'.repeat(3));
  const moved=await compare();
  assert.ok(moved.height>sheet.contentHeightPt&&moved.same,'Table shifted incorrectly');
  assert.equal(moved.copies,0,'Moving a table re-exported its equations');
  assert.deepEqual(moved.rows,ids);
  await page.locator('td [data-slate-string]').filter({hasText:'T01'}).first().click();
  await page.keyboard.press('End');
  await page.keyboard.insertText('校订');
  const cell=await compare();
  assert.ok(cell.same&&cell.edited,'The edited table cell should appear immediately');
  assert.deepEqual(cell.rows,ids);
}

async function publicApi(browser,origin,scaled=false) {
  const page=await browser.newPage({viewport:scaled?null:{width:1500,height:1160}});
  await page.goto(origin+'/assets/render.html');
  const documentSource=JSON.stringify({version:1,typography:{
    bodyFont:'Times New Roman, SimSun, serif',bodyPt:11,mathPt:11,mathFont:'mathjax-dinish',
  },value:[
    {type:'p',children:[{text:'中文 English 文字混排 '.repeat(6)}]},
    {type:'table',colSizes:[66,100,143,75,132],children:Array.from({length:7},(_,i)=>({
      type:'tr',children:['序号','直角边','斜边','比值','向下取整'].map((title,j)=>({
        type:i?'td':'th',children:[{type:'p',children:!i?[{text:title}]:j===2?
          [{text:''},inline('id'+i,'\\sqrt{13^2+14^2}'),{text:''}]:[{text:'R'+i+j}]}],
      })),
    }))},
  ]});
  const result=await page.evaluate(async source=>{
    const sdk=await import('/client/index.js');
    const options={baseUrl:'/assets/',locale:'zh-CN'};
    const mount=document.createElement('div');
    mount.style.cssText='width:1400px;height:1040px';
    document.body.append(mount);
    // Device preferences must not turn the exported document's ink white.
    localStorage.setItem('editor.colorScheme','dark');
    const print=await sdk.createPrintRenderer(options);
    const results=[];
    const compare=(label,a,b)=>{
      if(a.pages.length!==b.pages.length)throw Error(label+' page count mismatch');
      if(a.contentHeightPt!==b.contentHeightPt)throw Error(label+' column height mismatch '+a.contentHeightPt+' / '+b.contentHeightPt);
      a.pages.forEach((page,i)=>{
        const l=page.svg,r=b.pages[i].svg;
        if(l===r)return;
        let k=0;
        while(k<l.length&&l[k]===r[k])k++;
        throw Error(label+' page '+i+' differs at '+k+'\n'+[l,r].map(s=>s.slice(Math.max(0,k-30),k+84)).join('\n'));
      });
      results.push({label,svg:a.pages.map(p=>p.svg).join('')});
    };
    const formula=await sdk.mountFormulaEditor(mount,options);
    try {
      for(const [display,numbered] of [[false,false],[true,true]]){
        const input={latex:'\\frac{a}{b}+\\sqrt{13^2+14^2}',display,numbered,mathFont:'mathjax-dinish'};
        const layout={widthPt:289.34};
        formula.setWidth(layout.widthPt);
        formula.latex(input.latex,input);
        await formula.settle();
        const snapshot=await formula.exportLayout();
        const rendered=await print.formulaLayout(input,layout);
        compare(display?'display':'inline',snapshot,rendered);
        if(snapshot.pages[0].svg.includes('data-c="2062"'))throw Error('Unexpected multiplication inside a number');
      }
    } finally {formula.dispose();}
    const editor=await sdk.mountDocumentEditor(mount,options);
    try {
      editor.load(source);
      for(const widthPt of [402,310.125]){
        editor.setWidth(widthPt);
        await editor.settle();
        const layout={widthPt,heightPt:290};
        const mounted=await editor.exportLayout(layout);
        compare('table '+widthPt,mounted,await print.documentLayout(source,layout));
        // Check the far edge with the resize preview visible. Traditional
        // scrollbars used to add a row of blank space below the table.
        const doc=mount.querySelector('iframe').contentDocument;
        const scroller=doc.querySelector('.slate-table');
        const handle=scroller.querySelector('th:last-child .cursor-col-resize');
        const hover=type=>handle.dispatchEvent(new doc.defaultView.PointerEvent(type,{bubbles:true}));
        hover('pointerover');
        if(scroller.scrollWidth>scroller.clientWidth||scroller.offsetHeight!==scroller.clientHeight)
          throw Error('Table controls changed the width or height of the document at '+widthPt);
        hover('pointerout');
      }
      const override={textColor:'#185386',lineSpacing:1.25};
      const styled=await editor.exportLayout(undefined,override);
      compare('styled',styled,await print.documentLayout(source,{widthPt:310.125},override));
      if(!styled.pages[0].svg.includes('fill="#185386"'))throw Error('Print style override was lost');
      let invalid=false;
      try{await editor.exportLayout(undefined,{lineSpacing:0});}
      catch(error){invalid=/line spacing/.test(error.message);}
      if(!invalid)throw Error('Invalid spacing was silently accepted');
      const paper={paper:'a4',landscape:false,marginMm:20,pageNumbers:true};
      const measure=(210-2*paper.marginMm)*72/25.4;
      editor.setWidth(measure);
      await editor.settle();
      const documentView=editor.frame.contentDocument;
      const raw=await editor.exportLayout();
      let frames=0;
      const watch=new documentView.defaultView.MutationObserver(records=>{
        for(const r of records)for(const n of r.addedNodes)if(n.nodeName==='IFRAME')frames++;
      });
      watch.observe(documentView.body,{childList:true,subtree:true});
      const a4=await editor.exportLayout(paper);
      watch.disconnect();
      if(frames||Math.abs(a4.contentWidthPt-measure)>.01||a4.contentHeightPt!==raw.contentHeightPt||
        Math.abs(a4.widthPt-210*72/25.4)>.01||Math.abs(a4.heightPt-297*72/25.4)>.01||
        !a4.pages[0].svg.includes('translate(56.692913 56.692913)'))throw Error('A4 changed the editing column');
      compare('A4',a4,await print.documentLayout(source,paper));
    } finally {editor.dispose();print.dispose();}
    const block=await sdk.mountBlockEditor(mount,options);
    const renderer=await sdk.createBlockRenderer(options);
    try {
      const input={document:JSON.stringify({version:1,value:JSON.parse(source).value.slice(0,1)}),
        layoutWidthPt:214.7,paddingPt:7.25,color:'#183245',fillColor:'#fefefe'};
      block.loadBlock(input);
      const mounted=await block.exportLayout();
      const rendered=await renderer.renderLayout(input);
      compare('block',mounted,rendered);
      if(rendered.svg!==rendered.pages[0].svg)throw Error('Block SVG mismatch');
    } finally {block.dispose();renderer.dispose();}
    return results;
  },documentSource);
  assert.deepEqual(result.map(r=>r.label),['inline','display','table 402','table 310.125','styled','A4','block']);
  if(scaled)assert.equal(await page.evaluate(()=>devicePixelRatio),1.25);
  await page.close();
  return result;
}

async function demoDownloads(browser,origin) {
  const page=await browser.newPage({viewport:{width:1500,height:1040}});
  page.setDefaultTimeout(15000);
  const errors=[];
  page.on('pageerror',e=>errors.push(String(e)));
  const snapshot=selector=>page.locator(selector).evaluate(frame=>frame.contentWindow.vulgarEditor.exportLayout());
  const download=async selector=>{
    const pending=page.waitForEvent('download');
    await page.locator(selector).click();
    const result=await pending;
    const text=await require('node:fs/promises').readFile(await result.path(),'utf8');
    await result.delete();
    return text;
  };
  const check=async screen=>{
    const html=await download('#html'),svg=await download('#svg');
    assert.ok(html===screen.html&&svg===screen.pages[0].svg,'Demo re-rendered a different sheet.');
  };
  await page.goto(origin+'/');
  await page.locator('#status[data-ready]').waitFor();
  await page.evaluate(()=>{
    window.sheets=[];
    new MutationObserver(changes=>{
      for(const record of changes)for(const node of record.addedNodes){
        if(node.nodeName==='IFRAME'&&node.srcdoc)window.sheets.push(node.srcdoc);
      }
    }).observe(document.body,{childList:true});
  });
  for (const mode of ['block','formula']) {
    if(mode==='formula')await page.locator('#formulaMode').click();
    await page.locator('#html:enabled').waitFor();
    const screen=await snapshot(mode==='block'?'#editor iframe':'#formulaEditor iframe');
    await check(screen);
    if(mode==='block'){
      const scene=JSON.parse(await download('#scene'));
      assert.equal(scene.heightPt,screen.heightPt);
      assert.ok(scene.vectorScene.items.some(i=>i.kind==='svg'));
    }
    await page.locator('#pdf').click();
    await page.locator('#pdf:enabled').waitFor();
    assert.ok(await page.evaluate(html=>window.sheets.at(-1)===html,screen.html));
    assert.equal(await page.locator('iframe[src*="block-renderer"]').count(),0);
  }
  // The editor is the only document on screen. Observe the SDK boundary
  // before the demo connects, including the initial load and paper changes.
  await page.addInitScript(()=>{
    if(window!==top)return;
    window.requests=0;
    window.preparations=0;
    window.prints=[];
    document.addEventListener('load',({target:frame})=>{
      if(!(frame instanceof HTMLIFrameElement))return;
      if(frame.srcdoc){
        frame.contentWindow.print=()=>{
          window.prints.push(frame.srcdoc);
          frame.contentWindow.dispatchEvent(new Event('afterprint'));
        };
        return;
      }
      if(!frame.matches('#editor iframe'))return;
      const api=frame.contentWindow.vulgarEditor;
      window.referenceLayout=api.exportLayout.bind(api);
      api.exportLayout=(...args)=>{window.requests++;return window.referenceLayout(...args);};
      new MutationObserver(changes=>{
        for(const record of changes)for(const node of record.addedNodes){
          if(node.nodeName==='IFRAME'&&node.title==='PDF preparation')window.preparations++;
        }
      }).observe(frame.contentDocument.body,{childList:true,subtree:true});
    },true);
  });
  await page.goto(origin+'/document.html');
  await page.locator('#status[data-ready]').waitFor();
  const paperOptions=paper=>({paper,landscape:false,marginMm:20,pageNumbers:true});
  const live=layout=>page.evaluate(layout=>window.referenceLayout(layout),layout);
  const requests=()=>page.evaluate(()=>window.requests);
  const oneSurface=async()=>{
    assert.equal(await page.locator('#preview,#previewFrame,#render,iframe[srcdoc]').count(),0);
    assert.equal(await page.locator('iframe').count(),1);
    assert.equal(await page.locator('#editor iframe').evaluate(frame=>
      frame.clientWidth===document.documentElement.clientWidth&&frame.contentDocument.querySelector('[data-slate-editor]').isContentEditable),true);
  };
  const print=async (sheet,shortcut=false)=>{
    const before=await page.evaluate(()=>window.prints.length);
    if(shortcut)await page.keyboard.press('Control+p');
    else await page.locator('#pdf').click();
    await page.locator('#pdf:enabled').waitFor();
    assert.ok(await page.evaluate(({before,html})=>window.prints.length===before+1&&window.prints.at(-1)===html,
      {before,html:sheet.html}),'Printing did not use the current document');
    await oneSurface();
  };
  const title=page.frameLocator('#editor iframe').locator('[data-slate-string]').first();
  await oneSurface();
  assert.equal(await page.locator('#paper').inputValue(),'a4');
  assert.equal(await requests(),0,'Opening the document exported a copy');
  await title.click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.insertText('编辑 ');
  await page.locator('#paper').selectOption('letter');
  await page.locator('#paper').selectOption('');
  await page.locator('#width').fill('10');
  await page.locator('#html').click();
  assert.equal(await page.locator('#width:invalid').count(),1);
  assert.equal(await requests(),0,'Editing or changing paper triggered a full export');
  for (const widthPt of [320,418]) {
    const before=await requests();
    await page.locator('#width').fill(String(widthPt));
    const screen=await live();
    assert.equal(screen.widthPt,widthPt,'The editor still shows the previous width');
    assert.equal(await requests(),before);
    await check(screen);
    assert.equal(await requests(),before+2,'A download should capture the editor exactly once');
    await oneSurface();
  }
  for(const action of ['html','svg','pdf']){
    const before=await requests();
    await title.click();
    await page.keyboard.press('Control+Home');
    await page.keyboard.insertText(action+' ');
    const latest=await live();
    assert.ok(latest.html.includes('>'+action+' '));
    assert.equal(await requests(),before,'Typing exported a copy');
    if(action==='pdf')await print(latest);
    else{
      const file=await download('#'+action);
      assert.ok(file===(action==='svg'?latest.pages[0].svg:latest.html),'Stale document '+action);
    }
    assert.equal(await requests(),before+1);
  }
  const saved=JSON.parse(await download('#save'));
  assert.ok(JSON.stringify(saved.value).includes('pdf svg html '));
  await title.click();
  await print(await live(),true);
  await page.locator('#paper').focus();
  await print(await live(),true);
  await page.locator('#editor iframe').evaluate(async frame=>{
    const e=frame.contentWindow.vulgarEditor;
    e.load(JSON.stringify({version:1,value:Array.from({length:48},(_,i)=>({
      type:'p',children:[{text:'Paragraph '+(i+1)+' of the paper.'}],
    }))}));
    await e.settle();
  });
  for(const paper of ['a4','letter']){
    const before=await requests();
    await page.locator('#paper').selectOption(paper);
    const view=await live(paperOptions(paper));
    assert.ok(view.pages.length>=2);
    assert.ok(Math.abs((await live()).widthPt-view.contentWidthPt)<.001);
    assert.equal(await requests(),before,'Changing paper triggered an export');
    assert.equal(await page.locator('#pages:visible').count(),0);
    await page.locator('#svg').click();
    await page.locator('#pages[open]').waitFor();
    assert.equal(await page.locator('#page option').count(),view.pages.length);
    await page.locator('#page').selectOption({index:1});
    assert.ok((await download('#exportPage'))===view.pages[1].svg,'Wrong paper page downloaded');
    assert.equal(await requests(),before+1);
    assert.ok((await download('#html'))===view.html,'HTML lost some pages');
    await print(view);
    await page.locator('#svg').click();
    await page.locator('#pages[open]').waitFor();
    assert.equal(await page.locator('#page').evaluate(el=>el.selectedIndex),1);
    await page.keyboard.press('Escape');
    await page.locator('#svg:enabled').waitFor();
    await title.click();
    await page.keyboard.press('Control+Home');
    await page.keyboard.insertText('Updated ');
    const latest=await live(paperOptions(paper));
    await page.locator('#svg').click();
    await page.locator('#page').selectOption({index:0});
    assert.ok((await download('#exportPage'))===latest.pages[0].svg,'Stale SVG after cancellation and editing');
    await oneSurface();
  }
  assert.equal(await page.evaluate(()=>window.preparations),0,'Matching paper width forced a second layout');
  assert.deepEqual(errors,[]);
  await page.close();
}

// Magnifying a short auto-width document can introduce a classic scrollbar.
// Even in that case the original lines and exported width must be preserved.
async function checkAutoWidth(browser,origin) {
  const page=await browser.newPage({viewport:{width:1010,height:820}});
  try {
    await page.goto(origin+'/assets/document.html?locale=zh-CN');
    await page.waitForFunction(()=>window.vulgarEditor?.version===1&&window.ready);
    await page.evaluate(async input=>{
      vulgarEditor.load(input);
      await vulgarEditor.settle();
    },JSON.stringify({version:1,value:[{type:'p',children:[
      {text:'行内公式和正文在放大后应保持原来的断行。Browser layout. '.repeat(3)},
      inline('auto','\\sqrt{x}'),{text:' end.'},
    ]}]}));
    let wide;
    for(const width of [1010,821]){
      await page.setViewportSize({width,height:820});
      let first;
      for(const scale of [100,1500,50,100]){
        await page.locator('#documentZoomDock select').selectOption(String(scale));
        const actual=await page.evaluate(async()=>{
          await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
          const root=document.querySelector('[data-slate-editor]');
          const range=new Range();
          range.selectNodeContents(root.querySelector('[data-slate-string]'));
          const lines=new Set(Array.from(range.getClientRects(),r=>r.top)).size;
          const box=root.getBoundingClientRect();
          const extent=root.closest('.document-view-extent');
          const padding=parseFloat(getComputedStyle(extent).paddingTop);
          if(box.height+1<innerHeight-36-2*padding)throw Error('Short document lost its clickable area');
          if(Math.abs(box.height-parseFloat(extent.style.height))>.1)throw Error('Unreachable document content');
          const {widthPt,html}=await vulgarEditor.exportLayout();
          return {measure:getComputedStyle(root).width,lines,widthPt,html};
        });
        first??=actual;
        assert.ok(first.html===actual.html&&first.lines===actual.lines&&first.measure===actual.measure&&
          first.widthPt===actual.widthPt,'Zoom reflowed the auto-width document at '+width+'px and '+scale+'%');
      }
      if(wide)assert.ok(first.widthPt<wide.widthPt,'Host resize did not update the auto width');
      wide=first;
    }
    const blank=await page.locator('[data-slate-editor]').evaluate(root=>{
      const box=root.getBoundingClientRect();
      return {x:box.left+20,y:box.bottom-60};
    });
    await page.mouse.click(blank.x,blank.y);
    await page.keyboard.insertText('追加');
    assert.ok(await page.locator('[data-slate-editor]').evaluate(root=>
      document.activeElement===root&&root.innerText.includes('追加')),'Clicking below short text failed');
  } finally { await page.close(); }
}

async function main() {
  const server=await startDemoServer();
  let browser;
  try {
    const origin='http://127.0.0.1:'+server.address().port;
    browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||undefined});
    for (const kind of ['block','document']) {
      await check(browser,origin,kind);
      await checkZoomedComposition(browser,origin,kind);
    }
    const reference=await publicApi(browser,origin);
    // Browser deviceScaleFactor emulation does not change CSS layout
    // rounding. Start a real fractional-density browser for this check.
    const scaled=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||undefined,
      ignoreDefaultArgs:['--hide-scrollbars'],
      args:['--disable-features=OverlayScrollbar','--force-device-scale-factor=1.25','--window-size=1500,1160']});
    try{
      await checkAutoWidth(scaled,origin);
      const drawings=await publicApi(scaled,origin,true);
      for(const [i,{label,svg}] of drawings.entries())
        assert.ok(reference[i].svg===svg,label+' changed at 125% system density');
    }finally{await scaled.close();}
    await demoDownloads(browser,origin);
    console.log('Passed single-surface editing, on-demand downloads, page selection and print input.');
    console.log('Passed mounted and headless layouts at 100% and 125% including numbered formulas and tables under dark UI.');
    console.log('Passed IME input and history, local editing, reload cleanup, macro undo/redo, long-document reflow and overwide equation checks.');
    console.log('Passed shared text, math, macro updates, exact SVG pages, paginated tables, PDF and reuse across 50%, 100% and 1500%.');
  } finally {
    await browser?.close();
    server.closeAllConnections();
    server.close();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
