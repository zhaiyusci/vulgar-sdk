// SPDX-License-Identifier: GPL-3.0-or-later
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {startDemoServer} = require('./demo.cjs');

const paragraph = (text, marks = {}) => ({type: 'p', children: [{text, ...marks}]});
const display = {
  type: 'p',
  children: [
    {text: ''},
    {type: 'inline_equation', id: 'display', display: true, numbered: false, texExpression: 'x+y', children: [{text: ''}]},
    {text: ''},
  ],
};
const long = prefix => Array.from({length: 70}, (_, i) => paragraph(prefix + ' line with spaces ' + i));

// DOM bounds alone pass when a transparent slot has no frame, or an
// absolutely positioned selection completely covers the formula.
async function mathPaint(page, target) {
  const png = await target.screenshot({scale: 'css'});
  return page.evaluate(async base64 => {
    const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], {type: 'image/png'}));
    const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
    ctx.drawImage(image, 0, 0);
    const {data} = ctx.getImageData(0, 0, image.width, image.height);
    image.close();
    let ink = 0, frame = 0, tint = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      if (Math.max(r, g, b) < 110) ink++;
      if (g < 215 && b > r) frame++;
      if (r > 160 && b - r > 25) tint++;
    }
    return {ink, frame, tint};
  }, png.toString('base64'));
}

async function checkMathPaint(page, kind) {
  const tex = 'x+\\frac{a}{b}+\\sqrt{y}+z_1';
  const value = [{type: 'p', children: [
    {text: ''}, {type: 'inline_equation', texExpression: tex, children: [{text: ''}]}, {text: ''},
  ]}];
  const mathFont = 'mathjax-dinish';
  if (kind === 'block') {
    await load(page, value, {mathFont, fontSize: 24, lineSpacing: 1.2, paddingPt: 0});
  } else {
    await page.evaluate(async ({kind, tex, value, mathFont}) => {
      const editor = window.vulgarEditor;
      if (kind === 'formula') editor.latex(tex, {display: false, mathFont});
      else editor.load(JSON.stringify({version: 1, value, typography: {mathFont, bodyPt: 18, bodyFont: 'Arial', mathPt: null}}));
      await editor.settle();
    }, {kind, tex, value, mathFont});
  }
  const math = page.locator('#textFlow .inline-formula').first();
  const before = await mathPaint(page, math);
  await math.locator('.math-item').first().click();
  await page.keyboard.press('Control+a');
  await math.locator('[data-math-highlight="selection"]').waitFor();
  const after = await mathPaint(page, math);
  assert.ok(before.ink > 10 && after.ink >= before.ink * .9, kind + ' selection obscured the math');
  assert.ok(after.tint > before.tint + 10, kind + ' selection has no visible background');
  if (kind === 'document') {
    const theme = await page.evaluate(() => document.documentElement.dataset.colorScheme);
    await page.evaluate(() => { document.documentElement.dataset.colorScheme = 'dark'; });
    const dark = await mathPaint(page, math);
    assert.ok(dark.tint > before.tint + 10, 'A dark menu theme made the paper selection dark');
    await page.evaluate(old => { document.documentElement.dataset.colorScheme = old; }, theme);
  }
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+ArrowRight');
  const band = await math.locator('[data-math-highlight="selection"]').boundingBox();
  const caret = await math.locator('.math-caret').boundingBox();
  assert.ok(Math.abs(band.x + band.width - caret.x) < 1, 'Caret jumped across the space before +');
  await page.locator('[data-category="上下标"]').click();
  // The power template consists entirely of two empty slots.
  const power = page.locator('[data-insert="power"] .structure-preview svg').first();
  await power.waitFor();
  assert.equal(await power.locator('.math-placeholder').count(), 2);
  assert.ok((await mathPaint(page, power)).frame > 5, kind + ' power template is blank');
}

