// SPDX-License-Identifier: GPL-3.0-or-later
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {startDemoServer} = require('./demo.cjs');

const paragraph = (...children) => ({type:'p', children});
const formula = display => ({
  type:'inline_equation', id:'sample', texExpression:'x+y', display, numbered:false, children:[{text:''}],
});
const block = (...value) => ({fontSize:24, document:JSON.stringify({version:1,value})});
const nodes = saved => JSON.parse(saved.document).value;
const formulas = saved => nodes(saved).flatMap(p=>p.children).filter(n=>n.type==='inline_equation');

async function checkEditing(page) {
  const load = data => page.evaluate(async data=>{
    window.vulgarEditor.loadBlock(data);
    await window.vulgarEditor.settle();
  },data);
  const save = () => page.evaluate(()=>window.vulgarEditor.saveBlock());
  const settle = () => page.evaluate(()=>window.vulgarEditor.settle());
  const math = page.locator('#plateMount .inline-formula').first();
  const press = key => page.keyboard.press(key);
  const text = page.getByText('选中正文',{exact:true});
  const paint = async (target,color) => {
    await page.locator('[data-office-color-target="'+target+'"]').click();
    await page.locator('[data-palette="presets"] [data-office-color="'+color+'"]').click();
  };

  const mixed = block(paragraph({text:'选中正文'}),paragraph({text:''},formula(true),{text:''}));
  await load(mixed);
  assert.equal(await page.locator('#mathPanel .math-color-button').count(),0);
  await text.click();
  await press('Home');
  await press('Shift+End');
  await page.waitForFunction(()=>window.getSelection()?.toString()==='选中正文');
  await paint('text','#FF0000');
  await paint('background','#FFFFBF');
  const prose = await save();
  assert.match(nodes(prose)[0].children[0].color,/^#ff0000$/i);
  assert.match(nodes(prose)[0].children[0].backgroundColor,/^#ffffbf$/i);
  assert.equal(formulas(prose)[0].texExpression,'x+y');
  await paint('text','#BF0000');
  assert.match(nodes(await save())[0].children[0].color,/^#bf0000$/i);
  // The same base and tint can be used in either role.
  await paint('background','#FF0000');
  await paint('text','#FFFFBF');
  const reversed = nodes(await save())[0].children[0];
  assert.match(reversed.color,/^#ffffbf$/i);
  assert.match(reversed.backgroundColor,/^#ff0000$/i);
  await paint('background','#0000BF');
  assert.match(nodes(await save())[0].children[0].backgroundColor,/^#0000bf$/i);
  await paint('text','#BFBFFF');
  await paint('background','#404040');
  const onGray = nodes(await save())[0].children[0];
  assert.match(onGray.color,/^#bfbfff$/i);
  assert.match(onGray.backgroundColor,/^#404040$/i);
  await math.click();
  await press('Control+a');
  await paint('text','#0000FF');
  await paint('background','#FFFFBF');
  const painted = await save();
  assert.match(formulas(painted)[0].texExpression,/\\textcolor\[RGB\]\{0,0,255\}/);
  assert.match(formulas(painted)[0].texExpression,/\\bbox\[0px,#FFFFBF\]/);
  await load(painted);
  assert.equal(formulas(await save())[0].texExpression,formulas(painted)[0].texExpression);
  await math.click();
  await press('Control+a');
  await page.locator('[data-office-color-target="background"]').click();
  await page.getByRole('button',{name:'无背景色',exact:true}).click();
  const cleared = formulas(await save())[0].texExpression;
  assert.doesNotMatch(cleared,/\\bbox/);
  assert.match(cleared,/\\textcolor/);
  // Moving focus to the custom input must keep this formula selection active.
  await page.locator('[data-office-color-target="background"]').click();
  const picker = page.locator('.color-picker:visible');
  const hex = picker.locator('input[type="text"]');
  const apply = picker.getByRole('button',{name:'应用',exact:true});
  await hex.fill('#c3de');
  assert.ok(await apply.isDisabled());
  await hex.fill('#c3defa');
  await apply.click();
  assert.match(formulas(await save())[0].texExpression,/\\bbox\[0px,#C3DEFA\]/);
  await page.waitForFunction(()=>document.activeElement?.id==='mathInput');
  console.log('通过正文和公式选区配色、保存与重开检查');

  const openImport = () => page.getByRole('button',{name:'导入 LaTeX',exact:true}).click();
  const source = page.locator('#latexImportSource');
  await math.click();
  await openImport();
  assert.equal(await page.locator('#latexImportMode').inputValue(),'replace');
  await source.fill('$$x');
  await press('Control+a');
  assert.equal(await source.evaluate(el=>el.selectionEnd-el.selectionStart),3);
  await page.locator('#latexImportApply').click();
  assert.ok(await page.locator('#latexImportError').textContent());
  await source.fill('\\[x^2+y^2=z^2\\]');
  await page.locator('#latexImportApply').click();
  await settle();
  const replaced = await save();
  assert.equal(formulas(replaced).length,1);
  assert.equal(formulas(replaced)[0].texExpression.replace(/[{}]/g,''),'x^2+y^2=z^2');
  await openImport();
  await source.fill('stale');
  await load(mixed);
  assert.ok(await page.locator('#blockLatexImport').isHidden());
  await openImport();
  assert.equal(await source.inputValue(),'');
  await page.locator('#latexImportMode').selectOption('inline');
  await page.locator('#blockLatexImport input[type=file]').setInputFiles({
    name:'formula.tex', mimeType:'text/plain', buffer:Buffer.from('\\(\\frac{a}{b}\\)'),
  });
  await page.waitForFunction(()=>document.querySelector('#latexImportSource').value.includes('frac'));
  await page.locator('#latexImportApply').click();
  await settle();
  assert.ok(formulas(await save()).some(node=>!node.display&&node.texExpression==='\\frac{a}{b}'));
  console.log('通过 LaTeX 导入校验、替换和会话重置检查');

  for(const [kind,method] of [['align','keyboard'],['gather','mouse'],['multline','keyboard']]) {
    await load({});
    await page.locator('#blockMultilineKind').selectOption('formula-'+kind);
    await page.locator('#blockMultiline').click();
    await page.waitForFunction(()=>document.activeElement?.id==='mathInput');
    await page.keyboard.insertText('a');
    await press('Home');
    if(method==='keyboard')await press('ArrowLeft');
    else await page.locator('#plateMount [data-empty-text="true"]:has(+ .math-block-node)').first().click();
    await page.waitForFunction(()=>document.activeElement?.matches('[data-slate-editor]'));
    await press('Enter');
    await page.keyboard.insertText('公式前的正文');
    const result = await save();
    assert.equal(nodes(result)[0].children[0].text,'公式前的正文',kind);
    assert.equal(formulas(result).length,1);
    assert.match(formulas(result)[0].texExpression,/a/);
    assert.doesNotMatch(formulas(result)[0].texExpression,/正文/);
  }
  console.log('通过多行公式键盘和鼠标退出、前置段落检查');

  const size = () => math.evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
  for(const display of [true,false]){
    await load(block(paragraph({text:'左侧',fontSize:'12pt'},formula(display),{text:'右侧',fontSize:'12pt'})));
    assert.equal(await size(),16);
  }
  await page.getByText('左侧',{exact:true}).click();
  await press('Control+Home');
  await press('Control+Shift+End');
  const input = page.getByRole('textbox',{name:'局部字号（pt）',exact:true});
  await input.fill('18');
  await input.press('Enter');
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('#plateMount .inline-formula')).fontSize==='24px');
  const resized = await save();
  assert.equal(formulas(resized)[0].children[0].fontSize,'18pt');
  // Slate can defer focus until its pending operations finish. Wait for the
  // toolbar to return focus so the editor receives the undo shortcut.
  await page.waitForFunction(()=>document.activeElement?.matches('[data-slate-editor]'));
  await press('Control+z');
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('#plateMount .inline-formula')).fontSize==='16px');
  await press('Control+y');
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('#plateMount .inline-formula')).fontSize==='24px');
  await load(resized);
  assert.equal(await size(),24);
  await page.evaluate(()=>window.vulgarEditor.setStyle({mathFontSize:30}));
  await settle();
  assert.equal(await size(),40);
  await load(block(paragraph({text:'新公式',fontSize:'10pt',color:'#0000ff',backgroundColor:'#ffff00'})));
  await page.getByText('新公式',{exact:true}).click();
  await press('End');
  await page.locator('#blockInline').click();
  await page.keyboard.insertText('x');
  await settle();
  const inserted = formulas(await save())[0].children[0];
  assert.equal(inserted.fontSize,'10pt');
  assert.equal(inserted.color,'#0000ff');
  assert.equal(inserted.backgroundColor,'#ffff00');
  assert.ok(Math.abs(await size()-40/3)<.01);
  assert.equal(await page.locator('#plateMount [data-mml-node=merror]').count(),0);
  console.log('通过旧公式局部字号、跨选区改字号、独立字号与新公式继承检查');

  const display = id => paragraph({text:''},{...formula(true),id},{text:''});
  const selectionBlock = block(display('first'),paragraph({text:'前文'},formula(false),{text:'后文'}),display('last'));
  const colors = () => page.locator('#textFlow [data-slate-string], #textFlow .inline-formula mjx-container > svg')
    .evaluateAll(elements=>elements.map(element=>getComputedStyle(element).color));
  const selectAll = async () => {
    await press('Control+a');
    await page.waitForFunction(()=>document.querySelectorAll('#textFlow [data-formula-selected="true"]').length===3);
  };
  await load(selectionBlock);
  const initialColors = await colors();
  assert.equal(initialColors.length,5);
  await selectAll(); // The host just loaded a block and left focus on the page.
  const outlined = () => page.locator('#textFlow .inline-formula').evaluateAll(elements=>
    elements.filter(element=>getComputedStyle(element).outlineStyle==='solid').length);
  assert.equal(await outlined(),3);
  await page.locator('#textFlow').blur();
  assert.equal(await outlined(),0,'Body selection paint must follow focus');
  await page.getByText('前文',{exact:true}).click();
  await selectAll();
  assert.equal(await outlined(),3);
  await paint('text','#FF0000');
  await settle();
  const red = Array(5).fill('rgb(255, 0, 0)');
  assert.deepEqual(await colors(),red);
  await press('Control+z');
  await settle();
  assert.deepEqual(await colors(),initialColors);
  await press('Control+y');
  await settle();
  assert.deepEqual(await colors(),red);
  await math.click();
  await press('Control+a');
  await selectAll();
  await paint('background','#FFFFBF');
  const colored = await save();
  assert.equal(nodes(colored).length,3);
  for(const equation of formulas(colored)){
    assert.equal(equation.texExpression,'x+y');
    assert.match(equation.children[0].color,/^#ff0000$/i);
    assert.match(equation.children[0].backgroundColor,/^#ffffbf$/i);
  }
  await load(colored);
  assert.deepEqual(await colors(),red);
  const backgrounds = await page.evaluate(async ()=>{
    const {html} = await window.vulgarEditor.exportBlock();
    const doc = new DOMParser().parseFromString(html,'text/html');
    return Array.from(doc.querySelectorAll('rect[fill="#ffffbf"]'),el=>+el.getAttribute('width'));
  });
  assert.ok(backgrounds.length>=5&&backgrounds.every(width=>width>0),'Prose and formulas must both retain highlights');
  const items = await page.evaluate(async ()=>(await window.vulgarEditor.exportVectorBlock()).vectorScene.items);
  const drawings = items.filter(item=>item.kind==='svg');
  assert.equal(drawings.length,3);
  for(const item of drawings)assert.match(item.svg,/fill="rgb\(255, 0, 0\)"/);
  for(const item of items.filter(item=>item.kind==='text'))assert.equal(item.color,'#ff0000');
  assert.ok(items.filter(item=>item.kind==='rect'&&item.color==='#ffffbf').length>=5);
  await page.getByText('后文',{exact:true}).click();
  await press('End');
  await press('Shift+Home');
  await paint('text','#0000FF');
  await settle();
  assert.deepEqual(await colors(),[red[0],...Array(3).fill('rgb(0, 0, 255)'),red[4]]);
  await selectAll();
  for(const [target,label] of [['text','默认文字颜色'],['background','无背景色']]){
    await page.locator('[data-office-color-target="'+target+'"]').click();
    await page.getByRole('button',{name:label,exact:true}).click();
  }
  await settle();
  assert.deepEqual(await colors(),initialColors);
  for(const equation of formulas(await save()))assert.equal(equation.children[0].backgroundColor,undefined);
  await selectAll();
  await page.keyboard.insertText('替换全文');
  assert.deepEqual(nodes(await save()).map(p=>p.children.map(n=>n.text)),[['替换全文']]);
  await press('Control+z');
  await settle();
  assert.deepEqual(await colors(),initialColors);
  console.log('通过正文与公式全选、局部改色、撤销、重开、矢量导出和颜色重置检查');

  // Inherited text is drawn with SVG text. Only a zero typed by the user should paint.
  await load({latex:'U_{\\textnormal{}}',bodyFont:'Arial',fontSize:20});
  const slot = math.locator('.math-placeholder');
  const digit = math.locator('[data-mml-node=msub] text:not(.math-placeholder *)');
  assert.ok(await slot.isVisible());
  assert.ok(await digit.isHidden());
  await slot.click();
  const emptySubscript = await save();
  const {vectorScene} = await page.evaluate(()=>window.vulgarEditor.exportVectorBlock());
  const drawing = vectorScene.items.find(item=>item.kind==='svg').svg;
  assert.doesNotMatch(drawing,/>0<\/text>|<use\b[^>]*data-c="30"|data-bgcolor|math-placeholder/);
  const html = await page.evaluate(async ()=>(await window.vulgarEditor.exportBlock()).html);
  assert.doesNotMatch(html,/math-placeholder|data-math-highlight|data-bgcolor/);
  await load(emptySubscript);
  await slot.click();
  await press('Control+a');
  assert.equal(await page.evaluate(()=>document.activeElement?.id),'mathInput');
  await page.keyboard.insertText('0');
  await settle();
  assert.equal(await slot.count(),0);
  assert.equal(await digit.textContent(),'0');
  assert.ok(await digit.isVisible());
  await press('Backspace');
  await settle();
  assert.ok(await slot.isVisible());
  assert.ok(await digit.isHidden());

  // At 50% the centre of a small exponent lies in the formula's edge
  // click zone. Typing must fill the exponent, not append a baseline 2.
  await load({latex:'x^{}',fontSize:10,mathFont:'mathjax-dinish'});
  const zoom = page.locator('#documentZoomDock select');
  await zoom.selectOption('50');
  await slot.click();
  await page.keyboard.insertText('2');
  await settle();
  assert.equal(await slot.count(),0);
  assert.equal(await math.locator('[data-mml-node=msup] use[data-c="32"]').count(),1);
  await zoom.selectOption('100');
}

async function main() {
  const server = await startDemoServer();
  let browser;
  const errors = [];
  try {
    browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL||undefined,headless:true});
    const page = await browser.newPage({viewport:{width:1280,height:880}});
    page.on('pageerror',error=>errors.push(error.message));
    page.setDefaultTimeout(15000);
    const response = await page.goto('http://127.0.0.1:'+server.address().port+'/assets/block.html?locale=zh-CN');
    assert.equal(response.status(),200,'Build the SDK before running this test.');
    await page.waitForFunction(()=>window.vulgarEditor?.version===1);
    await checkEditing(page);
    await page.evaluate(()=>window.vulgarEditor.dispose());
    assert.deepEqual(errors,[]);
  } catch (error) {
    if(errors.length)console.error(errors);
    throw error;
  } finally {
    try { await browser?.close(); } finally { server.close(); }
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
