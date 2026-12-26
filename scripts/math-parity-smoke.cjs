// SPDX-License-Identifier: GPL-3.0-or-later
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const {startDemoServer} = require('./demo.cjs');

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
  const matrix = page.locator('button[data-category="矩阵与多行"]');
  const bounds = await matrix.evaluate(async button => {
    await document.fonts.ready;
    const [open, close] = button.querySelectorAll('[data-mml-node=mo]');
    const table = button.querySelector('[data-mml-node=mtable]').getBoundingClientRect();
    return [open.getBoundingClientRect().right, table.left, table.right, close.getBoundingClientRect().left];
  });
  const [open, left, right, close] = bounds;
  assert.ok(open <= left && left < right && right <= close, 'Matrix preview brackets overlap cells: '+bounds);
  await matrix.click();
  await page.waitForFunction(() => {
    const samples = document.querySelectorAll('.structure-group:not([hidden]) .structure-preview');
    return samples.length && Array.from(samples).every(el => el.querySelector('mjx-container'));
  });
}

async function checkColumns(page, source) {
  const cells = page.locator('#preview .inline-formula .math-code text:not(:empty)');
  await page.waitForFunction(length => document.querySelectorAll(
    '#preview .inline-formula .math-code text:not(:empty)'
  ).length === length, source.length);
  const glyphs = await cells.evaluateAll(async els => {
    await document.fonts.ready;
    return els.map(el => [el.closest('.math-code-space') ? ' ' : el.textContent.normalize('NFKC'), el.getComputedTextLength() * Math.abs(el.getScreenCTM().a)]);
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
    for (const mathFont of ['mathjax-newcm','mathjax-dinish','mathjax-lete','mathjax-noto']) {
      editor.setStyle({mathFont});
      await editor.settle();
      for (const family of ['Arial, SimHei','Calibri, SimSun']) {
        editor.setStyle({bodyFont:family});
        const {vectorScene} = await editor.exportVectorBlock();
        const preview = Array.from(document.querySelectorAll('#plateMount .inline-formula'), el =>
          Array.from(el.querySelectorAll('text:not(:empty)'), run => families(getComputedStyle(run).fontFamily)));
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

// Editor markup may flatten the original TeX row, so test the mounted
// equations as well as the bare MathJax conversions for each font.
async function checkMathLayout(page, mathFont, {gap, rule, height, floorShift}) {
  const cases = [
    '\\sqrt{\\sum_{i=1}^4 x_i^2}',
    '\\genfrac{}{}{0.12em}{}{\\frac{a}{b}}{c}',
    '\\left\\lfloor\\frac{a}{\\frac{b}{c}}\\right\\rfloor',
    '\\left\\lceil\\frac{\\frac{b}{c}}{a}\\right\\rceil',
    '\\left\\lceil\\frac{a}{\\frac{b}{c}}\\right\\rceil',
    '\\left\\lfloor\\frac{\\frac{b}{c}}{a}\\right\\rfloor',
  ];
  const checks = await page.evaluate(async ({formulas, mathFont}) => {
    const editor = window.vulgarEditor;
    const value = formulas.map((texExpression, i) => ({
      type:'equation', id:'layout'+i, texExpression, numbered:false, children:[{text:''}],
    }));
    for (const [i, texExpression] of formulas.slice(2).entries()) {
      value.push({type:'p', children:[
        {text:''}, {type:'inline_equation', id:'inline'+i, texExpression, children:[{text:''}]}, {text:''},
      ]});
    }
    const rows = [];
    editor.setStyle({mathFont});
    await editor.settle();
    const output = MathJax.startup.output, original = output.processMath;
    let gap, padding;
    output.processMath = function(root, parent) {
      const result = original.call(this, root, parent);
      function visit(n) {
        if (n.node.kind === 'msqrt') gap = n.getPQ(n.surd.getBBox())[1];
        if (n.node.kind === 'munderover') {
          const base = n.baseChild.getOuterBBox(), under = n.underChild.getOuterBBox();
          padding = n.getBBox().d - (under.d * under.rscale - n.getUnderKV(base, under)[1]);
        }
        n.childNodes.forEach(visit);
      }
      visit(root);
      return result;
    };
    try { for (const fontSize of [9, 12, 16, 20, 24, 32, 42, 60, 72]) {
      editor.loadBlock({mathFont,fontSize,layoutWidthPt:500,document:JSON.stringify({version:1,value})});
      await editor.settle();
      const maths = document.querySelectorAll('#plateMount mjx-container > svg');
      const [, custom, ...fractions] = maths;
      const [floor, ceil] = fractions;
      const offset = svg => Array.from(svg.querySelectorAll('[data-mml-node=mo]'),
        mo => -svg.getScreenCTM().inverse().multiply(mo.getScreenCTM()).f/1000);
      const {vectorScene} = await editor.exportVectorBlock();
      const lineWidths = Array.from(custom.querySelectorAll('[data-mml-node=mfrac] > rect'),
        line => line.height.baseVal.value/1000);
      const differences = [];
      const vectors = vectorScene.items.filter(item => item.kind === 'svg').slice(2);
      if (vectors.length !== 8 || fractions.length !== 8) throw Error('Missing fractions for '+mathFont);
      const heights = fractions.map((math, i) => {
        const item = vectors[i];
        const svg = new DOMParser().parseFromString(item.svg, 'image/svg+xml').documentElement;
        // Measure the exported outlines at their actual point size. Comparing
        // just the outer height misses a numerator shifted inside the signs.
        svg.style.cssText = 'position:fixed;visibility:hidden;left:0;top:0;width:'+item.width+'pt;height:'+item.height+'pt';
        document.body.append(svg);
        try {
          const edges = (parent, selector) => {
            const y = parent.getBoundingClientRect().top + parseFloat(getComputedStyle(parent).paddingTop);
            return Array.from(parent.querySelectorAll(selector), el => {
              const r = el.getBoundingClientRect();
              return [r.top-y, r.bottom-y];
            }).sort(([a], [b]) => a-b).flat();
          };
          for (const [htmlTag, svgTag, count] of [['use','use',5], ['rect','rect',2]]) {
            const preview = edges(math, htmlTag), exported = edges(svg, svgTag);
            if (preview.length !== 2*count || exported.length !== 2*count) throw Error('Missing fraction elements for '+mathFont);
            differences.push(...preview.map((y, j) => Math.abs(y-exported[j])));
          }
          return svg.viewBox.baseVal.height;
        } finally { svg.remove(); }
      });
      rows.push({fontSize, floor:offset(floor), ceil:offset(ceil), gap, padding, heights, lineWidths,
        maxDifference: Math.max(...differences)});
    } } finally { output.processMath = original; }
    return rows;
  }, {formulas:cases, mathFont});
  for (const row of checks) {
    assert.ok(Math.abs(row.gap-gap) < 0.001, JSON.stringify(row));
    assert.ok(Math.abs(row.padding - 0.1) < 0.001, JSON.stringify(row));
    assert.ok(row.floor.length === 2 && row.floor.every(y => y < floorShift), JSON.stringify(row));
    assert.ok(row.ceil.length === 2 && row.ceil.every(y => y > 0.3), JSON.stringify(row));
    assert.deepEqual(row.heights.slice(0, 4), Array(4).fill(height), mathFont);
    assert.ok(row.maxDifference < 0.05, JSON.stringify(row));
    assert.equal(row.lineWidths.length, 2);
    assert.ok(Math.abs(row.lineWidths[0] - rule) < 0.002, JSON.stringify(row));
    assert.ok(Math.abs(row.lineWidths[1] - 0.12) < 0.002, JSON.stringify(row));
  }
}

async function checkPrintedFractionCenters(page) {
  const snapshots = await page.evaluate(async () => {
    const editor = window.vulgarEditor;
    const texExpression = '\\sqrt{1+\\sqrt{5}}\\quad\\sqrt{\\dfrac{1}{\\dfrac{2}{\\dfrac{3}{\\dfrac{4}{5}}}}}';
    const value = [{type:'p', children:[
      {text:''}, {type:'inline_equation', id:'nested', texExpression, children:[{text:''}]}, {text:''},
    ]}];
    editor.loadBlock({fontSize:10, mathFont:'mathjax-noto', layoutWidthPt:204.82, paddingPt:3.2,
      document:JSON.stringify({version:1,value})});
    await editor.settle();
    const live = document.querySelector('#plateMount mjx-container > svg');
    const original = live.outerHTML, block = await editor.exportBlock();
    const print = await editor.print({widthPt:198.42});
    const {vectorScene} = await editor.exportVectorBlock();
    if (live.outerHTML !== original || document.querySelector('iframe[title="PDF preparation"]'))
      throw Error('Export modified the live fractions or left a print frame behind');
    return [original, block.html, print, vectorScene.items.find(item => item.kind === 'svg').svg];
  });
  const output = await page.context().browser().newPage();
  let reference;
  try {
    await output.emulateMedia({media:'print'});
    for (const html of snapshots) {
      assert.doesNotMatch(html, /<script\b/i);
      await output.setContent(html);
      const rows = await output.evaluate(() =>
        Array.from(document.querySelectorAll('[data-mml-node=mfrac] > rect'), rect => {
          const svg = rect.ownerSVGElement;
          const ctm = svg.getScreenCTM().inverse().multiply(rect.getScreenCTM());
          const {x,y,width,height} = rect.getBBox();
          const center = new DOMPoint(x+width/2, y+height/2).matrixTransform(ctm);
          return [center.x, center.y, width*ctm.a, height*Math.abs(ctm.d)];
        }));
      assert.equal(rows.length, 4);
      reference ??= rows;
      rows.flat().forEach((n,i) => assert.ok(Math.abs(n-reference.flat()[i]) < 0.001, JSON.stringify(rows)));
    }
  } finally { await output.close(); }
}

async function checkNotoFractions(page) {
  const rows = await page.evaluate(async () => {
    const editor = window.vulgarEditor;
    const expressions = ['\\frac{a}{b}', '\\frac{g}{b}', 'x^{\\frac{a}{b}}',
      '\\frac{1}{\\frac{a}{b}}', '\\genfrac{}{}{0.06em}{}{a}{b}', '\\dfrac{a}{b}',
      '\\genfrac{}{}{0.12em}{}{a}{b}'];
    const value = expressions.map((texExpression, i) => ({type:'p', children:[
      {text:''}, {type:'inline_equation', id:'frac'+i, texExpression, children:[{text:''}]}, {text:''},
    ]}));
    editor.loadBlock({fontSize:10, mathFont:'mathjax-noto', document:JSON.stringify({version:1,value})});
    await editor.settle();
    const {vectorScene} = await editor.exportVectorBlock();
    const vectors = vectorScene.items.filter(item => item.kind === 'svg');
    const html = await editor.print({widthPt:360});
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:absolute;left:-4000px;width:600px;height:800px';
    document.body.append(frame);
    try {
      await new Promise(resolve => { frame.onload = resolve; frame.srcdoc = html; });
      await Promise.all([document.fonts.ready, frame.contentDocument.fonts.ready]);
      const gap = (b, line) => b.getBoundingClientRect().top - line.getBoundingClientRect().bottom;
      const measure = math => {
        const b = math.querySelector('use[data-c="1D44F"]');
        const fraction = b.closest('[data-mml-node=mfrac]');
        const line = fraction.querySelector(':scope > rect');
        const numerator = fraction.querySelector('use');
        const ink = line.getBoundingClientRect();
        return {gap:gap(b,line), above:gap(line,numerator), thickness:ink.height, width:ink.width,
          em:Math.abs(line.getScreenCTM().a)*1000,
          hint:line.ownerDocument.defaultView.getComputedStyle(line).shapeRendering.toLowerCase()};
      };
      const live = Array.from(document.querySelectorAll('#plateMount .inline-formula'), measure);
      const print = Array.from(frame.contentDocument.querySelectorAll('svg.inline-formula'), measure);
      return expressions.map((tex, i) => {
        const item = vectors[i];
        const svg = new DOMParser().parseFromString(item.svg, 'image/svg+xml').documentElement;
        svg.style.cssText = 'position:absolute;visibility:hidden;width:'+item.width+'pt;height:'+item.height+'pt';
        document.body.append(svg);
        try {
          return {tex, live:live[i], print:print[i], vector:measure(svg)};
        } finally { svg.remove(); }
      });
    } finally { frame.remove(); }
  });
  for (const {tex,live,print,vector} of rows) {
    // Noto's b reaches the minimum clearance of one rule in text style
    // and three rules in display style. Measure the ink as well as its box.
    for (const sample of [live,print,vector]) {
      const rule = sample.em * Number(tex.match(/\{([\d.]+)em\}/)?.[1] ?? 0.071);
      const clearance = rule * (tex.includes('dfrac') ? 3 : 1);
      assert.ok(sample.above > 0 && Math.abs(sample.thickness-rule) < 0.05 &&
        Math.abs(sample.width-vector.width) < 0.05 && Math.abs(sample.gap-clearance) < 0.06 &&
        Math.abs(sample.gap-vector.gap) < 0.08, JSON.stringify({tex,live,print,vector}));
      assert.equal(sample.hint, 'auto', tex);
    }
  }
  const zoom = page.locator('#documentZoomDock select');
  const rule = page.locator('#plateMount [data-mml-node=mfrac] > rect').last();
  const hint = () => rule.evaluate(el => getComputedStyle(el).shapeRendering.toLowerCase());
  try {
    for (const scale of [50,100,1500]) {
      await zoom.selectOption(String(scale));
      assert.equal(await hint(), 'auto');
      const height = await rule.evaluate(el => el.getBoundingClientRect().height);
      assert.ok(Math.abs(height*100/scale - rows.at(-1).live.thickness) < 0.005);
    }
    await page.emulateMedia({media:'print'});
    assert.equal(await hint(), 'auto');
  } finally {
    await page.emulateMedia({media:'screen'});
    await zoom.selectOption('100');
  }
}

async function checkFontCycle(page) {
  assert.equal(await page.locator('#mathFont option[value="mathjax-dinish"]').textContent(),'DINish Math SemiCondensed');
  assert.equal(await page.locator('#mathFont option[value="mathjax-noto"]').textContent(),'Noto Sans Math');
  const fonts = await page.evaluate(async () => {
    const editor = window.vulgarEditor;
    const ids = Array.from(document.querySelector('#mathFont').options, option => option.value);
    const value = ['E=mc^2','i\\hbar\\partial_t\\Psi=\\hat{H}\\Psi','\\mathbf{h}\\mathcal{h}\\mathbb{R}\\mathfrak{H}\\mathscr{h}\\mathbfcal{Az}\\mathbfscr{Az}',
      "C'_1",'\\underbrace{x+y}_{k}',
      '\\sqrt{x}+\\sqrt[123]{\\rule{1em}{1em}}+x^{\\sqrt{1+\\sqrt{2}}}+'+
        '\\left(\\left[\\left\\{\\sqrt{\\rule{0pt}{8em}x}\\right\\}\\right]\\right)',
      '\\left[\\rule{0pt}{4.1em}x\\right]\\left\\lfloor\\rule{0pt}{4.1em}x\\right\\rfloor'+
        '\\left\\lceil\\rule{0pt}{4.1em}x\\right\\rceil']
      .map((texExpression,i) => ({type:'p',children:[
        {text:''},{type:'inline_equation',id:'cycle'+i,texExpression,children:[{text:''}]},{text:''},
      ]}));
    editor.loadBlock({fontSize:18,layoutWidthPt:500,bodyFont:'Arial',document:JSON.stringify({version:1,value})});
    const glyphs = doc => JSON.stringify(Array.from(doc.querySelectorAll(
      doc === document ? '#plateMount .inline-formula use' : 'svg.inline-formula use'
    ), el => {
      const glyph = doc.getElementById(el.href.baseVal.slice(1));
      if (!glyph) throw Error('Unresolved SVG glyph '+el.href.baseVal);
      return [el.dataset.c,glyph.getAttribute('d')];
    }));
    const preview = document.createElement('iframe');
    preview.style.cssText = 'position:absolute;left:-4000px;width:1000px;height:850px';
    document.body.append(preview);
    const previous = new Map();
    try {
      for (const mathFont of [...ids,'mathjax-fira','mathjax-dinish','mathjax-lete','mathjax-noto','mathjax-newcm']) {
        editor.setStyle({mathFont});
        const {html} = await editor.exportBlock();
        const {vectorScene} = await editor.exportVectorBlock();
        const actual = MathJax.startup.output.font.constructor.NAME.toLowerCase();
        if (actual !== mathFont.replace('-','')) throw Error('Wrong output font: '+actual);
        await new Promise(resolve => { preview.onload = resolve; preview.srcdoc = html; });
        await Promise.all([document.fonts.ready,preview.contentDocument.fonts.ready]);
        const live = glyphs(document);
        if (live === '[]' || live !== glyphs(preview.contentDocument)) throw Error('Live/export glyph mismatch: '+mathFont);
        const formulas = document.querySelectorAll('#plateMount .inline-formula');
        const vectors = vectorScene.items.filter(item => item.kind === 'svg').map((item,index) => {
          const svg = new DOMParser().parseFromString(item.svg,'image/svg+xml').documentElement;
          // The script stack and under-accent rows must allow negative glyph
          // metrics. Compare baselines, independent of the font's design.
          if (index===3 || index===4) {
            const positions = root => Array.from(root.querySelectorAll('use'), c =>
              root.getScreenCTM().inverse().multiply(c.getScreenCTM()).f/1000);
            const live = positions(formulas[index].querySelector('mjx-container > svg'));
            document.body.append(svg);
            try {
              for (const root of [svg, preview.contentDocument.querySelectorAll('svg.inline-formula')[index]]) {
                const ys = positions(root);
                if (live.length < 2 || ys.length !== live.length || ys.some((y,i) => Math.abs(y-live[i]) > 0.001))
                  throw Error('Script or accent baseline drift: '+mathFont+' '+index);
              }
            } finally { svg.remove(); }
          }
          if (index===5) {
            const web=formulas[index].querySelectorAll('[data-mml-node=msqrt],[data-mml-node=mroot]');
            const print=preview.contentDocument.querySelectorAll('[data-mml-node=msqrt],[data-mml-node=mroot]');
            const roots=svg.querySelectorAll('[data-mml-node="msqrt"],[data-mml-node="mroot"]');
            if (web.length!==5 || print.length!==5 || roots.length!==5) throw Error('Missing radicals: '+mathFont);
            const fences=svg.querySelectorAll('[data-mml-node="mo"] > path[fill-rule="evenodd"]');
            if (fences.length!==6) throw Error('Missing tall parentheses, brackets or braces: '+mathFont);
            for (const tree of [formulas[index],print[0].closest('svg.inline-formula')]) {
              const nodes=tree.querySelectorAll('[data-mml-node=mo]:has(> path[fill-rule="evenodd"])');
              if (nodes.length!==fences.length) throw Error('Missing web or print fences: '+mathFont);
              for (const [i,node] of nodes.entries()) {
                const path=node.querySelector(':scope > path:only-child');
                const d=path?.getAttribute('d');
                if (!d || !/^M[^MmZz]+Z$/.test(d) || d!==fences[i].getAttribute('d') ||
                    node.ownerDocument.defaultView.getComputedStyle(node).clipPath!=='none' ||
                    Math.abs(path.getBoundingClientRect().height-node.getBoundingClientRect().height)>0.1)
                  throw Error('Split, clipped or mismatched fence: '+mathFont+' '+i);
              }
            }
            document.body.append(svg);
            try {
              for (const [i,root] of roots.entries()) {
                const outline=root.querySelector(':scope > path[data-c="221A"]');
                const d=outline?.getAttribute('d');
                if (!d || !/^M[^MmZz]+Z$/.test(d) || root.querySelector(':scope > rect:not([data-bgcolor])'))
                  throw Error('Expected one closed SVG radical: '+mathFont+' '+i);
                // Compare the bar with the normal distance from its outside
                // corner to the inner diagonal, in local SVG units.
                const [left,,end,weight,inside,x,y]=d.match(/-?[\d.]+/g).map(Number);
                const slope=(inside-x)/(y-weight);
                const stroke=(inside-left+slope*weight)/Math.hypot(1,slope);
                if (!(end>inside && weight>0 && Math.abs(stroke-weight)<0.01))
                  throw Error('Uneven radical weight: '+mathFont+' '+i);
                for (const sqrt of [web[i],print[i]]) {
                  const paths=sqrt.querySelectorAll(':scope > path[data-c="221A"]');
                  if (paths.length!==1 || paths[0].getAttribute('d')!==d ||
                      sqrt.querySelector(':scope > rect:not([data-bgcolor])') ||
                      (i===1 && Math.abs(sqrt.querySelector('[data-bgcolor]').getBoundingClientRect().right-
                        paths[0].getBoundingClientRect().right)>Math.abs(sqrt.getScreenCTM().a)))
                    throw Error('Web/print radical differs from SVG: '+mathFont+' '+i);
                }
                // Even with a wide index the rule must end at the right
                // edge of the one-em radicand.
                if (i===1 && Math.abs(root.querySelector('[data-bgcolor]').getBoundingClientRect().right-
                    outline.getBoundingClientRect().right)>Math.abs(root.getScreenCTM().a))
                  throw Error('Shifted SVG radical rule: '+mathFont);
              }
            } finally { svg.remove(); }
          }
          if (index===6) {
            // The same asymmetric operand must span the same height in all
            // three pairs. A clipped or shortened sign can still be connected.
            document.body.append(svg);
            try {
              const web=formulas[index], printed=preview.contentDocument.querySelectorAll('svg.inline-formula')[index];
              for (const tree of [web,printed,svg]) {
                const paths=tree.querySelectorAll('[data-mml-node="mo"] > path');
                if (paths.length!==6) throw Error('Missing square, floor or ceiling outlines: '+mathFont);
                const {top,bottom}=paths[0].getBoundingClientRect();
                for (const path of paths) {
                  const r=path.getBoundingClientRect();
                  if (r.height<=0 || Math.abs(r.top-top)>0.1 || Math.abs(r.bottom-bottom)>0.1)
                    throw Error('Floor or ceiling differs from square brackets: '+mathFont);
                }
              }
            } finally { svg.remove(); }
          }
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
  assert.equal(fonts,14);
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
      flow.querySelector('mjx-container > svg').getBoundingClientRect().right <= flow.getBoundingClientRect().right + 1;
  });
  assert.ok(fits,'The end of a long inline formula should remain visible on the sheet.');
}

async function checkStandaloneFormula(page, origin) {
  // Host the full formula page, with its file toolbar and keyboard shortcuts.
  const url = origin+'/assets/standalone-formula.html?locale=en';
  const html = readFileSync(path.join(__dirname,'../math-editor.html'),'utf8')
    .replace('src="standalone-math-editor.js"','src="formula.js"');
  await page.route(url, route => route.fulfill({contentType:'text/html; charset=utf-8',body:html}));
  await page.setViewportSize({width:1120,height:690});
  await page.goto(url);
  await page.waitForFunction(() => window.vulgarEditor?.version === 1);
  const edit = latex => page.evaluate(async source => {
    const editor = window.vulgarEditor;
    editor.latex(source,{display:false,mathFont:'mathjax-lete'});
    editor.focus();
    await editor.settle();
  },latex);
  await edit('x');
  await page.keyboard.press('End');
  await page.keyboard.insertText('\\iWiW');
  await checkColumns(page,'\\iWiW');

  await edit('x+y');
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+ArrowLeft');
  const colorButton = page.getByRole('button',{name:'Formula color',exact:true});
  const palette = page.getByRole('dialog',{name:'Formula color',exact:true});
  const source = () => page.evaluate(() => window.vulgarEditor.content().source);
  await colorButton.click();
  await palette.getByRole('combobox',{name:'Color target'}).selectOption('background');
  await palette.locator('[data-palette="presets"] [data-math-color="#FFFFBF"]').click();
  assert.equal(await source(),'x+\\bbox[0px,#FFFFBF]{y}');
  assert.equal(await page.locator('#mathInput').evaluate(input => input === document.activeElement),true);
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal(await source(),'x+y');
  await page.keyboard.press('ControlOrMeta+y');
  assert.equal(await source(),'x+\\bbox[0px,#FFFFBF]{y}');
  await colorButton.click();
  await palette.locator('[data-palette="presets"] [data-math-color="#BF0000"]').click();
  assert.equal(await source(),'x+\\bbox[0px,#BF0000]{y}');
  await colorButton.click();
  await palette.getByRole('button',{name:'Remove background',exact:true}).click();
  assert.equal(await source(),'x+y');

  await colorButton.click();
  await palette.getByRole('combobox',{name:'Color target'}).selectOption('text');
  await palette.locator('[data-palette="presets"] [data-math-color="#FFFFBF"]').click();
  assert.equal(await source(),'x+\\textcolor[RGB]{255,255,191}{y}');
  await colorButton.click();
  await palette.locator('[data-palette="presets"] [data-math-color="#0000FF"]').click();
  assert.equal(await source(),'x+\\textcolor[RGB]{0,0,255}{y}');
  await colorButton.click();
  await palette.locator('[data-palette="presets"] [data-math-color="#0000BF"]').click();
  assert.equal(await source(),'x+\\textcolor[RGB]{0,0,191}{y}');

  await colorButton.click();
  assert.equal(await palette.locator('details').count(),0);
  await palette.locator('[data-palette="presets"] [data-math-color="#008080"]').click();
  assert.equal(await source(),'x+\\textcolor[RGB]{0,128,128}{y}');

  await page.evaluate(() => {
    window.testFormulaFiles = {opened:0,written:''};
    window.showOpenFilePicker = async () => { window.testFormulaFiles.opened++; return []; };
    window.showSaveFilePicker = async () => ({
      name:'formula.vulgar-math',
      async createWritable() {
        return {async write(data) { window.testFormulaFiles.written = data; },async close() {}};
      },
    });
  });
  await page.keyboard.press('ControlOrMeta+s');
  await page.waitForFunction(() => window.testFormulaFiles.written && !window.vulgarEditor.isDirty());
  await page.keyboard.press('ControlOrMeta+o');
  await page.waitForFunction(() => window.testFormulaFiles.opened === 1);
}

async function checkSingle(page, family) {
  const result = await page.evaluate(async family => {
    const sdk = await import('/client/index.js');
    const options = {baseUrl:'/assets/'};
    const host = document.createElement('div');
    host.style.cssText = 'width:1100px;height:720px';
    document.body.append(host);
    const editor = await sdk.mountFormulaEditor(host,options);
    const svg = await sdk.createSvgRenderer(options), print = await sdk.createPrintRenderer(options);
    try {
      const current = () => editor.frame.contentWindow.MathJax.startup.output.font.constructor.NAME;
      const mathFont = 'mathjax-'+family.toLowerCase(), prefix = family === 'Lete' ? '-MJF-' : '-'+family.toUpperCase()+'-';
      const latex = family === 'Dinish'
        ? 'A\\otimes B\\ne C^2\\quad{\\textstyle\\int f}\\quad{\\displaystyle\\idotsint_D g}' +
          '\\quad\\micro\\perthousand\\celsius\\circledS\\boldsymbol{\\alpha}\\quad a\\smile b\\smallsmile c'
        : 'E=mc^2';
      editor.latex(latex,{mathFont,display:false});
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
        print.formula({latex,mathFont},layout),
      ]);
      if (family === 'Dinish') {
        // Check the gaps after the operator and relation in the restored
        // editor and in both print paths, including the superscript group.
        const live = editor.frame.contentDocument.querySelector('#preview');
        // In detached print pages getScreenCTM() is unavailable. Accumulate
        // the actual local SVG transforms without touching the live tree.
        const position = el => {
          let m = new DOMMatrix();
          for (; el && el.localName !== 'svg'; el = el.parentElement) {
            const list = el.transform?.baseVal;
            for (let i = (list?.numberOfItems || 0)-1; i >= 0; i--)
              m = DOMMatrix.fromMatrix(list.getItem(i).matrix).multiply(m);
          }
          return m;
        };
        const uses = (root, id) => Array.from(root.querySelectorAll('use[data-c]')).filter(c =>
          c.href.baseVal.endsWith(prefix+id));
        for (const root of [live, ...html.map(text => new DOMParser().parseFromString(text, 'text/html'))]) {
          const letters = Array.from(root.querySelectorAll('use[data-c]'));
          const glyphs = letters.map(c => String.fromCodePoint(parseInt(c.dataset.c,16))).join('').replaceAll('\u2062','');
          if (!glyphs.includes('µ‰℃Ⓢ𝜶')) throw Error('Missing DINish unit symbols or bold Greek: '+glyphs);
          for (const id of ['normal-2297','normal-2260','normal-2323','-tex-variant-2323','-smallop-222B']) {
            if (uses(root,id).length !== 1) throw Error('Missing DINish operator or variant: '+id);
          }
          // The DINish operator and relation have 0.083 and 0.139 em of
          // space on either side. Verify actual advances through the msup.
          const x = letters.slice(0,5).map(c => position(c).e);
          if ([0,659.3,1336.7,2027.6,2663.4].some((expected,i) => Math.abs(expected-x[i]) > 0.6))
            throw Error('Missing DINish spacing in preview or print: '+JSON.stringify(x));
          const integrals = uses(root,'-largeop-222B'), dots = uses(root,'normal-22EF');
          if (integrals.length !== 2 || dots.length !== 1 ||
              Math.abs(position(dots[0]).e - position(integrals[0]).e - 384) > 0.5 ||
              Math.abs(position(integrals[1]).e - position(dots[0]).e - 742) > 0.5) {
            throw Error('Asymmetric or missing DINish idotsint spacing');
          }
        }
        const ink = id => uses(live,id)[0].getBBox();
        if (ink('-largeop-222B').height < 1.9 * ink('-smallop-222B').height)
          throw Error('DINish display integral clipped to inline height');
        if (Math.abs(ink('-tex-variant-2323').width / ink('normal-2323').width - 322 / 452) > 0.01)
          throw Error('Incorrect DINish arc widths in preview');
        const symbols = await svg.formula({latex,mathFont,fontSizePt:18,outlineOnly:true});
        const paths = new DOMParser().parseFromString(symbols.svg,'image/svg+xml');
        const arcs = Array.from(paths.querySelectorAll('path[data-c="2323"]'), p => p.getAttribute('d'));
        if (new Set(arcs).size !== 2) throw Error('DINish SVG merged the two arc forms');
        for (const c of 'µ‰℃Ⓢ𝜶') {
          const code = c.codePointAt(0).toString(16).toUpperCase();
          if (!paths.querySelector('path[data-c="'+code+'"]')) throw Error('Missing DINish outline for '+c);
        }
        // Compare the actual outline and canvas, including the size of
        // limits, scripts and combining accents in the standalone renderer.
        const outline = async latex => {
          const result = await svg.formula({latex,mathFont,display:true,fontSizePt:18,outlineOnly:true});
          const doc = new DOMParser().parseFromString(result.svg,'image/svg+xml');
          const paths = Array.from(doc.querySelectorAll('path'), p => p.getAttribute('d'));
          if (!paths.length) throw Error('Missing DINish outline for '+latex);
          return JSON.stringify([doc.documentElement.getAttribute('viewBox'),paths]);
        };
        for (const [input,expected] of [
          ['v\u20D7','\\vec{v}'], ['x\u0302','\\hat{x}'], ['A⊊\uFE00B','A\\varsubsetneq B'],
          ['x²⁰','x^{20}'], ['x₁','x_1'], ['\\bigtimes_{i=1}^n A_i','⨉_{i=1}^n A_i'],
          ['\\boldsymbol{𝑥_𝑖}','\\boldsymbol{x_i}'], ['\\not\\subseteqq','\\nsubseteqq'],
          ["f'(x)",'f^{\\prime}(x)'],
          ['\\ring{x}','\\mathring{x}'],
        ]) {
          if (await outline(input) !== await outline(expected)) throw Error('DINish mismatch for '+input+' and '+expected);
        }
        // A group around the base of a Unicode operator can change its
        // size or move its limits when an editable formula is serialized.
        for (const op of '⨉⨝⨞') {
          const expr = op+'_{i=1}^n A_i';
          editor.latex(expr,{mathFont,display:true});
          await editor.settle();
          editor.load(editor.save());
          await editor.settle();
          if (op === '⨉' && !live.querySelector('[data-mml-node=munderover]')) throw Error('Lost DINish product limits');
          if (await outline(expr) !== await outline(editor.content().source)) {
            throw Error('DINish operator changed after saving '+expr);
          }
        }
        // Compare the actual under-accent baselines in local math units.
        // CSS padding cannot represent the negative height of these glyphs.
        for (const latex of ['\\underbrace{x+y}_{k}', '\\underparen{AB}']) {
          editor.latex(latex,{mathFont,display:true});
          await editor.settle();
          const web = live.querySelector('[data-mml-node=munder]');
          const base = web.querySelector('use');
          const accent = web.querySelector('use[data-c="F0E74"],use[data-c="F0E7C"]');
          const result = await svg.formula({latex,mathFont,display:true,fontSizePt:18,outlineOnly:true});
          const root = new DOMParser().parseFromString(result.svg,'image/svg+xml').documentElement;
          const pathFor = c => root.querySelector('path[data-c="'+c.dataset.c+'"]');
          const distance = position(pathFor(accent)).f - position(pathFor(base)).f;
          if (!accent || !pathFor(accent) || !pathFor(base) ||
              Math.abs(position(accent).f-position(base).f - distance) > 0.5)
            throw Error('DINish under-accent drift: '+latex);
        }
        for (const pair of ['⟨⟩','⟪⟫','⟮⟯','⦃⦄','⦅⦆','⦇⦈','⦉⦊','⦋⦌','⦍⦎','⦏⦐','⦑⦒',
          '⦓⦔','⦕⦖','⦗⦘','⧘⧙','⧚⧛','⧼⧽','⦀⦀','⧸⧹','⟬⟭','❲❳']) {
          await outline('\\left'+pair[0]+'\\frac{\\widecheck{ABC}}{x}\\right'+pair[1]);
        }
        // The editor splits a double prime into two editable \prime nodes.
        // The baseline Unicode character and the raised ones share U+2032.
        editor.latex("f′+g''",{mathFont,display:true});
        await editor.settle();
        const primes = editor.save();
        editor.load(primes);
        await editor.settle();
        const primePrint = await print.formula({nativeJson:primes},layout);
        for (const root of [live,new DOMParser().parseFromString(primePrint,'text/html')]) {
          const marks = uses(root,'-tex-variant-2032');
          if (uses(root,'normal-2032').length !== 1 || marks.length !== 2 ||
              Math.abs(position(marks[1]).e-position(marks[0]).e-175.3) > 0.5) {
            throw Error('Incorrect DINish prime position or spacing in preview or print');
          }
        }
        const pasted = 'v\u20D7+x²⁰+A⊊\uFE00B';
        editor.latex(pasted,{mathFont});
        await editor.settle();
        const printed = await print.formula({latex:pasted,mathFont},layout);
        for (const root of [live,new DOMParser().parseFromString(printed,'text/html')]) {
          if (root.querySelector('text:not(:empty),[data-mml-node=merror]') || !root.querySelector('[data-mml-node=mover]') ||
              !root.querySelector('[data-mml-node=msup]') || !uses(root,'-tex-variant-228A').length) {
            throw Error('Missing DINish Unicode sequence in preview or print: '+root.nodeName);
          }
        }
        editor.load(saved);
        await editor.settle();
        // Standalone images clip at the viewBox. Check the actual ink on
        // both sides of narrow accents, including a negative left edge.
        for (const latex of ['\\hat{i}', '\\bar{x}', '\\ddddot{x}', '\\widehat{AB}', '\\prime', '\\overline{x}',
          '\\overset{\\sum}{x}', '\\overset{\\int}{x}', '\\underset{\\prod}{x}']) {
          for (const outlineOnly of [false,true]) {
            const result = await svg.formula({latex,mathFont,fontSizePt:18,outlineOnly});
            const root = new DOMParser().parseFromString(result.svg,'image/svg+xml').documentElement;
            document.body.append(root);
            try {
              const box = root.viewBox.baseVal, ink = root.getBBox();
              if (Math.abs(result.widthPt - box.width * 0.018) > 0.0001 ||
                  Math.abs(result.depthPt - Math.max(0,box.y+box.height)*0.018) > 0.0001) {
                throw Error('Incorrect DINish image metrics for '+latex);
              }
              if (/^\\(over|under)set/.test(latex)) {
                if (ink.y < box.y - 0.5 || ink.y + ink.height > box.y + box.height + 0.5) {
                  throw Error('Clipped DINish operator in '+latex);
                }
              } else if (latex === '\\overline{x}') {
                // The overline uses a clipped extender wider than the bar.
                if (box.width !== 457) throw Error('DINish overline incorrectly widened');
              } else if (ink.width <= 0 || ink.x < box.x-0.1 || ink.x+ink.width > box.x+box.width+0.1) {
                throw Error('Clipped DINish SVG for '+latex);
              }
            } finally {
              root.remove();
            }
          }
        }
      }
      if (family === 'Dinish' || family === 'Noto') {
        // The shared chemistry extension is initialized with the default
        // font. An annotated arrow needs the selected font's extenders.
        const formula = {latex:'\\ce{A <=>[heat][cool] B}',mathFont};
        editor.latex(formula.latex,{mathFont});
        await editor.settle();
        const printed = await print.formula(formula,layout);
        for (const root of [editor.frame.contentDocument.querySelector('#preview'),
          new DOMParser().parseFromString(printed,'text/html')]) {
          if (root.querySelector('[data-mml-node=merror]') || !root.querySelector(
              '[data-mml-node=mo]:has(> use[data-c="E402"]):has(> use[data-c="E404"]) > svg use[data-c="E403"]')) {
            throw Error('Missing '+family+' chemistry arrow in '+root.nodeName+': '+Array.from(root.querySelectorAll('[data-mml-node=mo] use'),c=>c.dataset.c));
          }
        }
        const vector = await svg.formula({...formula,fontSizePt:18,outlineOnly:true});
        if (!vector.svg.includes('<path')) throw Error('Missing chemistry outlines for '+family);
        editor.load(saved);
        await editor.settle();
      }
      const rendered = await Promise.all(['mathjax-newcm',mathFont,'mathjax-fira',undefined].map(
        mathFont => svg.formula({latex,mathFont,fontSizePt:18})));
      let invalid = 0;
      try { editor.setMathFont('invalid-font'); } catch { invalid++; }
      try { await svg.formula({latex,mathFont:'invalid-font',fontSizePt:18}); } catch { invalid++; }
      const restored = current(), font = editor.content().mathFont;
      // A tall matrix needs a continuous outline for each brace.
      const matrix = String.raw`\left\{\begin{matrix}\int_0^1 x^2\,dx\\\sum_{k=1}^{n}k\\\sqrt{\frac{a}{b}}\\\alpha\le\pi\\\mathbb{R}\to\mathcal{A}\end{matrix}\right\}`;
      editor.latex(matrix,{mathFont,display:true});
      await editor.settle();
      const doc = editor.frame.contentDocument, preview = doc.querySelector('#preview');
      await doc.fonts.ready;
      const uses = Array.from(preview.querySelectorAll('use[data-c]'));
      const loaded = uses.some(c => c.href.baseVal.includes(prefix)) &&
        uses.every(c => doc.getElementById(c.href.baseVal.slice(1))?.hasAttribute('d'));
      const vector = await svg.formula({latex:matrix,mathFont,display:true,fontSizePt:18,outlineOnly:true});
      const image = new DOMParser().parseFromString(vector.svg,'image/svg+xml');
      return {initial,switched,dirty,restored,font,invalid,loaded,
        missing:preview.querySelectorAll('text:not(:empty),[data-mml-node=merror]').length,
        braces:Array.from(preview.querySelectorAll('[data-mml-node="mo"] > path:is([data-c="7B"],[data-c="7D"])'),p=>p.getAttribute('d')),
        outlined:Array.from(image.querySelectorAll('[data-mml-node="mo"] > path:is([data-c="7B"],[data-c="7D"])'),
          p=>p.getAttribute('d')),
        printed:html.map(value => value.includes(prefix) && value.includes('data-vn-page')),
        widths:rendered.map(item => item.widthPt)};
    } finally {
      editor.dispose(); svg.dispose(); print.dispose(); host.remove();
    }
  },family);
  assert.equal(result.initial,'MathJax'+family);
  assert.equal(result.switched,'MathJaxFira');
  assert.equal(result.dirty,true);
  assert.equal(result.restored,result.initial);
  assert.equal(result.font,'mathjax-'+family.toLowerCase());
  assert.ok(result.loaded, family+' glyphs were not resolved locally');
  assert.equal(result.missing,0, family+' used fallback text in a math expression');
  assert.equal(result.braces.length,2,family+' missing tall braces');
  assert.ok(result.braces.every(d=>/^M[^MmZz]+Z$/.test(d)),family+' split brace');
  assert.deepEqual(result.outlined,result.braces,family+' mismatched brace outlines');
  assert.equal(result.invalid,2);
  assert.deepEqual(result.printed,[true,true,true]);
  assert.equal(new Set(result.widths).size,3);
  assert.equal(result.widths[0],result.widths[3]);
}

async function checkDefinitionScope(page) {
  const result = await page.evaluate(async () => {
    const sdk = await import('/client/index.js');
    const options = {baseUrl:'/assets/',locale:'en'};
    const svg = await sdk.createSvgRenderer(options);
    const block = await sdk.createBlockRenderer(options);
    const use = '\\sdkLetter', define = '\\newcommand{\\sdkLetter}{q}\\sdkLetter';
    const render = latex => svg.formula({latex,fontSizePt:18,outlineOnly:true});
    const source = (...formulas) => ({document:JSON.stringify({version:1,value:formulas.map((texExpression,i) =>
      ({type:'p',children:[{text:'Term '},{type:'inline_equation',id:'f'+i,texExpression,children:[{text:''}]},{text:'.'}]}))})});
    const outcome = async job => {
      try { await job; return 'success'; } catch (error) { return error.message; }
    };
    try {
      // All jobs share one MathJax input processor per frame, including failed jobs.
      const independent = await Promise.all([define, use, '\\def\\sdkBad{q}\\missingCommand', '\\sdkBad', 'q']
        .map(latex => outcome(render(latex))));
      const colors = await Promise.all(['\\definecolor{red}{RGB}{1,2,3}\\textcolor{red}{x}', '\\textcolor{red}{x}']
        .map(async latex => (await render(latex)).svg.includes('#010203')));
      const together = source(define,use);
      const scene = (await block.renderVector(together)).vectorScene;
      const {html} = await block.render(together);
      const doc = new DOMParser().parseFromString(html,'text/html');
      const fresh = await outcome(block.render(source(use)));
      const recovered = await outcome(block.render(together));
      return {independent,colors,displayed:doc.querySelectorAll('[data-mml-node=math] use[data-c="1D45E"]').length,
        vectors:scene.items.filter(item=>item.kind==='svg'&&item.svg.includes('data-c="1D45E"')).length,
        fresh,recovered};
    } finally { svg.dispose(); block.dispose(); }
  });
  const [defined,stale,bad,partial,valid] = result.independent;
  assert.equal(defined,'success');
  for (const failure of [stale,bad,partial]) assert.match(failure,/Undefined control sequence/);
  assert.equal(valid,'success');
  assert.deepEqual(result.colors,[true,false]);
  assert.equal(result.displayed,2);
  assert.equal(result.vectors,2);
  assert.match(result.fresh,/invalid formulas/);
  assert.equal(result.recovered,'success');
}

async function checkStandaloneSvg(page) {
  const labels = await page.evaluate(async () => {
    const {createSvgRenderer} = await import('/client/index.js');
    const renderer = await createSvgRenderer({baseUrl:'/assets/'});
    const rows = [];
    try {
      for (const [font,latex] of [['newcm','\\sqrt{x}'],['noto','\\ddddot{I}'],['lete','\\check l'],['newcm','\\hat{j}'],
          ['bonum','j'],['pagella',"f'"],['stix2','\\ddot i'],['dejavu','\\sqrt{x}']]) {
        const result = await renderer.formula({latex,mathFont:'mathjax-'+font,fontSizePt:18,outlineOnly:true});
        const root = new DOMParser().parseFromString(result.svg,'image/svg+xml').documentElement;
        document.body.append(root);
        try {
          const box=root.viewBox.baseVal, ink=root.getBBox();
          if (latex==='\\sqrt{x}' && (!root.querySelector('[data-mml-node="msqrt"] > path[data-c="221A"]') ||
              root.querySelector('rect')))
            throw Error('Expected one standalone SVG radical outline: '+font);
          if (ink.width<=0 || ink.x<box.x-0.1 || ink.y<box.y-0.1 ||
              ink.x+ink.width>box.x+box.width+0.1 || ink.y+ink.height>box.y+box.height+0.1 ||
              Math.abs(result.depthPt-Math.max(0,box.y+box.height)*0.018)>0.0001) {
            throw Error('Clipped or misaligned standalone SVG: '+font+' '+latex);
          }
        } finally { root.remove(); }
      }
      for (const mathFont of ['mathjax-dinish','mathjax-newcm','mathjax-bonum']) {
        for (const latex of ['x+1\\tag{42}','\\frac{a+b}{x}\\tag*{A}','\\begin{align}x&=1\\tag{a}\\\\y&=2\\tag{b}\\end{align}']) {
          const result = await renderer.formula({latex,display:true,fontSizePt:18,mathFont,outlineOnly:true});
          const root = new DOMParser().parseFromString(result.svg,'image/svg+xml').documentElement;
          document.body.append(root);
          try {
            const box = root.getBoundingClientRect();
            const table = root.querySelector('svg[data-table] > g').getBoundingClientRect();
            const label = root.querySelector('svg[data-labels] > g').getBoundingClientRect();
            rows.push({fits:table.left>=box.left-1 && label.right<=box.right+0.1 && table.right<label.left &&
              label.top>=box.top-1 && label.bottom<=box.bottom+1 && table.width>0 && label.width>0,
              paths:root.querySelectorAll('svg[data-labels] path').length,text:root.querySelectorAll('text').length});
          } finally { root.remove(); }
        }
      }
      return rows;
    } finally { renderer.dispose(); }
  });
  for (const row of labels) {
    assert.ok(row.fits,'The tag should fit beside the expression in a standalone SVG');
    assert.ok(row.paths>0);
    assert.equal(row.text,0);
  }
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
          text:Array.from(doc.querySelectorAll('[data-mml-node=mtext] use'),
            el => String.fromCodePoint(parseInt(el.dataset.c,16))).join(''),
          firstNumber:doc.querySelector('[data-print-first-number]')?.dataset.printFirstNumber,
          printTags:doc.querySelectorAll('[data-mml-node=mlabeledtr],svg[data-labels] use').length,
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

async function checkMathFontPolicy(page) {
  const restrictedRequests = new Set();
  const recordFont = request => {
    const font = new URL(request.url()).pathname.match(/\/vendor\/(mathjax-[a-z0-9]+)\//)?.[1];
    if (!font || ['mathjax-bboldx','mathjax-mhchem'].includes(font)) return;
    for (let frame=request.frame();frame;frame=frame.parentFrame()) {
      if (new URL(frame.url() || 'about:blank').searchParams.get('mathFonts') === 'default') {
        restrictedRequests.add(font);
        break;
      }
    }
  };
  page.on('request',recordFont);
  try {
    const result = await page.evaluate(async () => {
      const sdk = await import('/client/index.js');
      const options = mathFonts => ({baseUrl:'/assets/',features:{mathFonts}});
      const host = () => document.body.appendChild(document.createElement('div'));
      const restricted = await sdk.mountFormulaEditor(host(),options('default'));
      const block = await sdk.mountBlockEditor(host(),options('default'));
      const all = await sdk.mountFormulaEditor(host(),options('all'));
      const svg = await sdk.createSvgRenderer(options('default')), reference = await sdk.createSvgRenderer(options('all'));
      const print = await sdk.createPrintRenderer(options('default'));
      const latex = 'E=mc^2';
      const runtime = editor => editor.frame.contentWindow.MathJax.startup.output.font.constructor.NAME;
      async function outlines(renderer,font) {
        const {svg:markup} = await renderer.formula({latex,mathFont:font,display:true,fontSizePt:18});
        const root = new DOMParser().parseFromString(markup,'image/svg+xml');
        return Array.from(root.querySelectorAll('path'),path => path.getAttribute('d'));
      }
      function printFamilies(html) {
        const doc = new DOMParser().parseFromString(html,'text/html');
        return [...new Set(Array.from(doc.querySelectorAll('use[data-c]'), el => el.href.baseVal))];
      }
      try {
        all.latex(latex,{display:true,mathFont:'mathjax-fira'});
        await all.settle();
        const oldFile = all.save();
        restricted.load(oldFile);
        restricted.setMathFont('mathjax-dinish');
        restricted.setMathFont('mathjax-lete');
        restricted.setMathFont('mathjax-noto');
        restricted.setMathFont('mathjax-newcm');
        await restricted.settle();
        block.loadBlock({latex,mathFont:'mathjax-fira'});
        block.setStyle({mathFont:'mathjax-newcm',paddingPt:6});
        await block.settle();
        const readOnlyFont = block.frame.contentDocument.querySelector('#mathFont');
        const layout={widthPt:300};
        const savedSettings = JSON.parse(restricted.save());
        const nativePrint = await printFamilies(await print.formula({nativeJson:oldFile},layout));
        const editorPrint = await printFamilies(await restricted.print(layout));
        const before = runtime(all);
        all.setMathFont('mathjax-stix2');
        await all.settle();
        return {
          choices:Array.from(readOnlyFont.options,option=>option.value),disabled:readOnlyFont.disabled,
          savedBlockFont:block.saveBlock().mathFont, savedFont:savedSettings.mathFont, live:runtime(restricted), before, after:runtime(all),
          nativePrint,editorPrint,restrictedOutlines:await outlines(svg,'mathjax-fira'),
          newcm:await outlines(reference,'mathjax-newcm'), fira:await outlines(reference,'mathjax-fira'),
        };
      } finally {
        for (const handle of [restricted,block,all,svg,reference,print]) handle.dispose();
      }
    });
    assert.equal(result.disabled,true);
    assert.deepEqual(result.choices,['mathjax-newcm']);
    assert.equal(result.savedFont,'mathjax-fira');
    assert.equal(result.savedBlockFont,'mathjax-fira');
    assert.equal(result.live,'MathJaxNewcm');
    assert.equal(result.before,'MathJaxFira');
    assert.equal(result.after,'MathJaxStix2');
    assert.ok(result.newcm.length);
    assert.deepEqual(result.restrictedOutlines,result.newcm);
    assert.notDeepEqual(result.fira,result.newcm);
    for (const families of [result.nativePrint,result.editorPrint]) {
      assert.ok(families.length && families.every(family => /-NCM-/i.test(family)), JSON.stringify(families));
    }
    assert.deepEqual([...restrictedRequests],['mathjax-newcm']);
  } finally {
    page.off('request',recordFont);
  }
}

async function main() {
  const server = await startDemoServer();
  let browser;
  try {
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
        await checkMathLayout(page,'mathjax-lete',{gap:0.142,rule:0.066,height:2959,floorShift:-0.4});
        await checkMathLayout(page,'mathjax-dinish',{gap:0.19,rule:0.071,height:2826,floorShift:-0.3});
        await checkNotoFractions(page);
        await checkPrintedFractionCenters(page);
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
        assert.equal(await page.locator('#preview .math-code,#preview [data-mml-node=merror]').count(),0);
        await checkFormulaWorkspace(page);
      }
    }
    await checkStandaloneFormula(page,origin);
    await page.goto(origin+'/host');
    await checkSingle(page,'Dinish');
    await checkSingle(page,'Lete');
    await checkSingle(page,'Noto');
    await checkDefinitionScope(page);
    await checkStandaloneSvg(page);
    await checkRestrictedTags(page);
    await checkMathFontPolicy(page);
    assert.deepEqual(errors,[]);
    console.log('Passed lazy previews, monospace source, formula colors, chemistry, CJK, all 14 math fonts, saved formulas, print and SVG.');
  } finally {
    if (browser) await browser.close();
    server.closeAllConnections();
    server.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