async function checkDerivativeSlots(page) {
  await load(page, [{type: 'p', children: [
    {text: ''}, {...display.children[1], display: false, texExpression: 'f='}, {text: ''},
  ]}], {fontSize: 24, mathFont: 'mathjax-dinish'});
  const math = page.locator('#plateMount .inline-formula');
  await math.locator('.math-item').first().click();
  await page.keyboard.press('End');
  await page.locator('[data-category="物理记号"]').click();
  await page.locator('[data-insert="physics-fdv"]').click({button: 'right'});
  const option = page.locator('[data-variant="physics-fdvOrderFlat"]');
  await option.locator('mjx-container').waitFor();
  assert.equal(await option.locator('[data-mml-node=merror]').count(), 0);
  assert.equal(await option.locator('.math-placeholder').count(), 4);
  await option.click();
  const type = async text => {
    await page.keyboard.insertText(text);
    await page.evaluate(() => window.vulgarEditor.settle());
  };
  await math.locator('.math-placeholder.math-active-region').waitFor();
  await type('F');
  await page.keyboard.press('Tab');
  await type('x');
  // The same order is rendered twice. Clicking the right-hand copy
  // should keep the caret there while updating both copies.
  const slots = math.locator('.math-placeholder');
  assert.equal(await slots.count(), 2);
  await slots.last().click();
  const right = await slots.last().boundingBox();
  const caret = math.locator('.math-caret');
  assert.ok(Math.abs((await caret.boundingBox()).x - right.x) < 1);
  await type('2');
  assert.equal(await slots.count(), 0);
  assert.ok((await caret.boundingBox()).x > right.x);
  await page.keyboard.press('Shift+ArrowLeft');
  assert.equal(await math.locator('[data-math-highlight="selection"]').count(), 2);
  await type('3');
  assert.equal(await math.locator('use[data-c="33"]').count(), 2);
}

async function load(page, value, style = {}) {
  await page.evaluate(async input => {
    window.vulgarEditor.loadBlock(input);
    await window.vulgarEditor.settle();
  }, {document: JSON.stringify({version: 1, value}), layoutWidthPt: 360, bodyFont: 'Arial', fontSize: 18, ...style});
}

function geometry(page) {
  return page.evaluate(() => {
    const root = document.querySelector('#plateMount');
    const origin = root.getBoundingClientRect();
    return Array.from(root.querySelectorAll('.slate-p'), el => {
      if(el.dataset.vnBox){
        const [x,y,,h]=el.dataset.vnBox.split(' ').map(Number);
        const {a,d,e,f}=el.getScreenCTM();
        return {left:e-origin.left+x*a,top:f-origin.top+y*d,height:h*d,blank:!el.children.length};
      }
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        left: box.left - origin.left, top: box.top - origin.top, height: box.height,
        gutter: parseFloat(style.getPropertyValue('--office-list-marker')) || 0,
        breaks: el.querySelectorAll('br').length,
      };
    });
  });
}

async function checkLayout(page, output) {
  await load(page, [
    paragraph('Ordinary paragraph'),
    {...paragraph('Bullet'), indent: 1, listStyleType: 'disc'},
    {...paragraph('Nested'), indent: 2, listStyleType: 'circle'},
    {...paragraph('Numbered'), indent: 1, listStyleType: 'decimal', listRestart: 99},
    {...paragraph('Indented prose'), indent: 1},
    paragraph(''), paragraph('', {fontSize: '30pt'}), display, paragraph('Last paragraph'),
  ]);
  const html = await page.evaluate(async () => (await window.vulgarEditor.exportBlock()).html);
  await output.setContent(html);
  await output.evaluate(() => document.fonts.ready);
  const [live, printed] = await Promise.all([geometry(page), geometry(output)]);
  assert.equal(live.length, 9);
  assert.equal(printed.length, live.length);
  assert.equal(live[0].left, 0);
  assert.ok(live[1].gutter > 0);
  assert.equal(live[1].left, live[1].gutter, 'First list level added a paragraph indent');
  assert.equal(live[2].left, live[2].gutter + 24);
  assert.equal(live[3].left, live[1].left);
  assert.equal(live[4].left, 24);
  assert.ok(live[5].height > 0 && live[6].height > live[5].height, 'Blank line lost its authored size');
  assert.equal(printed[5].blank, true);
  assert.equal(printed[6].blank, true);
  assert.equal(printed[7].blank, false);
  assert.equal(await output.locator('svg.inline-formula.display-formula').count(), 1);
  assert.equal(await output.locator('[data-empty-text], [data-slate-zero-width]').count(), 0);
  for (let i = 0; i < live.length; i++) {
    for (const key of ['left', 'top', 'height']) {
      assert.ok(Math.abs(printed[i][key] - live[i][key]) < 1,
        'Exported paragraph ' + i + ' changed ' + key + ' from ' + live[i][key] + ' to ' + printed[i][key]);
    }
  }
}

