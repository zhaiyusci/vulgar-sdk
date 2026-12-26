// SPDX-License-Identifier: GPL-3.0-or-later
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const {startDemoServer}=require('./demo.cjs');

const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jFDUAAAAASUVORK5CYII=';
const leaf=()=>[{text:''}];
const paragraph=text=>({type:'p',children:[{text}]});
const reference=(command,key)=>({type:'tex_reference',id:'reference-'+key,command,keys:[key],children:leaf()});
const caption=text=>({type:'float_caption',children:[{text}]});
const removedOptions={excalidraw:true,mermaid:true,citations:true,videoPlayback:true,collaboration:true};
const oldEnvelope={
  bibliographyMode:'full',bibliographyStyle:'ieee',bibliographyCapturedLibraryIds:['fixture-library'],
  bibliographyLibraries:[{id:'fixture-library',name:'Fixture library',
    source:'% Keep comments and uncited records\n@book{paper, title={Notebook fixture}, author={Lee, Anne}, year={2025}}\n@misc{uncited,title={Uncited record}}\n'}],
};
const removedMenu=/^(AI chat|Excalidraw|Mermaid|Code Drawing|Citation|Bibliography|Video|Audio|File|Media embed|To-do list|Todo List|Callout|Columns|Toggle|Mention|Date|Add comment|Suggestion edits)$/i;
const legacyBlocks=[
  ...['Graphviz','Flowchart','PlantUml'].map(drawingType=>({type:'code_drawing',id:'diagram-'+drawingType,data:{drawingType,code:'A -> B'},children:leaf()})),
  {type:'audio',id:'audio',url:'https://legacy-media.invalid/archived.wav',children:leaf()},
  {type:'file',id:'file',name:'paper.pdf',url:'https://legacy-media.invalid/paper.pdf',children:leaf()},
  {type:'media_embed',id:'tweet',url:'https://twitter.com/fixture/status/1234567890123456789',children:leaf()},
  {type:'p',id:'todo',listStyleType:'todo',indent:1,checked:true,children:[{text:'Old checklist'}]},
  {type:'p',id:'discussion',children:[{text:'Archived comment',comment:true,comment_archived:true}]},
  {type:'p',id:'revision',children:[{text:'Archived wording',suggestion:true,suggestion_archived:{id:'archived',userId:'local',type:'insert',createdAt:1000}}]},
  {type:'p',id:'inline-metadata',children:[{text:'Earlier '},{type:'date',id:'date',date:'2024-01-02',children:leaf()},
    {text:' by '},{type:'mention',id:'mention',value:'Lee',children:leaf()},{text:'.'}]},
  {type:'toggle',id:'toggle',children:[{text:'Archived toggle'}]},
  {type:'callout',id:'callout',icon:'!',children:[{text:'Archived callout'}]},
  {type:'column_group',id:'columns',children:[{type:'column',id:'col-a',width:'50%',children:[{type:'p',id:'col-text',children:[{text:'Archived column'}]}]}]},
  {type:'code_drawing',id:'diagram',data:{drawingType:'Mermaid',drawingMode:'Both',code:'graph TD\n A[Start] --> B[End]'},children:leaf()},
  {type:'code_drawing',id:'implicit',data:{code:'graph LR; X-->Y'},children:leaf()},
  {type:'excalidraw',id:'sketch',data:{elements:[{id:'rect-a',type:'rectangle',width:30,height:10}],state:{viewBackgroundColor:'#eeeedd'}},children:leaf()},
  {type:'video',id:'clip',url:'https://legacy-video.invalid/clip.mp4',caption:[{text:'Test clip'}],children:leaf()},
  {type:'media_embed',id:'embed',url:'https://www.youtube.com/watch?v=M7lc1UVf-VE',children:leaf()},
  {type:'bibliography_entry',id:'manual',citeKey:'manual',children:[{text:'Manual bibliography fixture'}]},
];
const fixture={
  version:1,...oldEnvelope,value:[
    {type:'h1',id:'heading',texLabel:'sec:test',children:[{text:'Scope'}]},
    {...paragraph('Type here'),id:'input'},
    {type:'p',id:'citation-line',children:[{text:'Previously cited '},reference('cite','paper'),{text:'.'}]},
    {type:'p',id:'equation-line',children:[{text:''},{type:'inline_equation',id:'formula',display:true,numbered:true,texLabel:'eq:test',texExpression:'a=b',children:leaf()},{text:''}]},
    {type:'float',kind:'figure',id:'fig',numbered:true,texLabel:'fig:test',children:[
      {type:'img',url:'data:image/png;base64,'+png,children:leaf()},caption('Figure fixture')]},
    {type:'float',kind:'table',id:'tbl',numbered:true,texLabel:'tab:test',children:[
      caption('Table fixture'),{type:'table',children:[{type:'tr',children:[{type:'td',children:[paragraph('Test cell')]}]}]}]},
    {type:'p',id:'links',children:[
      {text:'Refs: H='},reference('ref','sec:test'),{text:'; E='},reference('eqref','eq:test'),{text:'; F='},
      reference('ref','fig:test'),{text:'; T='},reference('ref','tab:test'),{text:'; Note='},
      {type:'footnoteReference',identifier:'7',children:leaf()},{text:'.'}]},
    {type:'code_block',id:'code',lang:'text',children:[{type:'code_line',id:'source-line',children:[{text:'x := 42'}]}]},
    ...legacyBlocks,
    {type:'footnoteDefinition',id:'note',identifier:'7',children:[paragraph('Footnote fixture')]},
  ],
};

