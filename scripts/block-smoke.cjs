// SPDX-License-Identifier: GPL-3.0-or-later
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {startDemoServer} = require('./demo.cjs');

async function check() {
  const {mountBlockEditor,createBlockRenderer}=await import('/client/index.js');
  const options={baseUrl:'/assets/',locale:'en'};
  const mount=document.createElement('main');
  mount.style.height='800px';document.body.append(mount);
  const editor=await mountBlockEditor(mount,options);
  const renderer=await createBlockRenderer(options);
  const assert=(condition,message)=>{if(!condition)throw Error(message);};
  const close=(a,b)=>Math.abs(a-b)<0.25;
  function measure(doc){
    const sheet=doc.querySelector('#preview')||doc.querySelector('svg[data-vn-page]');
    const box=sheet.getBoundingClientRect();
    const rect=element=>{
      if(element.hasAttribute('data-vn-box')||element.matches('svg.inline-formula')){
        const matrix=element.parentElement.getScreenCTM();
        const [x,y,w,h]=element.matches('svg.inline-formula')
          ?['x','y','width','height'].map(attr=>+element.getAttribute(attr))
          :element.dataset.vnBox.split(' ').map(Number);
        return [matrix.e-box.left+x*matrix.a,matrix.f-box.top+y*matrix.d,w*matrix.a,h*matrix.d];
      }
      const r=element.getBoundingClientRect();
      return [r.left-box.left,r.top-box.top,r.width,r.height];
    };
    const blocks=[...doc.querySelectorAll('#plateMount .slate-p,#plateMount mjx-container > svg,#plateMount svg.inline-formula')];
    return {width:box.width,height:box.height,blocks:blocks.map(rect),main:rect(doc.querySelector('#plateMount'))};
  }
  const sample={
    document:JSON.stringify({version:1,value:[
      {type:'p',children:[{text:'Some mixed text ',bold:true},{type:'inline_equation',id:'inline',texExpression:'x_g',children:[{text:''}]},
        {text:' wraps around the first formula. More words make the paragraph span several lines when the block is narrowed.'}]},
      {type:'equation',id:'rows',texExpression:'\\begin{align}a&=b+c\\\\d&=e+f\\end{align}',children:[{text:''}]},
      {type:'p',children:[{text:'Last line.'}]},
    ]}),
    layoutWidthPt:440,paddingPt:16,fontSize:15,mathFontSize:20,
    bodyFont:'Arial, sans-serif',lineSpacing:1.3,color:'#185352',fillColor:'#f8fafb',
    borderWidthPt:2,borderColor:'#8e969e',
  };
  function checkHeight(result){
    assert(result.contentHeightPt>0&&result.heightPt===result.contentHeightPt+2*result.paddingPt,
      'Block height must include the full content and both padding edges.');
  }
  function checkStyle(data){
    assert(!('frameHeightPt' in data)&&!('verticalAlign' in data),'Legacy frame settings survived migration.');
  }
  function compareLayout(before,after){
    assert(close(before.width,after.width)&&close(before.height,after.height),'Frame dimensions changed.');
    assert(after.blocks.length===before.blocks.length&&before.blocks.length>=4,'Missing text or math.');
    for(let i=0;i<before.blocks.length;i++){
      assert(before.blocks[i].every((v,j)=>Math.abs(v-after.blocks[i][j])<1.1),
        'Block '+i+' shifted from '+before.blocks[i]+' to '+after.blocks[i]);
    }
  }
  async function checkPreview(result,live){
    checkHeight(result);
    assert(close(live.width,result.widthPt*4/3)&&close(live.height,result.heightPt*4/3),'Live size differs from export.');
    const preview=document.createElement('iframe');
    preview.style.cssText='width:800px;height:800px;border:0';
    try{
      const loaded=new Promise(resolve=>preview.onload=resolve);
      preview.srcdoc=result.html;document.body.append(preview);await loaded;
      const doc=preview.contentDocument;
      await doc.fonts.ready;
      const meta=doc.querySelector('meta[name="vn-page-height-pt"]');
      assert(Number(meta?.content)===result.heightPt,'Preview height metadata is stale.');
      assert(doc.querySelectorAll('#plateMount svg.inline-formula [data-mml-node=math]').length===2,'Preview lost a formula.');
      assert(doc.querySelectorAll('#plateMount :is([data-mml-node=mtr],[data-mml-node=mlabeledtr])').length>=2,'Multiline formula lost rows.');
      compareLayout(live,measure(doc));
    }finally{preview.remove();}
  }
  try{
    // Earlier files can request any outer height. The current layout always fits its content.
    editor.loadBlock({...sample,frameHeightPt:48,verticalAlign:'bottom'});
    await editor.settle();
    const doc=editor.frame.contentDocument;
    checkStyle(editor.getStyle());
    checkStyle(editor.saveBlock());
    assert(!editor.isDirty(),'Initial content dirty');
    editor.setEquationNumberOffset(8);
    await editor.settle();
    assert(!editor.isDirty(),'External numbering changed the dirty flag');
    const before=measure(doc);
    assert(close(before.width,sample.layoutWidthPt*4/3),'Incorrect block width');
    assert(close(before.main[0],sample.paddingPt*4/3)&&close(before.main[1],sample.paddingPt*4/3),'Incorrect padding');
    const saved=editor.save();
    checkStyle(JSON.parse(saved));
    const original=await editor.exportBlock();
    await checkPreview(original,before);
    const fixedHeight=original.heightPt-12;
    for(const [verticalAlign,offset] of [['top',0],['middle',-6],['bottom',-12]]){
      editor.setPreviewFrame({heightPt:fixedHeight,verticalAlign});
      const clipped=measure(doc);
      assert(close(clipped.height,fixedHeight*4/3),'Incorrect fixed preview height.');
      assert(close(clipped.main[1],(sample.paddingPt+offset)*4/3),'Incorrect '+verticalAlign+' alignment.');
      const clip=doc.querySelector('#blockPreviewClip');
      assert(doc.defaultView.getComputedStyle(clip).overflow==='clip'&&
        close(clip.getBoundingClientRect().height,(fixedHeight-2*sample.paddingPt)*4/3),'Preview did not crop inside the padding.');
    }
    assert(!editor.isDirty()&&editor.save()===saved,'Preview frame changed the saved block.');
    const croppedPreview=await editor.exportVectorBlock();
    assert(croppedPreview.heightPt===original.heightPt&&croppedPreview.contentHeightPt===original.contentHeightPt,
      'Preview frame altered the natural vector export.');
    let invalidFrame=false;
    try{editor.setPreviewFrame({heightPt:0});}catch{invalidFrame=true;}
    assert(invalidFrame&&close(measure(doc).height,fixedHeight*4/3),'Invalid height altered the preview.');
    editor.setPreviewFrame(null);
    compareLayout(before,measure(doc));
    editor.setStyle({fontSize:24});
    await editor.settle();
    const enlarged=await editor.exportBlock();
    checkHeight(enlarged);
    assert(enlarged.heightPt>original.heightPt&&measure(doc).height>before.height,'Increasing body size did not grow the block.');
    assert(editor.isDirty(),'Font size edit not tracked');
    editor.markSaved(saved);
    assert(editor.isDirty(),'Acknowledging an older save discarded later changes');
    editor.load(saved);
    await editor.settle();
    const after=editor.saveBlock();
    checkStyle(after);
    assert(after.layoutWidthPt===sample.layoutWidthPt&&after.fontSize===sample.fontSize&&
      after.mathFontSize===sample.mathFontSize&&after.equationNumberOffset===8,'Snapshot lost block settings');
    compareLayout(before,measure(doc));
    assert(!editor.isDirty(),'Reopened content dirty');
    let rejected=false;
    try{editor.setStyle({paddingPt:sample.layoutWidthPt/2});}catch{rejected=true;}
    assert(rejected&&editor.getStyle().paddingPt===sample.paddingPt,'Invalid padding accepted');
    const [printed,narrow,wide]=await Promise.all([renderer.render(after),
      renderer.render({...after,layoutWidthPt:190}),
      renderer.render({...after,layoutWidthPt:620})]);
    for(const result of [printed,narrow,wide])checkHeight(result);
    assert(narrow.heightPt>printed.heightPt&&printed.heightPt>wide.heightPt,'Offscreen renderer did not reflow.');
    assert(printed.equationNumberCount===2,'Unexpected number of automatic multiline tags.');
    await checkPreview(printed,before);
    editor.setWidth(narrow.widthPt);
    await editor.settle();
    const smaller=measure(doc);
    assert(smaller.height>before.height,'Narrowing the editor did not increase its height.');
    await checkPreview(narrow,smaller);
    editor.setWidth(wide.widthPt);
    await editor.settle();
    const larger=measure(doc);
    assert(larger.height<before.height,'Widening the editor did not reduce its height.');
    await checkPreview(wide,larger);
    let stale=false;
    try{await editor.captureLayout(()=>editor.setStyle({lineSpacing:1.6}));}catch{stale=true;}
    assert(stale,'Stale capture succeeded');
  }finally{renderer.dispose();editor.dispose();mount.remove();}
}
async function main(){
  const server=await startDemoServer();
  let browser;
  try{
    const origin='http://127.0.0.1:'+server.address().port;
    browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||undefined,headless:true});
    const page=await browser.newPage({viewport:{width:1440,height:940}});
    page.setDefaultTimeout(25000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>{
      const url=route.request().url();
      if(url===origin+'/check')return route.fulfill({contentType:'text/html',body:'<!doctype html><body>'});
      if(url.startsWith(origin+'/')||/^(data|blob):/.test(url))return route.continue();
      errors.push('External request: '+url);return route.abort();
    });
    await page.goto(origin+'/check');
    await page.evaluate(check);
    assert.equal(await page.locator('iframe').count(),0);
    await page.goto(origin+'/');
    await page.locator('#status[data-ready]').waitFor();
    assert.equal(await page.locator('#edit,#render').count(),0,'The demo still exposes mode switches.');
    const editor=page.frameLocator('#editor iframe');
    const readSize=()=>editor.locator('#preview').evaluate(async sheet=>{
      const api=sheet.ownerDocument.defaultView.vulgarEditor;
      await api.settle();
      const {width,height}=sheet.getBoundingClientRect();
      return {width,height,layoutWidthPt:api.getStyle().layoutWidthPt};
    });
    async function drag(dx,dy){
      const handle=editor.locator('#blockResize');
      await handle.scrollIntoViewIfNeeded();
      const box=await handle.boundingBox(),viewport=await editor.locator('.document-editor-frame').boundingBox();
      const x=box.x+box.width/2;
      const y=(Math.max(box.y,viewport.y)+Math.min(box.y+box.height,viewport.y+viewport.height))/2;
      await page.mouse.move(x,y);await page.mouse.down();
      try{await page.mouse.move(x+dx,y+dy,{steps:5});}finally{await page.mouse.up();}
    }
    const initial=await readSize();
    await drag(0,58);
    assert.deepEqual(await readSize(),initial,'Vertical dragging changed the block dimensions.');
    await drag(-122,32);
    const resized=await readSize();
    const width=await editor.locator('#blockWidth').inputValue();
    assert.equal(Number(width),resized.layoutWidthPt);
    assert.ok(resized.width<initial.width&&resized.layoutWidthPt<initial.layoutWidthPt);
    const dock=editor.locator('.document-editor-frame > #documentZoomDock');
    const zoom=dock.locator('select');
    const dimensions=dock.locator('#blockDimensions');
    assert.ok((await dimensions.innerText()).includes(width+' × '+Math.round(resized.height*0.75)+' pt'),
      'Dock dimensions do not reflect the resized block.');
    await zoom.selectOption('200');
    // Use a short viewport to force real scrolling even on machines with compact fonts.
    await page.setViewportSize({width:1200,height:640});
    const result=await dock.evaluate(async footer=>{
      const frame=footer.parentElement,doc=footer.ownerDocument;
      const sheet=doc.getElementById('preview');
      const controls=footer.querySelector('.document-zoom-controls');
      const size=footer.querySelector('#blockDimensions');
      const sidebar=doc.getElementById('editorSidebar');
      await doc.defaultView.vulgarEditor.settle();
      const bounds=element=>{
        const {left,top,right,bottom}=element.getBoundingClientRect();
        return {left,top,right,bottom};
      };
      const position=()=>[bounds(footer),bounds(size),bounds(controls)];
      const before=position(),paper=bounds(sheet),canvas=bounds(frame),side=bounds(sidebar);
      let scroll=sheet.parentElement;
      while(scroll&&scroll!==frame){
        const style=doc.defaultView.getComputedStyle(scroll);
        if(/^(auto|scroll)$/.test(style.overflowY)&&scroll.scrollHeight>scroll.clientHeight+1)break;
        scroll=scroll.parentElement;
      }
      if(!scroll||scroll===frame)throw Error('Expected a scrollable canvas above the zoom dock.');
      scroll.scrollTop=scroll.scrollTop>0?0:scroll.scrollHeight;
      await new Promise(resolve=>requestAnimationFrame(resolve));
      const after=position(),moved=Math.abs(bounds(sheet).top-paper.top);
      scroll.scrollTop=0;
      return {lastRow:frame.lastElementChild===footer,before,after,canvas,side,moved};
    });
    const [bar,size,tools]=result.before;
    assert.ok(result.lastRow&&Math.abs(bar.bottom-result.canvas.bottom)<2,'Zoom dock is not on the last canvas row.');
    assert.ok(Math.abs(bar.right-result.side.left)<2&&Math.abs(tools.right-result.side.left)<28,
      'Zoom controls must sit next to the sidebar.');
    assert.ok(size.left>(result.canvas.left+result.canvas.right)/2&&size.right<=tools.left+1&&
      size.top<tools.bottom&&size.bottom>tools.top,'Dimensions and zoom must share the lower right corner.');
    assert.ok(result.moved>1,'The document did not scroll.');
    assert.deepEqual(result.after,result.before,'Scrolling the document moved the dimensions or zoom controls.');
    await zoom.selectOption('100');
    await page.setViewportSize({width:1440,height:940});
    // Exercise the fallback available to browsers without the File System Access API.
    await page.evaluate(()=>Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true}));
    const pending=page.waitForEvent('download');
    await page.locator('#save').click();
    const file=await pending;
    assert.equal(file.suggestedFilename(),'content.vblock');
    const saved=JSON.parse(require('node:fs').readFileSync(await file.path(),'utf8'));
    assert.equal(saved.layoutWidthPt,Number(width));
    assert.ok(!('frameHeightPt' in saved)&&!('verticalAlign' in saved));
    page.on('dialog',dialog=>dialog.accept());
    await page.locator('#sample').selectOption('blank');
    await page.locator('#save:enabled').waitFor();
    await page.locator('#file').setInputFiles(await file.path());
    await page.locator('#save:enabled').waitFor();
    assert.equal(await editor.locator('#blockWidth').inputValue(),width);
    assert.deepEqual(await readSize(),resized,'Reopening the snapshot changed the fitted size.');
    assert.deepEqual(errors,[]);
    console.log('Passed automatic height, reflow, snapshot, independent rendering, width-only resize and zoom dock checks.');
  }finally{await browser?.close();server.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