async function checkPaperZoom(page) {
  const formula = {type: 'inline_equation', id: 'note', texExpression: '\\LaTeX', children: [{text: ''}]};
  await load(page, [{type: 'p', children: [{text: ''}, formula, {text: ''}]}], {
    layoutWidthPt: 141, paddingPt: 3, fontSize: 10, bodyFont: '', borderWidthPt: 1,
  });
  const zoom = page.locator('#documentZoomDock select');
  const original = await page.evaluate(async () => (await window.vulgarEditor.exportBlock()).heightPt);
  for (const percent of [200, 500, 1500, 50, 125, 100]) {
    await zoom.selectOption(String(percent));
    const {heightPt, stage, paper} = await page.evaluate(async () => {
      const {heightPt} = await window.vulgarEditor.exportBlock();
      const stage = document.getElementById('officePaperStage').getBoundingClientRect();
      const paper = document.getElementById('preview').getBoundingClientRect();
      return {heightPt, stage: stage.height, paper: paper.height};
    });
    assert.equal(heightPt, original, 'View zoom changed exported height');
    const expected = original * 96 / 72 * percent / 100;
    // The sheet's CSS height is rounded to layout pixels before scaling.
    assert.ok(Math.abs(stage - expected) < 0.1 && Math.abs(paper - expected) < Math.max(0.1, percent / 100 / 64),
      percent + '% zoom: expected ' + expected + 'px, stage ' + stage + 'px, paper ' + paper + 'px');
  }
  const plus = page.locator('#documentZoomDock select + button');
  await zoom.selectOption('200');
  await plus.click();
  assert.equal(await zoom.inputValue(), '250');
  await zoom.selectOption('1400');
  await page.keyboard.press('Control+=');
  assert.equal(await zoom.inputValue(), '1500');
  assert.ok(await plus.isDisabled());
  await page.keyboard.press('Control+-');
  assert.equal(await zoom.inputValue(), '1400');
  await page.locator('#blockViewport').dispatchEvent('wheel', {ctrlKey:true, deltaY:-100});
  assert.equal(await zoom.inputValue(), '1500');
  await page.keyboard.press('Control+0');
  assert.equal(await zoom.inputValue(), '100');
}

async function checkDocumentZoom(page) {
  const zoom = page.locator('#documentZoomDock select');
  await zoom.selectOption('1500');
  await page.evaluate(() => window.vulgarEditor.settle());
  const column = await page.locator('#textFlow .slate-p').first().evaluate(p => {
    const {width, left, top} = p.getBoundingClientRect();
    const surface = p.closest('.document-zoom-surface').getBoundingClientRect();
    return {width, gutter:left-surface.left, inset:top-surface.top};
  });
  assert.ok(column.width > 0 && column.gutter <= 81 && column.inset <= 57,
    'Zoomed document gutters obscured the text column: ' + JSON.stringify(column));
  assert.ok(await page.locator('#preview').evaluate(el => {
    el.scrollLeft = el.scrollWidth;
    return el.scrollLeft > 0;
  }), 'The magnified document must scroll horizontally');
  await page.locator('#documentZoomDock button').last().click();
  assert.equal(await zoom.inputValue(), '100');
}

async function checkMarks(page) {
  await load(page, [paragraph('Formatting marks follow the paper.')]);
  const toggle = page.locator('#documentToolsSection [aria-label="显示格式标记"]');
  await toggle.click();
  await page.waitForFunction(() => document.querySelector('canvas[data-formatting-marks]')?.width > 0);
  const zoom = page.locator('#documentZoomDock select');
  await zoom.selectOption('150');
  await page.waitForFunction(() => {
    const editor = document.querySelector('[data-slate-editor]').getBoundingClientRect();
    const marks = document.querySelector('canvas[data-formatting-marks]').getBoundingClientRect();
    return editor.width > 700 && ['left', 'top', 'width', 'height'].every(key => Math.abs(editor[key] - marks[key]) < 1);
  });
  await zoom.selectOption('100');
  await load(page, long('Scroll'));
  await page.locator('#blockViewport').evaluate(el => { el.scrollTop = 250; });
  await page.waitForFunction(() => {
    const clip = document.getElementById('blockViewport').getBoundingClientRect();
    const marks = document.querySelector('canvas[data-formatting-marks]').getBoundingClientRect();
    return document.getElementById('blockViewport').scrollTop > 100 && marks.height > 300 &&
      marks.left >= clip.left && marks.right <= clip.right && marks.top >= clip.top && marks.bottom <= clip.bottom;
  });
  await toggle.click();
  await page.locator('canvas[data-formatting-marks]').waitFor({state: 'detached'});
}

