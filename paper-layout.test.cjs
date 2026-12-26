// SPDX-License-Identifier: GPL-3.0-or-later
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const Module=require('node:module');
const {buildSync}=require('esbuild');
const mod=new Module(path.resolve('.paper-layout-test.cjs'),module);
mod.paths=module.paths;
mod._compile(buildSync({stdin:{contents:`export * from './src/layout/formulas';export {blockVectorScene} from './src/layout/capture';export * from './src/layout/pages';export * from './src/layout/paint';`,
  resolveDir:__dirname},bundle:true,format:'cjs',platform:'node',write:false}).outputFiles[0].text,mod.id);
const {paginate,paintPaper}=mod.exports;

const text=(t,top,x=1)=>({kind:'text',x,y:top+8,top,width:34.12345,height:10,text:t,direction:'ltr',
  fontSize:10,fontFamily:'"Times New Roman", SimSun',fontWeight:400,fontStyle:'normal',color:'#123456'});
const formula=(y,height,id=0)=>({kind:'svg',x:40,y,width:10,height,source:'\\frac{a}{b}',
  svg:`<svg viewBox="0 0 10 10"><defs><path id="vn-m${id}" d="M0 0H2V2Z"/></defs><use href="#vn-m${id}"/></svg>`});
const rect=(y,height)=>({kind:'rect',x:0,y,width:80,height,color:'#eeddcc'});
const sheet=(heightPt,items,extra={})=>({widthPt:80,heightPt,items,groups:[],keep:[],headers:[],anchors:[],
  title:'<mixed> "算式" & paragraph',lang:'zh-CN',...extra});

