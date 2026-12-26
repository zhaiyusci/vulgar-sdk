// SPDX-License-Identifier: GPL-3.0-or-later
// Run after building. Keep time limits out of the correctness suite. A fixed
// input cadence exposes queueing that a loop awaiting each repaint hides.
const assert = require('node:assert/strict');
const {setTimeout: wait} = require('node:timers/promises');
const {chromium} = require('playwright');
const {startDemoServer} = require('./demo.cjs');

const ime = process.argv.includes('--ime');
const navigation = process.argv.includes('--navigation');
const loading = process.argv.includes('--loading');
assert.ok([ime,navigation,loading].filter(Boolean).length<=1, 'Run --navigation, --ime and --loading separately');
const cases = [
  {name:'block', paragraphs:1, block:true},
  {name:'document', paragraphs:450},
  {name:'paper', paragraphs:450, references:true},
  {name:'macros', paragraphs:36, dense:true, macros:true},
  {name:'dense', paragraphs:720, dense:true},
  {name:'varied', paragraphs:720, dense:true, varied:true},
];

function variedFormula(i) {
  if (i===0) return '\\sqrt{\\frac{a}{b}}';
  const n = String(i);
  return [
    '\\sqrt{\\frac{a}{b}}+'+n,
    'f_{'+n+'}(x)=x^2+1',
    '\\frac{a+'+n+'}{b+c}',
    '\\sqrt{x^2+'+n+'}',
    '\\sum_{k=1}^{'+n+'} k',
    '\\alpha_{'+n+'}+\\beta',
  ][i%6];
}

function fixture({paragraphs, dense, macros, references, varied}) {
  const notes = [];
  const value = Array.from({length:paragraphs}, (_,i)=>{
    if (references && i%10===1) return {
      type:i%40===1?'h1':'h2', texLabel:'sec:'+i, children:[{text:'Section '+i}],
    };
    const children = [{text:'Heading '+i+' '+('正文和 Latin 字符一同测试，'.repeat(3))}];
    if (dense || i%4===0) {
      const texExpression = varied ? variedFormula(i) : macros && !i ? '\\newcommand{\\sdkLetter}{a}\\sdkLetter'
        : macros && i===paragraphs-1 ? '\\sqrt{\\sdkLetter}' : '\\sqrt{\\frac{a}{b}}';
      children.push({type:'inline_equation', id:'eq'+i, texExpression, children:[{text:''}]}, {text:' after.'});
    }
    if (references && i%5===2) {
      const key = 'sec:'+(Math.floor(i/10)*10+1);
      children.push({type:'tex_reference', id:'ref-'+i, keys:[key], command:'ref', children:[{text:''}]}, {text:' end.'});
    }
    if (references && i%20===3) {
      const identifier = 'note'+i;
      children.push({type:'footnoteReference', id:'rn-'+i, identifier, children:[{text:''}]}, {text:' end.'});
      notes.push({type:'footnoteDefinition', id:'dn-'+i, identifier, children:[{type:'p', children:[{text:'Note '+i}]}]});
    }
    return {type:'p',children};
  });
  return JSON.stringify({version:1, value:[...value,...notes]});
}

// Register from inside requestAnimationFrame. Take the earlier of a
// posted task and the start of the next frame, once per observation.
function installFrameProbe() {
  window.probeFeedback = callback=>{
    const channel = new MessageChannel();
    let called = false;
    const finish = ()=>{
      if (called) return;
      called = true;
      channel.port1.close();
      channel.port2.close();
      callback();
    };
    channel.port1.onmessage = finish;
    channel.port2.postMessage(null);
    requestAnimationFrame(finish);
  };
}

function percentile(times, q) {
  const sorted = [...times].sort((a,b)=>a-b);
  return +sorted[Math.ceil(q*sorted.length)-1].toFixed(1);
}