function checkDistribution(){
  const root=path.join(__dirname,'../dist/assets');
  for(const font of ['lete','noto']){
    const license=fs.readFileSync(path.join(__dirname,'../vendor',font,'PLAYWRITE-OFL.txt'),'utf8');
    assert.equal(fs.readFileSync(path.join(root,'vendor','mathjax-'+font,'PLAYWRITE-OFL.txt'),'utf8'),license);
  }
  // Build-generated inventory of packages that actually contributed to the published runtime.
  const notices=fs.readFileSync(path.join(root,'licenses/bundled-packages.txt'),'utf8');
  assert.doesNotMatch(notices,/^(?:@excalidraw\/[^@\s]+|@mermaid-js\/[^@\s]+|@platejs\/excalidraw|mermaid|citeproc|@retorquere\/bibtex-parser|@slate-yjs\/core|@platejs\/yjs|yjs|y-protocols|react-player|react-lite-youtube-embed)@\d/m);
  for(const file of ['excalidraw.css','licenses/citeproc','licenses/csl','licenses/bibtex-parser-MIT.txt']){
    assert.ok(!fs.existsSync(path.join(root,file)),'Obsolete SDK asset '+file);
  }
  // The retained Markdown serializer uses @platejs/date to normalize old text values.
  const removedPackages=notices.match(/^(?:@platejs\/(?:ai|callout|code-drawing|comment|layout|mention|suggestion|toggle)|react-day-picker|react-tweet|flowchart\.js|plantuml-encoder|viz\.js|@viz-js\/viz)@\d[^\r\n]*/gm);
  assert.deepEqual(removedPackages??[],[],'Removed runtime packages remain in the distribution');
  assert.ok(!fs.readdirSync(path.join(root,'chunks')).some(file=>/excalidraw|mermaid|citeproc|bibtex-parser|collaboration-session|react-player|react-lite-youtube/i.test(file)));
}

