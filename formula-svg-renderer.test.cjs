const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const test=require('node:test');
const Module=require('node:module');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {transformSync}=require('esbuild');

const compiled=new Module(path.join(__dirname,'formula-svg-renderer.test.cjs'),module);
const source=readFileSync(path.join(__dirname,'src/formula-svg-renderer.ts'),'utf8');
compiled._compile(transformSync(source,{loader:'ts',format:'cjs'}).code,compiled.id);
const {createFormulaSvgRenderer}=compiled.exports;

test('a MathJax SVG keeps the entire inline formula and scales its baseline in points',async t=>{
  const {Window}=await import('happy-dom');
  const window=new Window();
  t.after(()=>window.happyDOM.abort());
  const packageUrl=folder=>pathToFileURL(path.join(__dirname,'node_modules',folder)).href;
  const mathjax=await require('mathjax').init({
    loader:{paths:{mathjax:packageUrl('mathjax'),fonts:packageUrl('@mathjax')},load:['input/tex','output/svg']},
    startup:{typeset:false,output:'svg'},
    svg:{fontCache:'none'},
    output:{linebreaks:{inline:false}},
    tex:{packages:{'[-]':['noundefined']}},
  });
  const calls=[];
  const render=createFormulaSvgRenderer({
    runtime:{
      startup:mathjax.startup,
      texReset:()=>mathjax.texReset(),
      async tex2svgPromise(latex,options){
        calls.push(options);
        const output=await mathjax.tex2svgPromise(latex,options);
        const markup=mathjax.startup.adaptor.outerHTML(output);
        return new window.DOMParser().parseFromString(markup,'text/html').body.firstElementChild;
      },
    },
    serializeSvg:svg=>new window.XMLSerializer().serializeToString(svg),
  });
  const request={latex:'x_g=1+2',fontSizePt:12,color:'#2359bf'};
  const [small,large]=await Promise.all([render(request),render({...request,fontSizePt:24})]);
  assert.deepEqual(calls,[{display:false,em:16,ex:8},{display:false,em:32,ex:16}]);
  assert.ok(small.depthPt>0 && small.depthPt<small.heightPt);
  assert.equal(large.widthPt,2*small.widthPt);
  assert.equal(large.heightPt,2*small.heightPt);
  assert.equal(large.depthPt,2*small.depthPt);
  const svg=new window.DOMParser().parseFromString(small.svg,'image/svg+xml').documentElement;
  assert.equal(svg.namespaceURI,'http://www.w3.org/2000/svg');
  assert.equal(svg.getAttribute('width'),small.widthPt+'pt');
  assert.equal(svg.getAttribute('height'),small.heightPt+'pt');
  assert.equal(svg.getAttribute('color'),'#2359bf');
  assert.equal(svg.querySelectorAll('[data-c="3D"]').length,1);
  assert.equal(svg.querySelectorAll('[data-c="32"]').length,1);
  assert.doesNotMatch(small.svg,/vertical-align/);
  const outlined=await render({...request,outlineOnly:true});
  assert.equal(outlined.widthPt,small.widthPt);
  assert.match(outlined.svg,/fill="#2359bf"/);
  await assert.rejects(render({...request,latex:String.raw`\frac{x}`}),/Missing argument/);
  assert.equal((await render(request)).svg,small.svg);

  const parse=({svg})=>new window.DOMParser().parseFromString(svg,'image/svg+xml').documentElement;
  const array=String.raw`\begin{array}{|c|c|}\hline x&y\\\hline z&w\\\hline\end{array}`;
  for(const outlineOnly of [true,false]){
    const grid=parse(await render({...request,latex:array,outlineOnly}));
    const rules=grid.querySelectorAll('line[data-line],rect[data-frame]');
    assert.equal(rules.length,3);
    for(const rule of rules){
      assert.equal(rule.getAttribute('fill'),'none');
      assert.ok(Number(rule.getAttribute('stroke-width'))>0);
    }
  }
  const tagged={...request,display:true,latex:String.raw`x+1\tag{42}`};
  const normal=await render(tagged),big=await render({...tagged,fontSizePt:24,outlineOnly:true});
  assert.equal(big.widthPt,2*normal.widthPt);
  assert.equal(big.heightPt,2*normal.heightPt);
  assert.equal(big.depthPt,2*normal.depthPt);
  for(const result of [normal,big]){
    const root=parse(result);
    const box=root.getAttribute('viewBox').split(' ').map(Number);
    assert.ok(root.querySelector('svg[data-table] [data-c="31"]'));
    assert.ok(root.querySelector('svg[data-labels] [data-c="34"]'));
    for(const part of root.querySelectorAll('svg[data-table],svg[data-labels]')){
      assert.equal(Number(part.getAttribute('width')),box[2]);
      assert.equal(Number(part.getAttribute('height')),box[3]);
      assert.equal(part.getAttribute('overflow'),'visible');
    }
    assert.doesNotMatch(result.svg,/min-width|data-mjx-viewbox/i);
  }
});