// Measure to a frame containing the expected text/glyphs, including key
// queue time. This is a proxy for visible feedback, not display scanout.
function watch({mathId, insert, count}) {
  const selector = mathId ? '[data-math-id="'+mathId+'"]' : '[data-slate-editor]';
  const target = document.querySelector(selector);
  const read = ()=>mathId
    ? target.querySelector('mjx-container')?.querySelectorAll('[data-mml-node="mi"]').length
    : (target.querySelector('[data-slate-string]').textContent.match(/^x*/)[0].length);
  const base = read();
  const stamps = [], durations = [], queue = [], tasks = [];
  const observer = new PerformanceObserver(batch=>tasks.push(...batch.getEntries()));
  observer.observe({type:'longtask'});
  let pending = false;
  function check() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(()=>{
      // The next key may arrive before this frame’s posted task. Let it
      // register its own frame probe immediately, even under heavy input.
      pending = false;
      const batchSize = stamps.length;
      window.probeFeedback(()=>{
        const now = performance.now();
        const changed = (read()-base)*(insert ? 1 : -1);
        while (durations.length < Math.min(batchSize, changed)) {
          durations.push(now-stamps[durations.length]);
        }
        if (durations.length < batchSize) check();
      });
    });
  }
  const onKey = e=>{
    if (e.isTrusted && e.key===(insert ? 'x' : 'Backspace')) {
      stamps.push(e.timeStamp);
      queue.push(performance.now()-e.timeStamp);
      check();
    }
  };
  addEventListener('keydown', onKey, true);
  window.finishBurst = async()=>{
    const deadline = performance.now()+10000;
    while (durations.length<count && performance.now()<deadline) await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    removeEventListener('keydown', onKey, true);
    observer.disconnect();
    if (durations.length!==count || stamps.length!==count || read()!==base+(insert ? count : -count)) {
      throw Error('Text or SVG feedback did not match the input stream');
    }
    return {durations, queue, stamps, longTasks:tasks.length};
  };
}

async function burst(page, cdp, mathId, insert, {duringLoad=false} = {}) {
  const count = mathId ? 12 : duringLoad ? 24 : 32;
  const code = insert ? 88 : 8;
  const key = {key:insert?'x':'Backspace', code:insert?'KeyX':'Backspace', windowsVirtualKeyCode:code, nativeVirtualKeyCode:code};
  // Let the warm-up or a preceding save finish its frame before sampling.
  if (!duringLoad) await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await page.evaluate(watch, {mathId, insert, count});
  const start = performance.now(), requests = [];
  for (let i=0; i<count; i++) {
    const delay = start + i*40 - performance.now();
    if (delay>0) await wait(delay);
    const timestamp = (performance.timeOrigin+performance.now())/1000;
    requests.push(cdp.send('Input.dispatchKeyEvent', {...key, timestamp, type:insert?'keyDown':'rawKeyDown', text:insert?'x':undefined}));
    requests.push(cdp.send('Input.dispatchKeyEvent', {...key, timestamp, type:'keyUp'}));
  }
  await Promise.all(requests);
  return page.evaluate(()=>finishBurst());
}