async function openEditor(page,mode){
  await page.goto('/feature-host');
  if(mode==='old iframe URL'){
    await page.evaluate(()=>localStorage.setItem('editor.proofreading',JSON.stringify({
      provider:'ai',enabled:true,endpoint:'https://legacy-ai.invalid/v1',apiKey:'fixture-only',model:'archived-test-model',
      languageToolEndpoint:'https://legacy-spell.invalid/v2',languageToolLanguage:'de-DE',
    })));
  }
  await page.evaluate(async({mode,flags})=>{
    const container=document.querySelector('main');
    if(mode==='old iframe URL'){
      // Existing native and web hosts may bypass the ESM client and remember a pre-removal URL.
      const frame=document.createElement('iframe');
      frame.style.cssText='width:100%;height:100%';
      const loaded=new Promise(resolve=>frame.addEventListener('load',resolve,{once:true}));
      frame.src='/assets/document.html?locale=en&excalidraw=1&mermaid=1&citations=1';
      container.append(frame);await loaded;
      window.editor=frame.contentWindow.vulgarEditor;
    }else{
      const sdk=await import('/client/index.js');
      const options={baseUrl:'/assets/',locale:'en'};
      if(mode==='old client options')options.features=flags;
      window.editor=await sdk.mountDocumentEditor(container,options);
    }
    await window.editor.settle();
  },{mode,flags:removedOptions});
}
const normalize=text=>text.replace(/[\ufeff\u200b]/g,'');
const refsText='Refs: H=1; E=(1); F=1; T=1; Note=[1].';

