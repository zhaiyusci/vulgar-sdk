// SPDX-License-Identifier: GPL-3.0-or-later
const assert = require('node:assert/strict');
const {once} = require('node:events');
const {chromium} = require('playwright');
const {createDemoServer} = require('./demo.cjs');

async function checkPalette(page) {
  const before = await page.evaluate(() => {
    const hidden = document.querySelectorAll('.structure-group[hidden] .structure-preview');
    const visible = document.querySelectorAll('.structure-group:not([hidden]) .structure-preview');
    return {
      deferred: hidden.length, ready: visible.length,
      early: Array.from(hidden).some(el => el.querySelector('mjx-container')),
      late: Array.from(visible).some(el => !el.querySelector('mjx-container')),
    };
  });
  assert.ok(before.deferred > 0 && before.ready > 0);
  assert.ok(!before.early && !before.late, JSON.stringify(before));
  await page.evaluate(() => document.querySelector('button[data-category][aria-pressed="false"]').click());
  await page.waitForFunction(() => {
    const samples = document.querySelectorAll('.structure-group:not([hidden]) .structure-preview');
    return samples.length && Array.from(samples).every(el => el.querySelector('mjx-container'));
  });
}

async function checkColumns(page, source) {
  const cells = page.locator('#preview .inline-formula .math-code :is(mjx-utext,mjx-c):not(mjx-mo *)');
  await page.waitForFunction(length => document.querySelectorAll(
    '#preview .inline-formula .math-code :is(mjx-utext,mjx-c):not(mjx-mo *)'
  ).length === length, source.length);
  const glyphs = await cells.evaluateAll(async els => {
    await document.fonts.ready;
    return els.map(el => [el.closest('mjx-mphantom') ? ' ' : el.textContent.normalize('NFKC'), el.getBoundingClientRect().width]);
  });
  assert.equal(glyphs.map(([letter]) => letter).join(''), source);
  assert.ok(glyphs.every(([,w]) => w > 0 && Math.abs(w - glyphs[0][1]) < 0.1), JSON.stringify(glyphs));
}

