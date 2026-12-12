// SPDX-License-Identifier: GPL-3.0-or-later
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {chromium}=require('playwright');
const {createDemoServer}=require('./demo.cjs');

const leaf=()=>[{text:''}];
const library={id:'fixture-library',name:'Fixture library',source:'@book{paper, title={Notebook fixture}, author={Lee, Anne}, year={2025}}'};
const mermaid={drawingType:'Mermaid',drawingMode:'Both',code:'graph TD\n A[Start] --> B[End]'};
const scene={elements:[],state:{viewBackgroundColor:'#eeeedd'}};
const videoUrl='https://legacy-video.invalid/clip.mp4';
const youtubeUrl='https://www.youtube.com/watch?v=M7lc1UVf-VE';
const fixture=JSON.stringify({
  version:1,bibliographyMode:'full',bibliographyLibraries:[library],
  value:[
    {type:'p',id:'input',children:[{text:'Type here'}]},
    {type:'p',id:'citation-line',children:[{text:'Previously cited '},
      {type:'tex_reference',id:'citation',command:'cite',keys:['paper'],children:leaf()},{text:'.'}]},
    {type:'code_drawing',id:'diagram',data:mermaid,children:leaf()},
    {type:'excalidraw',id:'sketch',data:scene,children:leaf()},
    {type:'video',id:'clip',url:videoUrl,caption:[{text:'Test clip'}],children:leaf()},
    {type:'media_embed',id:'embed',url:youtubeUrl,children:leaf()},
    {type:'bibliography_entry',id:'manual',citeKey:'manual',children:[{text:'Manual bibliography fixture'}]},
  ],
});

function checkDistribution(){
  const fs=require('node:fs'),path=require('node:path');
  // This inventory is produced by esbuild from the SDK's actual bundle inputs.
  const notices=fs.readFileSync(path.join(__dirname,'../dist/assets/licenses/bundled-packages.txt'),'utf8');
  assert.doesNotMatch(notices,/^(?:@slate-yjs\/core|@platejs\/yjs|yjs|y-protocols|react-player|react-lite-youtube-embed)@\d/m);
}