// Composition updates arrive from the browser's IME interface. There is
// no hardware keyboard timestamp or system candidate window in this test.
async function measureComposition(page, cdp, name, source, before) {
  const words = [
    ['gongshi','公式'], ['zhengwen','正文'], ['zhongwen','中文'], ['shuru','输入'],
    ['bianji','编辑'], ['ceshi','测试'], ['weizhi','位置'], ['kaiqi','开启'],
    ['jisuan','计算'], ['jiaodu','角度'], ['juli','距离'], ['fenmu','分母'],
  ];
  await page.evaluate(()=>{
    const updates = [], tasks = [];
    const observer = new PerformanceObserver(batch=>tasks.push(...batch.getEntries()));
    observer.observe({type:'longtask'});
    let committed = '';
    // The editing surface can forward compositionend as an untrusted
    // event. Time the trusted updates and verify commits against the save.
    const onCommit = event=>{ committed += event.data; };
    const onUpdate = event=>{
      if (!event.isTrusted) return;
      const start = performance.now(), prefix = committed+event.data;
      const record = {text:event.data};
      updates.push(record);
      requestAnimationFrame(()=>window.probeFeedback(()=>{
        record.ms = performance.now()-start;
        record.seen = document.querySelector('[data-slate-editor] [data-slate-string]').textContent.startsWith(prefix);
      }));
    };
    addEventListener('compositionupdate', onUpdate, true);
    addEventListener('compositionend', onCommit, true);
    window.finishComposition = async()=>{
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      removeEventListener('compositionupdate', onUpdate, true);
      removeEventListener('compositionend', onCommit, true);
      tasks.push(...observer.takeRecords());
      observer.disconnect();
      return {updates, committed, longTasks:tasks.length};
    };
  });
  const sends = [], expected = [], start = performance.now();
  for (const [pinyin, word] of words) {
    for (const size of [1,3,pinyin.length,0]) {
      const delay = start+expected.length*54-performance.now();
      if (delay>0) await wait(delay);
      const text = size ? pinyin.slice(0,size) : word;
      expected.push(text);
      sends.push(size
        ? cdp.send('Input.imeSetComposition', {text, selectionStart:size, selectionEnd:size})
        : cdp.send('Input.insertText', {text}));
    }
  }
  await Promise.all(sends);
  const {updates, committed, longTasks} = await page.evaluate(()=>window.finishComposition());
  assert.deepEqual(updates.map(row=>row.text), expected);
  assert.equal(committed, words.map(pair=>pair[1]).join(''));
  const after = structuredClone(before);
  after[0][0] = committed+before[0][0];
  assert.deepEqual(await source(), after);
  const values = updates.filter((_,i)=>i%4===3), drafts = updates.filter((_,i)=>i%4!==3);
  assert.ok(values.every(row=>row.seen), 'Committed text was missing from a feedback frame');
  assert.ok(updates.every(row=>Number.isFinite(row.ms)));
  return {name, words:values.length, pinyinP95:percentile(drafts.map(row=>row.ms),.95),
    commitP95:percentile(values.map(row=>row.ms),.95), commitMax:percentile(values.map(row=>row.ms),1),
    commitsOver50ms:values.filter(row=>row.ms>50).length, draftsReplaced:drafts.filter(row=>!row.seen).length, longTasks};
}

// Each action starts after the preceding selection has settled. Check the
// actual DOM range and formula highlights outside the timed interval.
async function measureNavigation(page, {block, name}) {
  const idle = ()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  await idle();
  const expected = await page.locator('#textFlow .inline-formula').count();
  assert.ok(expected > 0);
  const press = async (key, expanded)=>{
    await page.evaluate(expanded=>{
      const view = document.getElementById('preview');
      window.navigationResult = null;
      const onKey = event=>{
        if (!event.isTrusted || ['Control','Shift'].includes(event.key)) return;
        removeEventListener('keydown',onKey,true);
        const start = view.scrollTop;
        const check = ()=>window.probeFeedback(()=>{
          const ms = performance.now()-event.timeStamp;
          const formulas = document.querySelectorAll('#textFlow [data-formula-selected="true"]').length;
          const actual = !getSelection().isCollapsed;
          if (ms<2000 && (actual!==expanded || (!expanded && formulas))) {
            requestAnimationFrame(check);
            return;
          }
          window.navigationResult = {ms,expanded:actual,jump:Math.abs(view.scrollTop-start),formulas};
        });
        requestAnimationFrame(check);
      };
      addEventListener('keydown',onKey,true);
    },expanded);
    await page.keyboard.press(key);
    await page.waitForFunction(()=>window.navigationResult!==null);
    const result = await page.evaluate(()=>window.navigationResult);
    assert.equal(result.expanded,expanded,name+' '+key);
    if (key==='Control+a') {
      assert.equal(result.jump,0,name+' scrolled on Select All');
      assert.equal(result.formulas,expected,name+' missed a formula on Select All');
    }
    if (!expanded) assert.equal(result.formulas,0,name+' left stale selection highlights');
    await idle();
    return result.ms;
  };
  const select = [], clear = [], arrows = [];
  for (let i=0;i<3;i++) {
    arrows.push(await press('Shift+ArrowRight',true),await press('ArrowLeft',false));
    select.push(await press('Control+a',true));
    clear.push(await press('Control+Home',false));
  }
  const times = {name, arrowsMax:percentile(arrows,1), selectMedian:percentile(select,.5),
    selectMax:percentile(select,1), clearMax:percentile(clear,1)};
  if (block) return times;
  const gaps = await page.evaluate(async()=>{
    const view = document.getElementById('preview');
    const bottom = view.scrollHeight-view.clientHeight;
    if (!(bottom>0)) throw Error('Fixture does not scroll');
    const stamps = [];
    // Move steadily, jump to the end, then traverse the document in reverse.
    for (let i=0;i<=144;i++) {
      stamps.push(await new Promise(requestAnimationFrame));
      const next = i+1;
      if (i<144) view.scrollTop = next<=96 ? Math.min(bottom,next*206) : Math.round((144-next)*bottom/48);
    }
    return stamps.slice(1).map((t,i)=>t-stamps[i]);
  });
  return {...times,scrollP95:percentile(gaps,.95),scrollMax:percentile(gaps,1),framesOver50ms:gaps.filter(t=>t>50).length};
}