async function checkBlock(page) {
  const rows = await page.evaluate(async () => {
    const editor = window.vulgarEditor;
    const formulas = ['\\textnormal{中文}A_{\\textnormal{中文}}','\\text{中文}A_{\\text{中文}}','中文A_{中文}'];
    const value = formulas.map((texExpression,i) => ({type:'p',children:[
      {text:''},{type:'inline_equation',id:'f'+i,texExpression,children:[{text:''}]},{text:''},
    ]}));
    editor.loadBlock({bodyFont:'Arial, SimHei',fontSize:18,document:JSON.stringify({version:1,value})});
    const families = name => name.split(',').map(s => s.trim().replace(/["']/g,'')).filter(f => !/^MJX-.*-ZERO$/i.test(f));
    const result = [];
    for (const mathFont of ['mathjax-newcm','mathjax-lete']) {
      editor.setStyle({mathFont});
      await editor.settle();
      for (const family of ['Arial, SimHei','Calibri, SimSun']) {
        editor.setStyle({bodyFont:family});
        const {vectorScene} = await editor.exportVectorBlock();
        const preview = Array.from(document.querySelectorAll('#plateMount .inline-formula'), el =>
          Array.from(el.querySelectorAll('mjx-utext'), run => families(getComputedStyle(run).fontFamily)));
        const svg = vectorScene.items.filter(item => item.kind === 'svg').map(item =>
          Array.from(new DOMParser().parseFromString(item.svg,'image/svg+xml').querySelectorAll('text'),
            run => families(run.getAttribute('font-family'))));
        result.push({expected:[families(family),families(family),['Times New Roman','SimSun','serif']],preview,svg});
      }
    }
    return result;
  });
  for (const {expected,preview,svg} of rows) for (const output of [preview,svg]) {
    assert.equal(output.length,3);
    output.forEach((runs,i) => {
      assert.ok(runs.length);
      for (const fonts of runs) assert.deepEqual(fonts,expected[i]);
    });
  }
  const source = '\\unknown{Wi _^~}';
  await page.evaluate(async latex => {
    window.vulgarEditor.loadBlock({mathFont:'mathjax-lete',bodyFont:'Arial',fontSize:25,latex});
    await window.vulgarEditor.settle();
  }, source);
  await checkColumns(page,source);
}

async function checkFontCycle(page) {
  const fonts = await page.evaluate(async () => {
    const editor = window.vulgarEditor;
    const ids = Array.from(document.querySelector('#mathFont').options, option => option.value);
    const value = ['E=mc^2','i\\hbar\\partial_t\\Psi=\\hat{H}\\Psi','\\mathbf{h}\\mathcal{h}\\mathbb{R}\\mathfrak{H}']
      .map((texExpression,i) => ({type:'p',children:[
        {text:''},{type:'inline_equation',id:'cycle'+i,texExpression,children:[{text:''}]},{text:''},
      ]}));
    editor.loadBlock({fontSize:18,layoutWidthPt:500,bodyFont:'Arial',document:JSON.stringify({version:1,value})});
    const glyphs = doc => JSON.stringify(Array.from(doc.querySelectorAll('#plateMount mjx-c'), el => {
      const style = doc.defaultView.getComputedStyle(el), before = doc.defaultView.getComputedStyle(el,'::before');
      const box = el.getBoundingClientRect();
      return [el.textContent,style.fontFamily,style.fontStyle,style.fontWeight,before.content,before.fontFamily,box.width,box.height];
    }));
    const preview = document.createElement('iframe');
    preview.style.cssText = 'position:absolute;left:-4000px;width:1000px;height:850px';
    document.body.append(preview);
    const previous = new Map();
    try {
      for (const mathFont of [...ids,'mathjax-fira','mathjax-lete','mathjax-newcm']) {
        editor.setStyle({mathFont});
        const {html} = await editor.exportBlock();
        const {vectorScene} = await editor.exportVectorBlock();
        const actual = MathJax.startup.output.font.constructor.NAME.toLowerCase();
        if (actual !== mathFont.replace('-','')) throw Error('Wrong output font: '+actual);
        await new Promise(resolve => { preview.onload = resolve; preview.srcdoc = html; });
        await Promise.all([document.fonts.ready,preview.contentDocument.fonts.ready]);
        const live = glyphs(document);
        if (live === '[]' || live !== glyphs(preview.contentDocument)) throw Error('Live/export glyph mismatch: '+mathFont);
        const vectors = vectorScene.items.filter(item => item.kind === 'svg').map(item => {
          const svg = new DOMParser().parseFromString(item.svg,'image/svg+xml');
          return [item.width,item.height,Array.from(svg.querySelectorAll('path'),el => el.getAttribute('d'))];
        });
        if (vectors.length !== value.length || vectors.some(row => !row[2].length)) throw Error('Missing paths: '+mathFont);
        const signature = JSON.stringify([live,vectors]);
        if (previous.has(mathFont) && previous.get(mathFont) !== signature) throw Error('Font reuse mismatch: '+mathFont);
        previous.set(mathFont,signature);
      }
      return previous.size;
    } finally { preview.remove(); }
  });
  assert.equal(fonts,12);
}

async function checkFormulaWorkspace(page) {
  await page.setViewportSize({width:1120,height:690});
  const panel = page.locator('#mathPanel');
  const preview = page.locator('#preview');
  const inspector = page.locator('#formulaInspector');
  await page.evaluate(async () => {
    window.vulgarEditor.latex('x', {display:true});
    await window.vulgarEditor.settle();
  });
  assert.equal(await inspector.isVisible(),false,'The inspector should start collapsed.');
  const canvas = await preview.boundingBox(), board = await panel.boundingBox();
  assert.ok(canvas && board && board.x >= canvas.x + canvas.width - 1,'Expected the input board beside the canvas.');
  await panel.locator('#formulaLayout').selectOption('inline');
  await panel.locator('#showLatex').click();
  await page.locator('#latexPane').waitFor({state:'visible'});
  assert.equal(await page.locator('#latexSource').innerText(),'x');
  await page.locator('#closeInspector').click();
  await page.locator('#showSyntaxTree').click();
  await page.locator('#syntaxTreePane').waitFor({state:'visible'});
  await page.locator('#closeInspector').click();
  await panel.locator('#importLatex').click();
  await page.locator('#latexImportDialog').waitFor({state:'visible'});
  await page.keyboard.press('Escape');
  await page.locator('#latexImportDialog').waitFor({state:'hidden'});
  await page.locator('#toggleMathPanel').click();
  await panel.waitFor({state:'hidden'});
  await page.locator('#toggleMathPanel').click();
  await panel.waitFor({state:'visible'});

  await page.setViewportSize({width:390,height:700});
  const compact = await preview.boundingBox(), lower = await panel.boundingBox();
  const formula = await page.locator('#formula').boundingBox();
  assert.ok(compact && lower && formula && lower.y >= compact.y + compact.height - 1 &&
    lower.y < 700 && formula.y >= compact.y && formula.y + formula.height <= compact.y + compact.height + 1 &&
    formula.x >= 0 && formula.x + formula.width <= 391,'Expected the formula above the input board on a phone.');
  await page.locator('#formula').click();
  await page.keyboard.press('End');
  await page.keyboard.insertText('+2');
  const {source,display} = await page.evaluate(() => {
    const editor = window.vulgarEditor;
    editor.load(editor.save());
    return editor.content();
  });
  assert.equal(source,'x+2');
  assert.equal(display,false);

  // Oversized inline math scrolls on the sheet, with the final glyph still reachable.
  const fits = await page.evaluate(async () => {
    const editor = window.vulgarEditor;
    editor.latex(Array(32).fill('a+b').join('+'), {display:false});
    await editor.settle();
    const flow = document.querySelector('#textFlow'), preview = document.querySelector('#preview');
    flow.scrollLeft = flow.scrollWidth;
    return flow.scrollLeft > 0 && preview.scrollWidth === preview.clientWidth &&
      flow.querySelector('mjx-math').getBoundingClientRect().right <= flow.getBoundingClientRect().right + 1;
  });
  assert.ok(fits,'The end of a long inline formula should remain visible on the sheet.');
}

async function checkSingle(page) {
  const result = await page.evaluate(async () => {
    const sdk = await import('/client/index.js');
    const options = {baseUrl:'/assets/'};
    const host = document.createElement('div');
    host.style.cssText = 'width:1100px;height:720px';
    document.body.append(host);
    const editor = await sdk.mountFormulaEditor(host,options);
    const svg = await sdk.createSvgRenderer(options), print = await sdk.createPrintRenderer(options);
    try {
      const current = () => editor.frame.contentWindow.MathJax.startup.output.font.constructor.NAME;
      const latex = 'E=mc^2';
      editor.latex(latex,{mathFont:'mathjax-lete',display:false});
      await editor.settle();
      const saved = editor.save(), initial = current();
      editor.setMathFont('mathjax-fira');
      await editor.settle();
      const switched = current(), dirty = editor.isDirty();
      editor.load(saved);
      await editor.settle();
      const layout = {widthPt:300};
      const html = await Promise.all([
        editor.print(layout), print.formula({nativeJson:saved},layout),
        print.formula({latex,mathFont:'mathjax-lete'},layout),
      ]);
      const rendered = await Promise.all(['mathjax-newcm','mathjax-lete','mathjax-fira',undefined].map(
        mathFont => svg.formula({latex,mathFont,fontSizePt:18})));
      let invalid = 0;
      try { editor.setMathFont('invalid-font'); } catch { invalid++; }
      try { await svg.formula({latex,mathFont:'invalid-font',fontSizePt:18}); } catch { invalid++; }
      return {initial,switched,dirty,restored:current(),font:editor.content().mathFont,invalid,
        printed:html.map(value => value.includes('LETE-V') && value.includes('mjx-container')),
        widths:rendered.map(item => item.widthPt)};
    } finally {
      editor.dispose(); svg.dispose(); print.dispose();
    }
  });
  assert.equal(result.initial,'MathJaxLete');
  assert.equal(result.switched,'MathJaxFira');
  assert.equal(result.dirty,true);
  assert.equal(result.restored,result.initial);
  assert.equal(result.font,'mathjax-lete');
  assert.equal(result.invalid,2);
  assert.deepEqual(result.printed,[true,true,true]);
  assert.equal(new Set(result.widths).size,3);
  assert.equal(result.widths[0],result.widths[3]);
}

async function checkRestrictedTags(page) {
  const results = await page.evaluate(async () => {
    const sdk = await import('/client/index.js');
    const options = {baseUrl:'/assets/', features:{equationNumbering:false}};
    const print = await sdk.createPrintRenderer(options), svg = await sdk.createSvgRenderer(options);
    const body = 'x+\\text{(1)}';
    const sources = [body, body+'\\tag{TAG}', body+'\\tag*{TAG}', '\\def\\mytag#1{\\tag{#1}}'+body+'\\mytag{TAG}'];
    const result = [];
    try {
      for (const latex of sources) {
        const html = await print.formula({latex, display:true}, {widthPt:300}, {equationNumberOffset:41});
        const doc = new DOMParser().parseFromString(html,'text/html');
        const vector = await svg.formula({latex, display:true, fontSizePt:18});
        const image = new DOMParser().parseFromString(vector.svg,'image/svg+xml');
        result.push({
          text:doc.querySelector('mjx-mtext')?.textContent,
          firstNumber:doc.querySelector('[data-print-first-number]')?.dataset.printFirstNumber,
          printTags:doc.querySelectorAll('mjx-mlabeledtr, mjx-labels mjx-c').length,
          svgTags:image.querySelectorAll('[data-mml-node="mlabeledtr"]').length,
          viewBox:image.documentElement.getAttribute('viewBox'),
          paths:Array.from(image.querySelectorAll('path'), path => path.getAttribute('d')),
        });
      }
      return result;
    } finally { print.dispose(); svg.dispose(); }
  });
  const [plain, ...tagged] = results;
  assert.equal(plain.text, '(1)');
  assert.equal(plain.firstNumber, '0');
  assert.equal(plain.printTags, 0);
  assert.equal(plain.svgTags, 0);
  assert.ok(plain.viewBox && plain.paths.length);
  for (const rendered of tagged) assert.deepEqual(rendered, plain);
}

async function main() {
  const server = createDemoServer();
  let browser;
  try {
    await once(server.listen(0,'127.0.0.1'),'listening');
    const origin = 'http://127.0.0.1:'+server.address().port;
    browser = await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL || undefined});
    const page = await browser.newPage({viewport:{width:1300,height:850}});
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => {
      const url = route.request().url();
      if (url === origin+'/host') return route.fulfill({contentType:'text/html',body:'<!doctype html><body>'});
      if (url.startsWith(origin+'/') || url.startsWith('data:')) return route.continue();
      errors.push(url);
      return route.abort();
    });
    for (const name of ['block','formula']) {
      await page.goto(origin+'/assets/'+name+'.html');
      await page.waitForFunction(() => window.vulgarEditor?.version === 1);
      await page.evaluate(async name => {
        const editor = window.vulgarEditor;
        if (name === 'block') editor.loadBlock({latex:'x',mathFont:'mathjax-lete'});
        else editor.latex('x',{mathFont:'mathjax-lete'});
        await editor.settle();
      },name);
      await checkPalette(page);
      if (name === 'block') await page.locator('#plateMount .inline-formula').first().click();
      else await page.evaluate(() => window.vulgarEditor.focus());
      await page.waitForFunction(() => document.activeElement?.id === 'mathInput');
      await page.keyboard.press('End');
      await page.keyboard.insertText('\\iWiW');
      await checkColumns(page,'\\iWiW');
      if (name === 'block') {
        await checkBlock(page);
        await checkFontCycle(page);
      } else {
        await page.evaluate(() => {
          window.vulgarEditor.latex('');
          document.querySelector('[data-insert="chem-ce"]').click();
        });
        await page.keyboard.insertText('H2O');
        await checkColumns(page,'H2O');
        await page.evaluate(async () => {
          window.vulgarEditor.commit();
          await window.vulgarEditor.settle();
        });
        assert.equal(await page.locator('#preview .math-code,#preview mjx-merror').count(),0);
        await checkFormulaWorkspace(page);
      }
    }
    await page.goto(origin+'/host');
    await checkSingle(page);
    await checkRestrictedTags(page);
    assert.deepEqual(errors,[]);
    console.log('Passed lazy previews, monospace source, chemistry, CJK, all 12 math fonts, saved formulas, print and SVG.');
  } finally {
    if (browser) await browser.close();
    server.closeAllConnections();
    server.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