async function checkLegacy(page){
  await page.evaluate(async data=>{window.editor.load(JSON.stringify(data));await window.editor.settle();},fixture);
  const frame=page.frameLocator('main iframe'),body=frame.locator('#textFlow');
  assert.equal(await body.locator('[data-disabled-feature="mermaid"]').count(),2);
  assert.equal(await body.locator('[data-disabled-feature="excalidraw"]').count(),1);
  assert.equal(await body.locator('[data-disabled-feature="video"]').count(),1);
  for(const [kind,count] of [['drawing',3],['audio',1],['file',1],['embed',2]]){
    assert.equal(await body.locator('[data-disabled-feature="'+kind+'"]').count(),count,kind);
  }
  assert.equal(await body.locator('audio,object,[download],input[type="checkbox"],[role="checkbox"],.slate-suggestion,.slate-comment,[aria-haspopup="dialog"][data-date],.rdp-root').count(),0);
  assert.equal(await body.locator('figcaption').count(),2);
  assert.ok(await body.locator('img[src^="data:image/png"]').count()>0);
  assert.equal(await body.locator('.excalidraw,img[alt="Code drawing"],video,iframe,lite-youtube,.lty-playbtn,.bibtex-bibliography,[data-bibliography-key="manual"]').count(),0);
  const prose=normalize(await body.textContent());
  for(const expected of ['Previously cited \\cite{paper}.','Figure 1. Figure fixture','Table 1. Table fixture',refsText,'Manual bibliography fixture','x := 42','Old checklist','Archived comment','Archived wording','Archived callout','Archived column'])assert.ok(prose.includes(expected),expected);

  const latex=await page.evaluate(()=>window.editor.exportLatex());
  assert.ok(latex.includes('Manual bibliography fixture'));
  assert.doesNotMatch(latex,/\\cite\{|\\bibitem\{|\\begin\{thebibliography\}/);
  for(const key of ['sec:test','fig:test','tab:test'])assert.ok(latex.includes('\\ref{'+key+'}'));
  assert.ok(latex.includes('\\eqref{eq:test}'));

  await frame.getByRole('radio',{name:'Insert',exact:true}).first().click();
  assert.equal(await frame.getByRole('menuitem',{name:removedMenu}).count(),0);
  for(const name of ['Code','Equation','Numbered list','Endnote'])assert.equal(await frame.getByRole('menuitem',{name,exact:true}).count(),1);
  await page.keyboard.press('Escape');
  const text=body.locator('[data-slate-string]').filter({hasText:'Type here'});
  await text.click();await page.keyboard.press('End');await page.keyboard.type(' \\cite{paper}');
  const snapshot=await page.evaluate(()=>JSON.parse(window.editor.save()));
  const byId=id=>snapshot.value.find(node=>node.id===id);
  assert.equal(byId('input').children.map(node=>node.text).join(''),'Type here \\cite{paper}');
  assert.deepEqual(byId('citation-line').children.find(node=>node.command==='cite'),reference('cite','paper'));
  for(const old of legacyBlocks)assert.deepEqual(byId(old.id),old,old.id);
  for(const [key,value] of Object.entries(oldEnvelope))assert.deepEqual(snapshot[key],value,key);
  await page.evaluate(async source=>{window.editor.load(source);await window.editor.settle();},JSON.stringify(snapshot));
  const after=await page.evaluate(()=>JSON.parse(window.editor.save()));
  for(const [key,value] of Object.entries(oldEnvelope))assert.deepEqual(after[key],value,key);
}

async function checkPrint(page){
  const output=await page.evaluate(async({data,features})=>{
    const {createPrintRenderer}=await import('/client/index.js');
    const renderer=await createPrintRenderer({baseUrl:'/assets/',features,locale:'en'});
    try{
      const html=await renderer.document(JSON.stringify(data),{widthPt:480});
      const doc=new DOMParser().parseFromString(html,'text/html');
      const row=[...doc.querySelectorAll('.slate-p,p')].find(p=>p.textContent.startsWith('Refs:'));
      return {text:doc.body.textContent,row:row?.textContent,
        links:[...(row?.querySelectorAll('a')||[])].map(a=>({text:a.textContent,linked:!!doc.getElementById(a.getAttribute('href').slice(1))})),
        hasPlayerOrDiagram:!!doc.querySelector('video,audio,iframe,object,[download],lite-youtube,.excalidraw,img[alt="Code drawing"]'),
        hasBibliography:!!doc.querySelector('.bibtex-bibliography,[data-bibliography-key="manual"]'),
        math:!!doc.querySelector('svg.inline-formula [data-mml-node=math]')};
    }finally{renderer.dispose();}
  },{data:fixture,features:removedOptions});
  assert.ok(output.math);
  assert.equal(normalize(output.row??''),refsText);
  assert.deepEqual(output.links.map(link=>link.text),['1','(1)','1','1','[1]']);
  assert.ok(output.links.every(link=>link.linked),'Static reference has no destination');
  assert.ok(output.text.includes('Manual bibliography fixture')&&output.text.includes('\\cite{paper}'));
  assert.ok(!output.text.includes('Notebook fixture'),'Generated a bibliography from the old library');
  assert.ok(!output.hasPlayerOrDiagram&&!output.hasBibliography);
}

async function checkNewDocument(page){
  // Old compact files may carry just an explicit empty library list.
  const sparse=await page.evaluate(()=>{
    window.editor.load(JSON.stringify({version:1,bibliographyLibraries:[],value:[{type:'p',children:[{text:'Old compact document'}]}]}));
    return JSON.parse(window.editor.save());
  });
  assert.deepEqual(sparse.bibliographyLibraries,[]);
  assert.deepEqual(Object.keys(sparse).filter(key=>key.startsWith('bibliography')),['bibliographyLibraries']);
  await page.evaluate(async()=>{window.editor.text('Convert this block');await window.editor.settle();});
  const blank=await page.evaluate(()=>JSON.parse(window.editor.save()));
  assert.deepEqual(Object.keys(blank).filter(key=>key.startsWith('bibliography')),[]);
  const frame=page.frameLocator('main iframe'),body=frame.locator('#textFlow');
  await body.getByText('Convert this block',{exact:true}).click({button:'right'});
  const turnInto=frame.getByRole('menuitem',{name:'Turn into',exact:true});
  await turnInto.focus();await page.keyboard.press('ArrowRight');
  await frame.getByRole('menuitem',{name:'Heading 1',exact:true}).waitFor();
  assert.equal(await frame.getByRole('menuitem',{name:removedMenu}).count(),0);
  await frame.getByRole('menuitem',{name:'Heading 1',exact:true}).press('Enter');
  assert.equal(await page.evaluate(()=>JSON.parse(window.editor.save()).value[0].type),'h1');
  await body.getByText('Convert this block',{exact:true}).click();
  await page.keyboard.press('Home');await page.keyboard.press('Shift+End');await page.keyboard.press('Control+Shift+m');
  assert.equal(await frame.locator('[data-slate-editor]:visible').count(),1);
  const untouched=await page.evaluate(()=>JSON.parse(window.editor.save()).value[0].children);
  assert.ok(untouched.every(node=>!Object.keys(node).some(key=>key.startsWith('comment'))),'Comment shortcut left a draft');

  await page.evaluate(async()=>{window.editor.text('Insert a note');await window.editor.settle();});
  await body.getByText('Insert a note',{exact:true}).click();
  await frame.getByRole('button',{name:'Insert endnote',exact:true}).click();
  const note=await page.evaluate(()=>JSON.parse(window.editor.save()));
  const ref=note.value[0].children.find(child=>child.type==='footnoteReference');
  assert.ok(ref&&note.value.some(node=>node.type==='footnoteDefinition'&&node.identifier===ref.identifier));
  assert.equal(await body.locator('.endnote-reference .tex-reference-content').textContent(),'[1]');

  // Pasting a fragment from an old SDK should bring over readable prose, without attaching its library.
  await page.evaluate(async()=>{window.editor.text('Paste here');await window.editor.settle();});
  await body.getByText('Paste here',{exact:true}).click();
  await page.keyboard.press('End');
  const pasted=await body.evaluate((element,fragment)=>{
    const win=element.ownerDocument.defaultView,clipboardData=new win.DataTransfer();
    clipboardData.setData('application/x-vulgar-notes-fragment+json',JSON.stringify(fragment));
    clipboardData.setData('text/plain','Plain-text fallback');
    // Chromium delivers a rich paste to Slate through beforeinput.
    element.dispatchEvent(new win.InputEvent('beforeinput',{inputType:'insertFromPaste',dataTransfer:clipboardData,bubbles:true,cancelable:true}));
    return JSON.parse(win.vulgarEditor.save());
  },{version:1,kind:'document',bibliographyLibraries:oldEnvelope.bibliographyLibraries,
    value:[{type:'p',children:[{text:' Copied '},reference('cite','paper'),{text:'.'}]},legacyBlocks.at(-1)]});
  const pastedText=pasted.value.flatMap(block=>block.children).map(node=>node.text).join('');
  assert.ok(pastedText.includes('Copied \\cite{paper}.')&&pastedText.includes('Manual bibliography fixture'));
  assert.ok(!pasted.value.some(block=>block.type==='bibliography_entry'||block.children.some(node=>node.command==='cite')));
  assert.ok(!Object.hasOwn(pasted,'bibliographyLibraries'));
}

async function checkReferenceEdits(page){
  const frame=page.frameLocator('main iframe'),body=frame.locator('#textFlow');
  const note=(text,identifier)=>({type:'p',children:[
    {text},{type:'footnoteReference',identifier,children:leaf()},{text:'.'},
  ]});
  const definition=identifier=>({type:'footnoteDefinition',identifier,children:[paragraph('Definition '+identifier)]});
  const value=[paragraph('Introduction'),
    {type:'h1',texLabel:'sec:test',children:[{text:'Heading'}]},
    {type:'p',children:[{text:'See '},reference('ref','sec:test'),{text:'.'}]},
    note('First mention','A'),note('Other note','B'),note('Final mention','A'),
    definition('B'),definition('A')];
  await page.evaluate(async value=>{
    window.editor.load(JSON.stringify({version:1,value}));
    await window.editor.settle();
  },value);
  const numbers=async()=>{
    await page.evaluate(()=>window.editor.settle());
    return body.locator('.tex-reference-content').allTextContents();
  };
  const keys=()=>body.locator('[data-endnote-key]').evaluateAll(nodes=>nodes.map(e=>e.dataset.endnoteKey));
  const original=['1','[1]','[2]','[1]'];
  // A label sits above a zero-width anchor and must remain reachable
  // with both pointer and keyboard, even when isolated for layout.
  const marker=body.locator('h1 button.tex-label-marker');
  assert.ok(await marker.evaluate(el=>
    el.getBoundingClientRect().bottom<=el.closest('h1').getBoundingClientRect().top+0.5
  ),'The label covers the heading number');
  const labelInput=frame.getByRole('dialog').locator('input');
  for(const action of ['click','Enter']){
    if(action==='click')await marker.click();
    else await marker.press(action);
    await labelInput.waitFor({state:'visible'});
    assert.equal(await labelInput.inputValue(),'sec:test');
    await page.keyboard.press('Escape');
    await labelInput.waitFor({state:'hidden'});
  }
  assert.deepEqual(await numbers(),original);
  assert.deepEqual(await keys(),['endnote:A','endnote:B']);
  await body.getByText('Introduction',{exact:true}).click();
  await page.keyboard.press('Control+Alt+1');
  assert.deepEqual(await numbers(),['2',...original.slice(1)]);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await numbers(),original);

  const first=body.locator('.endnote-reference button').first();
  await first.click();
  assert.equal(await first.evaluate(e=>getComputedStyle(e).outlineStyle),'solid');
  await page.keyboard.press('Delete');
  assert.deepEqual(await numbers(),['1','[1]','[2]']);
  assert.deepEqual(await keys(),['endnote:B','endnote:A']);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await numbers(),original);
  assert.deepEqual(await keys(),['endnote:A','endnote:B']);
  await body.locator('[data-endnote-key="endnote:A"] button').first().click();
  const options=frame.getByRole('option',{name:/First mention|Final mention/});
  await options.first().waitFor();
  assert.equal(await options.count(),2);
  assert.match(await options.first().textContent(),/First mention/);
  assert.match(await options.last().textContent(),/Final mention/);
  await page.keyboard.press('Escape');
}