async function checkFeatures(browser,origin,name,features){
  const page=await browser.newPage({viewport:{width:1440,height:960}});
  page.setDefaultTimeout(15000);
  const errors=[],mediaRequests=[],sockets=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('websocket',socket=>sockets.push(socket.url()));
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.hostname==='legacy-video.invalid'||/(^|\.)(youtube\.com|youtube-nocookie\.com|ytimg\.com)$/.test(url.hostname))mediaRequests.push(url.href);
    if(url.origin!==origin&&!['data:','blob:'].includes(url.protocol))return route.abort();
    if(url.pathname==='/feature-host')return route.fulfill({contentType:'text/html',body:'<!doctype html><main style="height:94vh"></main>'});
    return route.continue();
  });
  try{
    await page.goto(origin+'/feature-host');
    await page.evaluate(async({features,source})=>{
      const sdk=await import('/client/index.js');
      const options={baseUrl:'/assets/',locale:'en',features};
      window.editor=await sdk.mountDocumentEditor(document.querySelector('main'),options);
      window.editor.load(source);await window.editor.settle();
    },{features,source:fixture});
    const frame=page.frameLocator('main iframe');
    const enabled=key=>features?.[key]===true;
    const editor=frame.locator('#textFlow');
    for(const key of ['excalidraw','mermaid']){
      assert.equal(await editor.locator('[data-disabled-feature="'+key+'"]').count(),enabled(key)?0:1,name+' '+key);
    }
    if(enabled('excalidraw')){
      const moreTools=editor.locator('.excalidraw button[title="More tools"]');
      await moreTools.click();
      const nestedMermaid=editor.locator('[data-testid="toolbar-embeddable"]').filter({hasText:/Mermaid/i});
      assert.equal(await nestedMermaid.isVisible(),enabled('mermaid'),'Mermaid inside Excalidraw');
      await moreTools.click();
    }
    if(enabled('mermaid'))await editor.locator('img[alt="Code drawing"]').waitFor();
    assert.equal(await editor.locator('[data-disabled-feature="video"]').count(),2);
    assert.equal(await editor.locator('video,iframe,lite-youtube,.lty-playbtn').count(),0);
    assert.equal(await editor.locator('[data-bibliography-key="manual"]').count(),Number(enabled('citations')));

    const trigger=frame.getByRole('radio',{name:'Insert',exact:true}).first();
    await trigger.click();
    assert.equal(await frame.getByRole('menuitem',{name:'Excalidraw',exact:true}).count(),Number(enabled('excalidraw')));
    assert.equal(await frame.getByRole('menuitem',{name:/^video$/i}).count(),0);
    await page.keyboard.press('Escape');

    if(!features){
      const output=await page.evaluate(async source=>{
        const sdk=await import('/client/index.js');
        const renderer=await sdk.createPrintRenderer({baseUrl:'/assets/'});
        try{
          const html=await renderer.document(source,{widthPt:480});
          const doc=new DOMParser().parseFromString(html,'text/html');
          return {text:doc.body.textContent,players:doc.querySelectorAll('video,iframe,lite-youtube').length,
            bibliography:doc.querySelectorAll('[data-bibliography-key]').length,drawings:doc.querySelectorAll('.excalidraw, img[alt="Code drawing"]').length};
        }finally{renderer.dispose();}
      },fixture);
      assert.equal(output.players,0);
      assert.equal(output.drawings,0);
      assert.equal(output.bibliography,0);
      assert.ok(output.text.includes('Manual bibliography fixture'));
      assert.ok(output.text.includes('\\cite{paper}'));
    }

    const paragraph=editor.locator('[data-slate-string]').filter({hasText:'Type here'});
    await paragraph.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' \\cite{paper}');
    const snapshot=await page.evaluate(()=>JSON.parse(window.editor.save()));
    const byId=id=>snapshot.value.find(node=>node.id===id);
    assert.equal(byId('input').children.some(node=>node.command==='cite'),enabled('citations'));
    assert.deepEqual(byId('citation-line').children.find(node=>node.id==='citation').keys,['paper']);
    assert.equal(byId('clip').url,videoUrl);
    assert.equal(byId('embed').url,youtubeUrl);
    assert.deepEqual(byId('clip').caption,[{text:'Test clip'}]);
    assert.deepEqual(byId('diagram').data,mermaid);
    if(!enabled('excalidraw'))assert.deepEqual(byId('sketch').data,scene);
    assert.equal(byId('manual').citeKey,'manual');
    assert.deepEqual(snapshot.bibliographyLibraries,[library]);

    await page.evaluate(async()=>{window.editor.text('Convert this block');await window.editor.settle();});
    await editor.getByText('Convert this block',{exact:true}).click({button:'right'});
    const turnInto=frame.getByRole('menuitem',{name:'Turn into',exact:true});
    await turnInto.focus();
    await page.keyboard.press('ArrowRight');
    await frame.getByRole('menuitem',{name:'Code Drawing',exact:true}).press('Enter');
    const converted=await page.evaluate(()=>JSON.parse(window.editor.save()).value[0]);
    assert.equal(converted.type,'code_drawing');
    assert.equal(converted.data?.drawingType??'Mermaid',enabled('mermaid')?'Mermaid':'Graphviz');
    assert.deepEqual(mediaRequests,[],name+' fetched a removed video URL');
    assert.deepEqual(sockets,[],name+' opened a collaboration socket');
    assert.deepEqual(errors,[],name+' page errors');
    console.log('PASS optional features: '+name);
  }finally{await page.close();}
}

(async()=>{
  checkDistribution();
  const server=createDemoServer();let browser;
  try{
    await once(server.listen(0,'127.0.0.1'),'listening');
    const origin='http://127.0.0.1:'+server.address().port;
    browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||undefined,headless:true});
    const cases=[
      ['defaults',undefined],['Excalidraw only',{excalidraw:true}],
      ['Mermaid only',{mermaid:true}],['citations only',{citations:true}],
      ['all enabled',{excalidraw:true,mermaid:true,citations:true}],
    ];
    for(const [name,features] of cases)await checkFeatures(browser,origin,name,features);
  }finally{await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