// Track the first mounted drawing independently of the SDK's work slices.
// Each field gets a fresh document. A fast machine may finish loading before
// the last key, so report the overlap instead of asserting a timing limit.
async function measureWhileLoading(page, cdp, spec) {
  await page.evaluate(installFrameProbe);
  const point = await page.evaluate(async source=>{
    const e = window.vulgarEditor;
    await e.settle();
    e.setWidth(440);
    return new Promise((resolve,reject)=>{
      let mounted = false;
      const observer = new MutationObserver(()=>{
        const el = document.querySelector('[data-math-id="eq0"] mjx-container > svg');
        if (!el) return;
        mounted = true;
        observer.disconnect();
        const r = el.getBoundingClientRect();
        resolve({x:r.left+r.width/2,y:r.top+r.height/2,time:performance.now(),started});
      });
      observer.observe(document.getElementById('preview'),{childList:true,subtree:true});
      const started = performance.now();
      e.load(source);
      window.loadedAt = e.settle().then(()=>{
        observer.disconnect();
        if (!mounted) reject(Error('Document settled without mounting the first formula'));
        return performance.now();
      },reject);
    });
  },fixture(spec));
  const {started} = point;
  const mathId = spec.field==='math' ? 'eq0' : null;
  if (mathId) {
    await page.mouse.click(point.x,point.y);
    await page.keyboard.press('End');
  } else {
    await page.evaluate(()=>{
      const host = document.querySelector('[data-slate-editor]');
      host.focus();
      getSelection().collapse(host.querySelector('[data-slate-string]').firstChild,0);
    });
  }
  const {durations,stamps,longTasks} = await burst(page,cdp,mathId,true,{duringLoad:true});
  const result = await page.evaluate(async()=>{
    const ready = await window.loadedAt;
    await window.vulgarEditor.settle();
    const first = JSON.parse(window.vulgarEditor.save()).value[0].children;
    return {ready,text:first[0].text,math:first[1].texExpression,
      count:document.querySelectorAll('#textFlow .inline-formula mjx-container > svg').length};
  });
  assert.equal(result.count,spec.paragraphs);
  assert.ok((mathId ? result.math : result.text).includes('x'.repeat(durations.length)));
  return {name:spec.name,input:spec.field,keys:durations.length,
    firstDrawing:Math.round(point.time-started),settled:Math.round(result.ready-started),
    beforeSettle:durations.filter((ms,i)=>stamps[i]+ms<result.ready).length,
    firstKey:+durations[0].toFixed(1),p95:percentile(durations,.95),max:percentile(durations,1),
    over50ms:durations.filter(t=>t>50).length,longTasks};
}