async function checkImagePaste(page){
  const body=page.frameLocator('main iframe').locator('#textFlow');
  await page.evaluate(async()=>{window.editor.text('Images here');await window.editor.settle();});
  await body.getByText('Images here',{exact:true}).click();
  await page.keyboard.press('End');
  const existing=await page.evaluate(()=>JSON.parse(window.editor.save()).value);
  async function pasteFiles(withPicture){
    await body.evaluate((element,{picture,bytes})=>{
      const win=element.ownerDocument.defaultView,data=new win.DataTransfer();
      for(const [name,type] of [['clip.wav','audio/wav'],['clip.mp4','video/mp4'],['attachment.pdf','application/pdf']]){
        data.items.add(new win.File(['fixture'],name,{type}));
      }
      if(picture){
        const decoded=win.Uint8Array.from(win.atob(bytes),c=>c.charCodeAt(0));
        data.items.add(new win.File([decoded],'figure.png',{type:'image/png'}));
      }
      const unhandled=element.dispatchEvent(new win.ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
      if(unhandled)element.dispatchEvent(new win.InputEvent('beforeinput',{inputType:'insertFromPaste',dataTransfer:data,bubbles:true,cancelable:true}));
    },{picture:withPicture,bytes:png});
  }
  await pasteFiles(false);
  await page.evaluate(()=>window.editor.settle());
  assert.deepEqual(await page.evaluate(()=>JSON.parse(window.editor.save()).value),existing);
  await pasteFiles(true);
  await body.locator('img[src^="data:image/png"]').waitFor();
  const nodes=await page.evaluate(()=>{
    const output=[];
    function walk(nodes){for(const node of nodes){if(node.type)output.push(node);if(node.children)walk(node.children);}}
    walk(JSON.parse(window.editor.save()).value);return output;
  });
  assert.deepEqual(nodes.filter(n=>n.type==='img').map(n=>n.url),['data:image/png;base64,'+png]);
  assert.ok(!nodes.some(n=>['audio','video','file','media_embed','placeholder'].includes(n.type)));
}

async function checkWebFigure(page,origin){
  const url=origin+'/paper-figure.png';
  await page.route(url,route=>route.fulfill({contentType:'image/png',body:Buffer.from(png,'base64')}));
  await page.evaluate(async source=>{
    const value=[{type:'float',id:'web-figure',kind:'figure',numbered:true,children:[
      {type:'img',id:'web-img',url:source,children:[{text:''}]},
      {type:'float_caption',id:'web-caption',children:[{text:'Published figure'}]},
    ]}];
    window.editor.load(JSON.stringify({version:1,value}));await window.editor.settle();
  },url);
  const body=page.frameLocator('main iframe').locator('#textFlow');
  const image=body.locator('img').filter({visible:true}).first();
  await image.evaluate(img=>img.decode());
  assert.equal(await image.getAttribute('src'),url);
  assert.match(await body.locator('figcaption').textContent(),/Figure 1\. Published figure/);
  assert.equal(await page.evaluate(()=>JSON.parse(window.editor.save()).value[0].children[0].url),url);
}

async function checkSpelling(page,origin){
  const frame=page.frameLocator('main iframe');
  const source='The papre is ready.';
  const requests=[];
  await page.route(origin+'/test-languagetool/v2/check',async route=>{
    const request=route.request(),form=new URLSearchParams(request.postData());
    requests.push({method:request.method(),text:form.get('text'),language:form.get('language')});
    const matches=form.get('text')===source?[{offset:4,length:5,message:'Possible spelling mistake',
      replacements:[{value:'paper'}],rule:{id:'TEST_SPELLING',issueType:'misspelling'}}]:[];
    await route.fulfill({contentType:'application/json',body:JSON.stringify({matches})});
  });
  await page.evaluate(async text=>{window.editor.text(text);await window.editor.settle();},source);
  await frame.locator('#openPreferences').click();
  assert.equal(await frame.locator('#proofreadingEnabled').isChecked(),false);
  assert.equal(await frame.locator('#proofreadingProvider,#proofreadingAI,#proofreadingEndpoint,#proofreadingApiKey,#proofreadingModel').count(),0);
  assert.equal(await frame.locator('#languageToolEndpoint').inputValue(),'http://127.0.0.1:8081/v2');
  assert.equal(await frame.locator('#languageToolLanguage').inputValue(),'en-US');
  await frame.locator('#proofreadingEnabled').check();
  await frame.locator('#languageToolEndpoint').fill(origin+'/test-languagetool/v2');
  await frame.locator('#languageToolLanguage').selectOption('en-US');
  await frame.locator('#preferencesForm .preference-save').click();
  const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('editor.proofreading')));
  assert.deepEqual(stored,{provider:'languagetool',enabled:true,languageToolEndpoint:origin+'/test-languagetool/v2',languageToolLanguage:'en-US'});
  const button=frame.locator('.proofreading-trigger');
  await button.click();
  assert.deepEqual(requests,[],'Opening spelling controls unexpectedly submitted text');
  await frame.getByRole('button',{name:'Check document',exact:true}).click();
  await frame.getByRole('button',{name:'Replace with paper',exact:true}).click();
  const content=await page.evaluate(()=>JSON.parse(window.editor.save()).value[0].children.map(node=>node.text).join(''));
  assert.equal(content,'The paper is ready.');
  assert.deepEqual(requests,[{method:'POST',text:source,language:'en-US'}]);
}