test('SVG paint references stay local across repeated headers',()=>{
  const ids=new Map([['old','vn-m0-mask']]);
  const {resolvePaint}=mod.exports;
  assert.equal(resolvePaint('clip-path:url( "#old" )',ids),'clip-path:url(#vn-m0-mask)');
  for(const ref of ['url(https://example.com/a)','url(#missing)','url(#old'])
    assert.throws(()=>resolvePaint(ref,ids),/reference/);
  const svg='<svg viewBox="0 0 10 10"><defs><clipPath id="vn-m0-mask"/></defs><g clip-path="url(#vn-m0-mask)"/></svg>';
  const layout=sheet(56,[{...formula(0,8),svg},text('A',12),text('B',36)],{headers:[{top:0,bottom:10,end:56}]});
  const result=paintPaper(layout,{heightPt:32});
  assert.match(result.pages[1].svg,/id="repeat2-vn-m0-mask".*url\(#repeat2-vn-m0-mask\)/);
});

test('recorded text runs and decorations survive in the exact SVG used for HTML and print',()=>{
  const layout=sheet(50,[
    rect(0,50),text(' A < B & 中文  1',2),{...rect(13,.6),role:'decoration'},formula(18,12),text('end',35)
  ]);
  const result=paintPaper(layout,{marginPt:4});
  assert.equal(result.pages.length,1);
  const {svg}=result.pages[0];
  assert.ok(result.html.includes('<section>'+svg+'</section>'));
  assert.match(svg,/viewBox="0 0 88 58"/);
  assert.match(svg,/textLength="34.12345"/);
  assert.match(svg,/ A &lt; B &amp; 中文  1/);
  assert.match(result.html,/&lt;mixed&gt; &quot;算式&quot; &amp; paragraph/);
  assert.doesNotMatch(result.html,/<script\b|<iframe\b|<mjx-container\b|<foreignObject\b|\bcontenteditable=|cdn\.jsdelivr/);
  assert.match(svg,/<rect x="0" y="13" width="80" height="0\.6"/);
  assert.equal((svg.match(/<text\b/g)||[]).length,2);
  assert.ok(svg.indexOf('中文')<svg.indexOf('<use ')&&svg.indexOf('<use ')<svg.indexOf('>end<'));
  assert.deepEqual(paintPaper(layout,{marginPt:4}),result,'serializing a page must not mutate the drawing');
});

test('Song typefaces use the same local regular face for synthetic bold on every page',()=>{
  for(const fontFamily of ['"Times New Roman", SimSun, serif','"宋体"','nsimsun','新宋体']){
    const run=top=>({...text('正文',top),fontWeight:700,fontFamily});
    const {pages,html}=paintPaper(sheet(60,[run(0),run(36)]),{heightPt:32});
    assert.equal(pages.length,2);
    for(const {svg} of pages){
      assert.ok(html.includes(svg));
      assert.match(svg,/@font-face\s*\{\s*font-family:\s*SimSun;/);
      assert.match(svg,/local\("NSimSun"\)/);
      assert.ok(!svg.includes('url('));
      assert.equal((svg.match(/正文/g)||[]).length,1);
      assert.match(svg,/font-weight="700"/);
    }
  }
  const {pages}=paintPaper(sheet(20,[{...text('size',1),fontFamily:'MySimSun, SimSun-ExtB, serif'}]));
  assert.doesNotMatch(pages[0].svg,/@font-face/);
  const label={...formula(0,10),svg:'<svg><text font-family="SimSun">中</text></svg>'};
  assert.match(paintPaper(sheet(20,[label])).pages[0].svg,/@font-face/);
});

test('SVG preserves native text decorations, Office retains its compatible rule geometry',()=>{
  const words={...text('gy 平',2),rules:['underline','line-through'].map(line=>({
    line,size:10,color:'#123456',thickness:.625,offset:2.5,
  }))};
  const layout=sheet(50,[words]);
  const {svg}=paintPaper(layout).pages[0];
  assert.match(svg,/text-decoration="underline line-through" style="text-decoration-thickness:0\.625px"/);
  assert.doesNotMatch(svg,/<rect/);
  const {items}=mod.exports.blockVectorScene(layout);
  assert.equal(items[0].text,words.text);
  assert.ok(!('rules' in items[0]));
  assert.deepEqual(items.slice(1),[12.5,7].map(y=>({
    kind:'rect',x:1,y,width:words.width,height:.625,color:words.color,
  })));
});

test('page breaks preserve entire line fragments and repeat only real table headers',()=>{
  const items=[rect(0,120),text('Header',1),formula(2,8)];
  const keep=[];
  for(let i=0;i<6;i++){
    const y=14+i*17;
    items.push(text('R'+i,y),text('C'+i,y+1,42));
    keep.push({top:y,bottom:y+16});
  }
  const layout=sheet(120,items,{keep,headers:[{top:0,bottom:12,end:116}],
    anchors:[{id:'start',x:0,y:2},{id:'third',x:0,y:48}]});
  const {pages,html}=paintPaper(layout,{heightPt:48});
  assert.equal(pages.length,3);
  for(const [i,page] of pages.entries()){
    assert.equal((page.svg.match(/>Header</g)||[]).length,1);
    for(const key of ['R','C']){
      assert.deepEqual(Array.from(page.svg.matchAll(new RegExp('>'+key+'(\\d+)<','g')),m=>+m[1]),[2*i,2*i+1]);
    }
    const id=/path id="([^"]+)"/.exec(page.svg)[1];
    assert.ok(page.svg.includes('href="#'+id+'"'));
    assert.ok(html.includes(page.svg));
  }
  const ids=Array.from(html.matchAll(/ id="([^"]+)"/g),m=>m[1]);
  assert.equal(ids.length,new Set(ids).size);
  assert.ok(pages[1].svg.includes('id="third"'));
});

test('a mathematical line and a heading stay together when the whole group fits',()=>{
  const layout=sheet(78,[text('first',0),text('heading',25),text('same baseline',43),formula(38,21),
    text('last',61)],{keep:[{top:24,bottom:59}]});
  const {pages}=paintPaper(layout,{heightPt:44});
  assert.equal(pages.length,3);
  assert.match(pages[0].svg,/>first</);
  assert.doesNotMatch(pages[0].svg,/heading|same baseline/);
  assert.match(pages[1].svg,/>heading<.*>same baseline<.*<use /);
  assert.match(pages[2].svg,/>last</);
});

test('tight leading, negative bearings and fractional page boundaries do not drop a run',()=>{
  const items=Array.from({length:175},(_,i)=>text('row'+i,i*9.25-0.25));
  const layout=sheet(1630,items);
  const pages=paintPaper(layout,{heightPt:86.5,marginPt:3.2}).pages;
  assert.deepEqual(pages.flatMap(page=>Array.from(page.svg.matchAll(/>row(\d+)</g),m=>+m[1])),items.map((_,i)=>i));
  assert.ok(pages.length<25);
});

test('invalid dimensions and indivisible objects are rejected before writing clipped pages',()=>{
  const layout=sheet(120,[text('a',0),formula(20,90)]);
  for(const height of [NaN,0,-1,Infinity])assert.throws(()=>paginate(layout,height),/positive/);
  for(const x of [-4,74]){
    const wide=sheet(40,[{...formula(6,10),x}]);
    assert.throws(()=>paintPaper(wide),/formula is wider/);
    assert.throws(()=>paintPaper(wide,{heightPt:25}),/formula is wider/);
  }
  assert.throws(()=>paintPaper(layout,{heightPt:89}),/formula is taller/);
  assert.throws(()=>paintPaper(layout,{heightPt:100,marginPt:10}),/formula is taller/);
  assert.throws(()=>paintPaper(layout,{marginPt:5,widthPt:8}),/sheet dimensions/);
  assert.throws(()=>paintPaper(sheet(20,[text('x',0,Infinity)])),/coordinate/);
});