test('renderers on one runtime serialize font changes and recover from a failed request',async t=>{
  const {Window}=await import('happy-dom');
  const window=new Window();
  t.after(()=>window.happyDOM.abort());
  const calls=[];
  let selectedFont;
  const runtime={
    startup:{promise:Promise.resolve()},
    texReset(){calls.push('reset');},
    async tex2svgPromise(latex){
      const previousFont=selectedFont;
      await Promise.resolve();
      assert.equal(selectedFont,previousFont);
      calls.push('render '+previousFont);
      const markup='<svg viewBox="0 -750 1200 1000"><svg/></svg>';
      const container=window.document.createElement('mjx-container');
      container.innerHTML=latex==='split'?markup+markup:markup;
      return container;
    },
  };
  const options={
    runtime,
    async selectFont(font){
      calls.push('select '+(font??'default'));
      selectedFont=font??'default';
    },
    serializeSvg:svg=>new window.XMLSerializer().serializeToString(svg),
  };
  const first=createFormulaSvgRenderer(options),second=createFormulaSvgRenderer(options);
  const failed=assert.rejects(first({latex:'split',fontSizePt:10,font:'alternate'}),/single SVG/);
  const rendered=second({latex:'x',fontSizePt:10});
  await failed;
  const {widthPt,heightPt,depthPt}=await rendered;
  assert.deepEqual({widthPt,heightPt,depthPt},{widthPt:12,heightPt:10,depthPt:2.5});
  assert.deepEqual(calls,['select alternate','reset','render alternate','select default','reset','render default']);
});

test('outline export keeps geometry, removes hyperlinks and rejects non-portable SVG',async t=>{
  const {Window}=await import('happy-dom');
  const window=new Window();
  t.after(()=>window.happyDOM.abort());
  const render=createFormulaSvgRenderer({
    runtime:{
      startup:{promise:Promise.resolve()},
      texReset(){},
      async tex2svgPromise(content){
        const container=window.document.createElement('mjx-container');
        container.innerHTML=`<svg viewBox="0 -750 1200 1000" style="vertical-align:-.25ex" role="img" focusable="false">${content}</svg>`;
        return container;
      },
    },
    serializeSvg:svg=>new window.XMLSerializer().serializeToString(svg),
  });
  const request={
    latex:'<defs><path id="glyph" d="M0 0h4"/></defs><a href="https://example.com"><svg><use href="#glyph"/></svg></a>',
    fontSizePt:10,color:'#123456',
  };
  const parse=result=>new window.DOMParser().parseFromString(result.svg,'image/svg+xml').documentElement;
  const generic=await render(request);
  assert.ok(parse(generic).querySelector('a[href]'));
  const outlined=await render({...request,outlineOnly:true});
  const svg=parse(outlined);
  assert.deepEqual([outlined.widthPt,outlined.heightPt,outlined.depthPt],[generic.widthPt,generic.heightPt,generic.depthPt]);
  assert.equal(svg.getAttribute('fill'),'#123456');
  assert.equal(svg.querySelector('svg use')?.getAttribute('href'),'#glyph');
  assert.equal(svg.querySelector('a'),null);
  for(const attribute of ['style','role','focusable'])assert.equal(svg.hasAttribute(attribute),false);
  for(const latex of ['<text>漢</text>','<image href="example.svg"/>','<foreignObject/>']){
    await assert.rejects(render({...request,latex,outlineOnly:true}),/cannot be exported as SVG outlines/);
  }
  for(const latex of ['<use href="https://example.com/glyph.svg#glyph"/>','<path fill="url(https://example.com/paint.svg#fill)"/>']){
    await assert.rejects(render({...request,latex,outlineOnly:true}),/external reference/);
  }
  assert.ok(parse(await render({...request,latex:'<text>漢</text>'})).querySelector('text'));
  await assert.rejects(render({...request,latex:'<text>𝒻</text>',outlineOnly:true}),/U\+1D4BB/);
  await assert.rejects(render({...request,latex:'<text data-id-align="true">⋮</text>',outlineOnly:true}),/U\+22EE/);
  await assert.rejects(render({...request,outlineOnly:true,color:'rebeccapurple'}),/six-digit hex/);
  assert.equal(parse(await render({...request,outlineOnly:true,color:undefined})).getAttribute('fill'),'#000000');
});