(async()=>{
  const server=await startDemoServer();let browser;
  try{
    const origin='http://127.0.0.1:'+server.address().port;
    browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||undefined,headless:true});
    for(const mode of ['default host','old client options','old iframe URL']){
      const page=await browser.newPage({baseURL:origin,viewport:{width:1440,height:960}});
      const errors=[],external=[],sockets=[];
      page.setDefaultTimeout(15000);
      page.on('pageerror',error=>errors.push(error.message));page.on('websocket',socket=>sockets.push(socket.url()));
      await page.route('**/*',route=>{
        const url=new URL(route.request().url());
        if(url.origin!==origin&&!['data:','blob:'].includes(url.protocol)){external.push(url.href);return route.abort();}
        if(url.pathname==='/feature-host')return route.fulfill({contentType:'text/html',body:'<!doctype html><main style="height:94vh"></main>'});
        return route.continue();
      });
      try{
        await openEditor(page,mode);
        await checkLegacy(page);
        if(mode==='old client options')await checkPrint(page);
        await checkNewDocument(page);
        if(mode==='default host'){
          await checkReferenceEdits(page);
          await checkImagePaste(page);
          await checkWebFigure(page,origin);
        }
        if(mode!=='old client options')await checkSpelling(page,origin);
        assert.deepEqual(external,[]);assert.deepEqual(sockets,[]);assert.deepEqual(errors,[]);
        console.log('PASS removed features and document references: '+mode);
      }finally{await page.close();}
    }
    checkDistribution();
  }finally{await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