async function checkReuse(page) {
  await load(page, long('Previous'));
  const first = page.locator('#plateMount [data-slate-string]').first();
  await first.click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.waitForFunction(() => window.getSelection()?.toString().includes('Previous'));
  const areas = page.locator('#blockViewport, #editorSidebarContent');
  const initial = await areas.evaluateAll(els => els.map(el => { el.scrollTop = 200; return el.scrollTop; }));
  assert.equal(initial.length, 2);
  assert.ok(initial.every(n => n > 0), 'Test requires the paper and sidebar to be scrollable');
  await load(page, long('Current'));
  assert.deepEqual(await areas.evaluateAll(els => els.map(el => el.scrollTop)), [0, 0]);
  assert.equal(await page.evaluate(() => document.activeElement === document.body && !getSelection()?.rangeCount), true);
  await page.keyboard.insertText('Stray text');
  assert.equal(await page.evaluate(() => window.vulgarEditor.isDirty()), false);
  assert.doesNotMatch(await page.evaluate(() => window.vulgarEditor.save()), /Previous|Stray text/);

  const size = page.locator('#documentToolsSection input[data-plate-focus]').first();
  await size.fill('33');
  await load(page, [paragraph('Next')], {fontSize: 16});
  await page.waitForFunction(() => document.querySelector('#documentToolsSection input[data-plate-focus]').value === '16');
  await page.locator('[data-slot="popover-content"]').waitFor({state: 'hidden'});
  assert.equal(await page.evaluate(() => document.activeElement === document.body), true);

  await load(page, [display]);
  await page.locator('#plateMount .inline-formula').click();
  await page.locator('#formulaSourceButton').click();
  await page.locator('#formulaSourceInput').fill('old-source');
  await load(page, [paragraph('Replacement')]);
  assert.ok(await page.locator('#formulaSourceDialog').isHidden());
  assert.equal(await page.locator('#formulaSourceInput').inputValue(), '');
  assert.equal(await page.evaluate(() => document.activeElement === document.body), true);
  await first.click();
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+y');
  assert.equal(await first.textContent(), 'Replacement');
  assert.equal(await page.evaluate(() => window.vulgarEditor.isDirty()), false);
}

async function checkTrailingDisplay(page) {
  const legacy = {type:'equation',id:'tail',numbered:true,texExpression:'a=b',children:[{text:'',fontSize:'20pt'}]};
  const modern = {type:'p',children:[{text:''},{...legacy,type:'inline_equation',display:true},{text:''}]};
  const state=()=>page.evaluate(async()=>{
    const api=window.vulgarEditor;
    await api.settle();
    const saved=api.saveBlock();
    const nodes=JSON.parse(saved.document).value;
    const formula=nodes.flatMap(n=>n.children).find(n=>n.type==='inline_equation');
    return {rows:nodes.length, height:Number(document.querySelector('#preview').dataset.contentHeightPt),
      dirty:api.isDirty(), formula:formula&&[formula.id,formula.texExpression,formula.numbered,formula.children[0].fontSize],
      last:nodes.at(-1).children.at(-1).text};
  });
  const blank=page.locator('#plateMount .slate-p').last();
  for(const equation of [legacy,modern]){
    const body=paragraph('Text');
    await load(page,[body,equation]);
    const initial=await state();
    assert.equal(initial.rows,2,'A terminal formula must not generate a trailing paragraph');
    assert.deepEqual(initial.formula,['tail','a=b',true,'20pt']);
    assert.equal(initial.dirty,false);
    await load(page,[body,equation,paragraph('')]);
    const before=await state();
    assert.equal(before.rows,3,'Opening a saved document must preserve authored blank lines');
    assert.ok(before.height>initial.height);
    await blank.click({position:{x:6,y:10}});
    await page.keyboard.press('Backspace');
    const removed=await state();
    assert.deepEqual(removed,{...initial,dirty:true});
    await page.keyboard.press('Control+z');
    assert.deepEqual(await state(),before);
    await page.keyboard.press('Control+y');
    assert.deepEqual(await state(),removed);
    await page.keyboard.press('Enter');
    assert.equal((await state()).rows,3);
    await page.keyboard.press('Delete');
    assert.deepEqual(await state(),removed);
    const saved=await page.evaluate(()=>window.vulgarEditor.saveBlock());
    await page.evaluate(s=>window.vulgarEditor.loadBlock(s),saved);
    assert.deepEqual(await state(),initial);
    const output=await page.evaluate(async()=>{
      const e=window.vulgarEditor;
      const a=await e.exportBlock(),b=await e.exportVectorBlock();
      return [a.contentHeightPt,b.contentHeightPt,b.equationNumberCount];
    });
    assert.deepEqual(output,[initial.height,initial.height,1]);
    await load(page,[body,equation,paragraph(''),paragraph('Next')]);
    await page.locator('#plateMount .math-block-node + [data-empty-text="true"]').last().click();
    await page.waitForFunction(()=>document.activeElement?.matches('[data-slate-editor]')&&
      getSelection()?.anchorNode?.parentElement?.closest('.math-block-node + [data-empty-text="true"]'));
    await page.keyboard.press('Delete');
    assert.deepEqual(await state(),{...before,dirty:true,last:'Next'});
  }
  await load(page,[legacy,paragraph('More')]);
  await blank.click();await page.keyboard.press('End');await page.keyboard.press('Backspace');
  assert.equal((await state()).last,'Mor','Normal text editing must not remove a paragraph.');
}