async function measure(browser, origin, spec) {
  const {block, name, macros} = spec;
  const page = await browser.newPage({viewport:{width:1440,height:1000}, locale:'zh-CN'});
  const cdp = await page.context().newCDPSession(page);
  const errors = [];
  page.on('pageerror', e=>errors.push(e.message));
  const rows = [];
  try {
    await page.goto(origin+'/assets/'+(block?'block':'document')+'.html?locale=zh-CN');
    await page.waitForFunction(()=>window.vulgarEditor && window.ready);
    if (loading) {
      const result = await measureWhileLoading(page,cdp,spec);
      assert.deepEqual(errors,[]);
      return [result];
    }
    await page.evaluate(async ({block, source})=>{
      const e = window.vulgarEditor;
      if (block) e.loadBlock({document:source, layoutWidthPt:360, paddingPt:0, fontSize:12,
        bodyFont:'Times New Roman, SimSun, serif', mathFont:'mathjax-noto'});
      else { e.setWidth(440); e.load(source); }
      await e.settle();
      await document.fonts.ready;
    }, {block, source:fixture(spec)});
    const source = ()=>page.evaluate(block=>{
      const e = window.vulgarEditor;
      const doc = JSON.parse(block ? e.saveBlock().document : e.save());
      return doc.value.map(p=>p.children.map(c=>c.texExpression ?? c.text));
    }, block);
    const before = await source();
    await page.evaluate(installFrameProbe);
    if (spec.references) {
      const numbers = await page.locator('#textFlow .tex-reference-content').allTextContents();
      assert.equal(numbers.length, 90+23);
      assert.ok(numbers.every(s=>s && !s.includes('??')));
    }
    for (const mathId of [null, macros?'eq1':'eq0']) {
      if (mathId) {
        await page.locator('[data-math-id="'+mathId+'"]').click();
        await page.waitForFunction(()=>document.activeElement.id==='mathInput');
        await page.keyboard.press('End');
      } else {
        await page.locator('[data-slate-string]').first().click({position:{x:5,y:5}});
        await page.keyboard.press('Control+Home');
      }
      if (navigation) {
        rows.push(await measureNavigation(page,spec));
        assert.deepEqual(await source(),before);
        break;
      }
      if (ime) {
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        rows.push(await measureComposition(page, cdp, name, source, before));
        break;
      }
      for (const key of ['x','Backspace']) {
        await page.keyboard.press(key);
        await page.evaluate(()=>window.vulgarEditor.settle());
      }
      const add = await burst(page, cdp, mathId, true);
      assert.ok((await source()).flat().some(s=>s?.includes('x'.repeat(add.durations.length))));
      const remove = await burst(page, cdp, mathId, false);
      assert.deepEqual(await source(), before);
      const times = [...add.durations,...remove.durations];
      const maxQueue = +Math.max(...add.queue,...remove.queue).toFixed(1);
      rows.push({name, input:mathId?'math':'text', keys:times.length, p50:percentile(times,.5), p95:percentile(times,.95),
        max:percentile(times,1), maxQueue, over50ms:times.filter(t=>t>50).length, longTasks:add.longTasks+remove.longTasks});
    }
    assert.deepEqual(errors, []);
    return rows;
  } finally { await page.close(); }
}

async function main() {
  const server = await startDemoServer();
  let browser;
  try {
    browser = await chromium.launch({headless:true, channel:process.env.BROWSER_CHANNEL||undefined});
    console.log('Browser %s, %s, estimated feedback in ms', browser.version(),
      loading ? '25 keys/s from the first observed formula during load' :
      navigation ? 'native selection feedback and scroll frame intervals' :
      ime ? 'Chinese IME updates every 54 ms, timed from compositionupdate' : '25 keys/s');
    const rows = [];
    const fixtures = loading ? ['text','math'].map(field=>({...cases.find(x=>x.varied),field})) : cases;
    for (const spec of fixtures) rows.push(...await measure(browser,'http://127.0.0.1:'+server.address().port,spec));
    console.table(rows);
  } finally {
    server.close();
    await browser?.close();
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