async function checkParagraphEndClick(page, block) {
  const prefix = 'Several words fill most of this line and ';
  const value = [paragraph('Before'), {
    type: 'p', align: 'justify', ...(block ? {listStyleType: 'decimal', indent: 1} : {}),
    children: [
      {text: prefix},
      {type: 'inline_equation', id: 'end', texExpression: 'x+y', children: [{text: ''}]},
      {text: ''},
    ],
  }];
  if (block) {
    await load(page, value, {layoutWidthPt: 250});
    await page.locator('#documentZoomDock select').selectOption('125');
  } else {
    await page.evaluate(async source => {
      window.vulgarEditor.load(source);
      await window.vulgarEditor.settle();
    }, JSON.stringify({version: 1, value}));
  }
  const formula = page.locator('#textFlow .inline-formula');
  await formula.click();
  const point = await formula.evaluate(el => {
    const line = el.getBoundingClientRect();
    const paragraph = el.closest('.slate-p');
    const x = paragraph.getBoundingClientRect().right - 20;
    return {x, y: line.top + line.height / 2, gap: x - line.right,
      wrapped: line.top > paragraph.querySelector('[data-slate-string]').getClientRects()[0].bottom};
  });
  assert.ok(point.gap > 10, 'Click must land in the blank part of the line');
  if (block) assert.ok(point.wrapped, 'The list paragraph must wrap');
  await page.mouse.click(point.x, point.y);
  const afterFormula = await formula.evaluate(el => {
    const selection = window.getSelection();
    if (!selection.isCollapsed || !selection.rangeCount) return false;
    const caret = selection.getRangeAt(0).getBoundingClientRect();
    const math = el.getBoundingClientRect();
    return caret.height > 0 && Math.abs(caret.left - math.right) < 2 &&
      caret.top < math.bottom && caret.bottom > math.top;
  });
  assert.ok(afterFormula, 'The caret must be visible immediately after the formula');
  await page.keyboard.insertText('!');
  const children = await page.evaluate(block => {
    const editor = window.vulgarEditor;
    return JSON.parse(block ? editor.saveBlock().document : editor.save()).value[1].children;
  }, block);
  assert.deepEqual(children.map(node => node.text ?? node.texExpression), [prefix, 'x+y', '!']);
  if (block) await page.locator('#documentZoomDock select').selectOption('100');
}

async function readPresets(page) {
  const grid = page.locator('.color-picker:visible [data-palette="presets"]');
  await grid.waitFor();
  const swatches = await grid.locator('button').evaluateAll(buttons => buttons.map(button => ({
    name: button.dataset.colorName,
    value: button.dataset.officeColor ?? button.dataset.mathColor,
    top: button.getBoundingClientRect().top,
  })));
  assert.equal(swatches.length, 47);
  const rows = new Set(swatches.map(item => item.top));
  assert.deepEqual(Array.from(rows, top => swatches.filter(item => item.top === top).length), [7, 7, 7, 7, 7, 7, 5]);
  const primary = ['red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'magenta'];
  const secondary = ['brown', 'olive', 'lime', 'teal', 'violet', 'purple', 'pink'];
  const shades = hues => ['', '!75!black', '!25'].flatMap(suffix => hues.map(name => name + suffix));
  assert.deepEqual(swatches.map(item => item.name), [
    ...shades(primary), ...shades(secondary),
    'black', 'darkgray', 'gray', 'lightgray', 'white',
  ]);
  return swatches.map(item => item.value);
}

async function blockPresets(page) {
  await load(page, [paragraph('Sample')]);
  await page.getByText('Sample', {exact: true}).click();
  await page.keyboard.press('Control+a');
  const text = page.locator('[data-office-color-target="text"]');
  await text.click();
  const presets = await readPresets(page);
  assert.equal(new Set(presets).size, 46, 'red!25 and pink are distinct xcolor names for the same RGB value');
  assert.deepEqual([presets[14], presets[27]], ['#FFBFBF', '#FFBFBF']);
  assert.deepEqual([presets[5], presets[12], presets[19]], ['#0000FF', '#0000BF', '#BFBFFF']);
  assert.deepEqual(presets.slice(-5), ['#000000', '#404040', '#808080', '#BFBFBF', '#FFFFFF']);
  await page.keyboard.press('Escape');
  await page.locator('[data-office-color-target="background"]').click();
  assert.deepEqual(await readPresets(page), presets, 'Text and background must share all swatches in the same order');
  await page.keyboard.press('Escape');
  await text.focus();
  await page.keyboard.press('Enter');
  const focusedName = () => page.evaluate(() => document.activeElement.dataset.colorName);
  assert.equal(await focusedName(), 'red');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  assert.equal(await focusedName(), 'orange!75!black');
  await page.keyboard.press('ArrowDown');
  assert.equal(await focusedName(), 'orange!25');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await focusedName(), 'red!25');
  await page.keyboard.press('ArrowUp');
  assert.equal(await focusedName(), 'red!75!black');
  await page.keyboard.press('ArrowUp');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.officeColor), '#FF0000');
  await page.keyboard.press('Enter');
  const saved = await page.evaluate(() => JSON.parse(window.vulgarEditor.saveBlock().document).value);
  assert.equal(saved[0].children[0].color.toUpperCase(), '#FF0000');
  return presets;
}

async function checkFormulaPresets(page, presets) {
  await page.evaluate(async () => {
    const editor = window.vulgarEditor;
    editor.latex('x+y', {display: false});
    editor.focus();
    await editor.settle();
  });
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.getByRole('button', {name: 'Formula color', exact: true}).click();
  const target = page.getByRole('combobox', {name: 'Color target'});
  for (const key of ['text', 'background']) {
    await target.selectOption(key);
    assert.deepEqual(await readPresets(page), presets, 'Formula and block ' + key + ' colors must match');
  }
  await page.evaluate(() => window.vulgarEditor.dispose());
}

async function checkDocumentColor(page, presets) {
  const value = [
    {type: 'p', children: [
      {text: 'Start', bold: true, color: '#FE0000'}, // Former long-document red.
      {type: 'inline_equation', id: 'inline', texExpression: 'x', children: [{text: ''}]},
      {text: ' in prose'},
    ]},
    display,
    paragraph('End', {italic: true}),
  ];
  await page.evaluate(async source => {
    window.vulgarEditor.load(source);
    await window.vulgarEditor.settle();
  }, JSON.stringify({version: 1, value}));
  const content = page.locator('#textFlow [data-slate-string], #textFlow .inline-formula mjx-container > svg');
  const colors = () => content.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).color));
  const initial = await colors();
  assert.equal(initial.length, 5);
  await page.getByText('Start', {exact: true}).click();
  await page.keyboard.press('Control+a');
  await page.waitForFunction(() => /Start[\s\S]*End/.test(window.getSelection().toString()));
  await page.locator('[aria-label="Text color"]').click();
  assert.deepEqual(await readPresets(page), presets);
  await page.locator('[data-palette="presets"] [data-office-color="#FF0000"]').click();
  await page.waitForFunction(() => document.activeElement?.matches('[data-slate-editor]'));
  await page.evaluate(() => window.vulgarEditor.settle());
  assert.deepEqual(await colors(), Array(5).fill('rgb(255, 0, 0)'), 'Select all must color both prose and math');
  const saved = await page.evaluate(() => JSON.parse(window.vulgarEditor.save()).value);
  assert.equal(saved[0].children[0].bold, true);
  assert.equal(saved[2].children[0].italic, true);
  await page.keyboard.press('Control+z');
  await page.evaluate(() => window.vulgarEditor.settle());
  assert.deepEqual(await colors(), initial, 'One undo must restore the complete mixed selection');
  await page.keyboard.press('Control+a');
  await page.waitForFunction(() => /Start[\s\S]*End/.test(window.getSelection().toString()));
  await page.locator('[data-office-color-target="background"]').click();
  assert.deepEqual(await readPresets(page), presets);
  await page.locator('[data-palette="presets"] [data-office-color="#FFFFBF"]').click();
  await page.evaluate(() => window.vulgarEditor.settle());
  const highlighted = await page.evaluate(() => JSON.parse(window.vulgarEditor.save()).value);
  assert.match(highlighted[0].children[0].color, /^#fe0000$/i);
  assert.match(highlighted[0].children[0].backgroundColor, /^#ffffbf$/i);
  const equations = highlighted.flatMap(p => p.children).filter(node => node.type === 'inline_equation');
  assert.equal(equations.length, 2);
  for (const equation of equations) assert.match(equation.children[0].backgroundColor, /^#ffffbf$/i);
  const table = {type: 'table', children: [{type: 'tr', children: [
    {type: 'td', children: [paragraph('Cell')]},
  ]}]};
  await page.evaluate(async source => {
    window.vulgarEditor.load(source);
    await window.vulgarEditor.settle();
  }, JSON.stringify({version: 1, value: [paragraph('Before'), table, paragraph('After')]}));
  await page.getByText('Cell', {exact: true}).click();
  await page.keyboard.press('Control+a');
  await page.waitForFunction(() => window.getSelection().toString().trim() === 'Cell');
  await page.keyboard.press('Control+a');
  await page.waitForFunction(() => /Before[\s\S]*After/.test(window.getSelection().toString()));
  await page.evaluate(() => window.vulgarEditor.dispose());
}

async function main() {
  const server = await startDemoServer();
  let browser;
  try {
    browser = await chromium.launch({channel: process.env.BROWSER_CHANNEL || undefined, headless: true});
    const page = await browser.newPage({viewport: {width: 1280, height: 760}});
    const output = await browser.newPage();
    const errors = [];
    for (const target of [page, output]) target.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(15000);
    const origin = 'http://127.0.0.1:' + server.address().port;
    const response = await page.goto(origin + '/assets/block.html?locale=zh-CN');
    assert.equal(response.status(), 200, 'Build the SDK before running these checks.');
    await page.waitForFunction(() => window.vulgarEditor?.version === 1);
    await checkLayout(page, output);
    console.log('Passed list indent, blank line and display boundary export checks.');
    await checkTrailingDisplay(page);
    console.log('Passed terminal equation, blank line deletion, undo/redo, reopen and export checks.');
    await checkPaperZoom(page);
    console.log('Passed paper zoom and invariant export height checks.');
    await checkMarks(page);
    console.log('Passed formatting marks zoom and clipping checks.');
    await checkReuse(page);
    console.log('Passed block replacement focus, selection, scroll, dialog and history checks.');
    await checkParagraphEndClick(page, true);
    await checkMathPaint(page, 'block');
    await checkDerivativeSlots(page);
    const presets = await blockPresets(page);
    await page.evaluate(() => window.vulgarEditor.dispose());
    await page.goto(origin + '/assets/document.html?locale=en');
    await page.waitForFunction(() => window.vulgarEditor?.version === 1);
    await checkParagraphEndClick(page, false);
    await checkDocumentZoom(page);
    await checkMathPaint(page, 'document');
    console.log('Passed paragraph-end clicks after inline math in blocks and documents.');
    await checkDocumentColor(page, presets);
    await page.goto(origin + '/assets/formula.html?locale=en');
    await page.waitForFunction(() => window.vulgarEditor?.version === 1);
    await checkMathPaint(page, 'formula');
    console.log('Passed visible slot and selection ink checks in all three editors.');
    await checkFormulaPresets(page, presets);
    console.log('Passed shared xcolor palette with shades, tints and grays, mixed document colors and undo checks.');
    assert.deepEqual(errors, []);
  } finally {
    try { await browser?.close(); } finally { server.close(); }
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
