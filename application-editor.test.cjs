const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {build}=require('esbuild');

const compiled=build({stdin:{contents:`export {mountApplicationEditor} from './src/application-editor';export {mountDocumentEditor} from './src/document-editor-session';`,resolveDir:__dirname},bundle:true,write:false,format:'iife',globalName:'applicationEditor',plugins:[{name:'application-editor-host',setup(b){
 b.onResolve({filter:/^\.\/plate-host$/},()=>({path:'host',namespace:'application-test'}));
 b.onResolve({filter:/^\.\/platform$/},()=>({path:'platform',namespace:'application-test'}));
 b.onLoad({filter:/.*/,namespace:'application-test'},({path:name})=>({loader:'ts',contents:name==='platform'?
  "export const documentSessionId=()=>window.applicationTest.sessionId;export const draftStorage=()=>window.sessionStorage;":`
  export class PlateMathHost {
    readOnly=false;
    constructor(mount,initial,hooks,options){
      const s=window.applicationTest;s.events.push('host.construct');s.mount=mount;s.initial=initial;s.hostOptions=options;this.hooks=hooks;
      this.openDocument(JSON.stringify({version:1,value:[{type:'p',children:[{text:''}]}]}));
      s.mathWasMounted=!!document.querySelector('.command-menu');
      if(s.constructorFailure)throw Error('host construction failed');
      mount.id='plateMount';mount.replaceChildren();
      this.content=document.createElement('div');this.content.id='textFlow';this.content.style.maxWidth='720pt';this.content.style.fontSize='20px';
      Object.defineProperty(this.content,'clientWidth',{get:()=>s.contentWidth});mount.append(this.content);
      const element=document.createElement('span');element.className='inline-formula';element.dataset.mathId='application-formula';this.content.append(element);
      initial.root.items=['x'];initial.index();initial.setCursor(initial.root.id,1);
      this.entry={element,model:initial};s.host=this;
    }
    entries(){return [this.entry];}
    syncMath(){window.applicationTest.events.push('host.sync');}
    isDisplay(){return true;}
    isNumbered(){return window.applicationTest.numbered===true;}
    openDocument(source){this.data=source;this.markDocumentSaved(source);}
    serializeDocument(){return this.data;}
    markDocumentSaved(source){this.baseline=source;}
    hasUnsavedChanges(){return this.data!==this.baseline;}
    insertFormula(display,source){
      const data=JSON.parse(this.data);
      data.value[0].children.push({type:'inline_equation',display,texExpression:source,children:[{text:''}]});
      this.data=JSON.stringify(data);this.hooks.change();
    }
    exportLatex(){return JSON.parse(this.data).value[0].children.map(child=>child.texExpression??child.text).join(' ');}
    async whenViewReady(){}
    async exportLayout(layout,options){return {html:'<html>'+layout.widthPt+' '+options.invalidFormula+'</html>'};}
    destroy(){
      const s=window.applicationTest;s.events.push('host.destroy');s.captured=this.hooks.pendingMathSnapshot();s.composingOnDestroy=this.hooks.isComposing();
      if(s.destroyFailure)throw Error('host destruction failed');
      this.content.remove();
    }
  }` }));
 b.onLoad({filter:/src[\\/]math-editor\.ts$/},args=>{
  const source=fs.readFileSync(args.path,'utf8');
  const contents=source.replace("export {createMathEditor} from './editor-ui';",`
    import {createMathEditor as createRealMathEditor} from './editor-ui';
    export function createMathEditor(options){
      const s=window.applicationTest;s.events.push('math.create');s.elements=options.elements;
      const real=createRealMathEditor(options);s.mathInitial=real.initialModel;
      return {...real,hooks:{...real.hooks,change(){s.events.push('math.change');real.hooks.change();}},
        connect(host){s.events.push('math.connect');if(s.connectFailure)throw Error('math connection failed');real.connect(host);},
        dispose(){s.events.push('math.dispose');real.dispose();if(s.disposeFailure)throw Error('math disposal failed');},
      };
    }`);
  assert.notEqual(contents,source,'only observe the real math component public methods');
  return {contents,loader:'ts',resolveDir:path.dirname(args.path)};
 });
}}]}).then(result=>result.outputFiles[0].text);

async function harness(t,settings={}){
 const {Window}=await import('happy-dom'),window=new Window({url:'http://localhost/'});
 window.document.write('<!doctype html><body><div id="preview"><div id="textFlow" style="font-size:32px"><span id="formula"></span></div><textarea id="mathInput" hidden></textarea></div><div id="mathPanel"><div id="insertToolbar"></div><div class="document-actions"><select id="formulaLayout"><option value="inline">Inline</option><option value="display">Display</option></select></div></div><p id="error"></p><p id="pendingFontHint"></p><span id="structureCount"></span></body>');
 Object.defineProperty(window.document.getElementById('textFlow'),'clientWidth',{value:1640});
 window.localStorage.setItem('editor.locale','en');
 const state=window.applicationTest={events:[],contentWidth:960,sessionId:'c31215d8-89de-4f77-8493-111111111111',...settings};
 const originalFailure=()=>{state.oldFailureCalled=true;};window.mathjaxLoadFailed=originalFailure;
 let frameNumber=0;const frames=new Map();
 window.requestAnimationFrame=callback=>{const id=++frameNumber;frames.set(id,callback);return id;};window.cancelAnimationFrame=id=>frames.delete(id);window.ready=false;
 const renders=[];
 const tags={allCounter:0};
 window.MathJax={startup:{input:[{parseOptions:{tags}}]},typesetClear(){},texReset(seed=0){tags.allCounter=seed;},async typesetPromise(elements){for(const element of elements){
   if(!element.classList.contains('math-render-stage'))continue;
   if(element.textContent.includes(String.raw`\begin{equation}`))tags.allCounter++;
   renders.push({width:element.style.width,fontSize:element.style.fontSize,source:element.textContent});
   const output=window.document.createElement('mjx-container');
   const svg=window.document.createElementNS('http://www.w3.org/2000/svg','svg');
   svg.textContent=element.textContent;output.append(svg);element.replaceChildren(output);
  }}};
 window.eval(await compiled+'\nwindow.applicationEditor=applicationEditor;');
 let application;
 const mount=()=>application=window.applicationEditor.mountApplicationEditor(()=>state.events.push('document.change'));
 const mountSession=()=>application=window.applicationEditor.mountDocumentEditor({onDocumentChange:()=>state.events.push('document.change')});
 t.after(async()=>{try{application?.dispose();}catch{}await window.happyDOM.abort();});
 return {window,state,mount,mountSession,renders,originalFailure,frames};
}

test('application composes math before its host and measures the mounted prose surface',async t=>{
 const h=await harness(t),app=h.mount();
 assert.deepEqual(h.state.events.slice(0,3),['math.create','host.construct','math.connect']);
 assert.equal(h.state.mathWasMounted,true);assert.equal(h.state.initial,h.state.mathInitial);
 assert.equal(h.state.mount.id,'plateMount');assert.equal(h.state.elements.content,app.host.content,'measurement follows Plate replacing its mount');
 assert.equal(app.host.content.style.maxWidth,'720pt');
 h.window.ready=true;await app.math.render();
 assert.equal(h.renders.length,1);assert.equal(h.renders[0].width,'960px');assert.equal(h.renders[0].fontSize,'20px','outer mount font must not set formula size');
 h.state.contentWidth=800;await app.math.render();
 assert.equal(h.renders.at(-1).width,'800px','the display formula follows the current prose width');
 h.state.events.length=0;app.host.hooks.change();
 assert.deepEqual(h.state.events,['math.change','host.sync','document.change']);
 assert.ok(h.window.sessionStorage.getItem('math-editor-state:'+h.state.sessionId));
 assert.equal(h.window.sessionStorage.getItem('math-editor-state'),null,'application recovery is scoped to the actual document');
});

test('disposing captures a pending composition before releasing math and restores the old loader callback',async t=>{
 const h=await harness(t),app=h.mount(),entry=app.host.entry,input=h.window.document.getElementById('mathInput');
 app.host.hooks.activate(entry.element,entry.model,'end');
 input.dispatchEvent(new h.window.CompositionEvent('compositionstart'));input.value='x文';input.dispatchEvent(new h.window.InputEvent('input',{isComposing:true}));
 assert.equal(app.math.hooks.isComposing(),true);assert.equal(entry.model.exportLatex(),'x','pending composition has not been published');
 h.state.events.length=0;app.dispose();
 assert.deepEqual(h.state.events,['host.destroy','math.dispose']);assert.equal(h.state.composingOnDestroy,true);
 assert.equal(h.state.captured.formulaId,'application-formula');assert.match(h.state.captured.snapshot,/文/);
 assert.equal(h.window.mathjaxLoadFailed,h.originalFailure);assert.equal(h.window.document.querySelector('.command-menu'),null);
 assert.equal(h.frames.size,0);app.dispose();assert.deepEqual(h.state.events,['host.destroy','math.dispose'],'dispose is idempotent');
});

test('host construction and math connection failures release math resources and restore callbacks',async t=>{
 for(const failure of ['constructorFailure','connectFailure']){
  const h=await harness(t,{[failure]:true});
  assert.throws(h.mount,failure==='constructorFailure'?/host construction failed/:/math connection failed/);
  assert.equal(h.state.events.filter(event=>event==='math.dispose').length,1);
  assert.equal(h.state.events.filter(event=>event==='host.destroy').length,failure==='connectFailure'?1:0);
  assert.equal(h.window.document.querySelector('.command-menu'),null);assert.equal(h.window.document.querySelector('.math-font-hint'),null);
  assert.equal(h.window.mathjaxLoadFailed,h.originalFailure);
 }
});

test('host destruction failure still releases math, while a newer loader callback is retained',async t=>{
 const h=await harness(t,{destroyFailure:true}),app=h.mount(),replacement=()=>{};
 h.window.mathjaxLoadFailed=replacement;
 assert.throws(()=>app.dispose(),/host destruction failed/);
 assert.deepEqual(h.state.events.slice(-2),['host.destroy','math.dispose']);assert.equal(h.window.mathjaxLoadFailed,replacement);
 assert.equal(h.window.document.querySelector('.command-menu'),null);app.dispose();
});

test('cleanup failures restore loader callbacks without masking the original mount error',async t=>{
 for(const failure of ['constructorFailure','connectFailure']){
  const h=await harness(t,{[failure]:true,disposeFailure:true,destroyFailure:true});
  assert.throws(h.mount,failure==='constructorFailure'?/host construction failed/:/math connection failed/);
  assert.equal(h.window.mathjaxLoadFailed,h.originalFailure);assert.equal(h.state.events.filter(event=>event==='math.dispose').length,1);
 }
 const h=await harness(t,{disposeFailure:true}),app=h.mount();
 assert.throws(()=>app.dispose(),/math disposal failed/);assert.equal(h.window.mathjaxLoadFailed,h.originalFailure);
 assert.equal(h.window.document.querySelector('.command-menu'),null);
});

test('embedded sessions expose editor operations without application recovery and can remount',async t=>{
 const h=await harness(t),session=h.mountSession();
 assert.equal(h.state.hostOptions.recovery,false);
 assert.throws(h.mountSession,/already mounted/);
 session.text('Magnitude');
 assert.equal(session.isDirty(),false);
 session.insertFormula('x^2',true);
 assert.equal(session.isDirty(),true);
 assert.ok(h.state.events.includes('document.change'));
 const snapshot=session.save();
 assert.equal(session.isDirty(),true,'taking a snapshot must not imply the host saved it');
 assert.equal(session.exportLatex(),'Magnitude x^2');
 assert.equal(await session.print({widthPt:144},{invalidFormula:'literal'}),'<html>144 literal</html>');
 h.window.ready=true;
 await session.settle();
 assert.equal(h.renders.length,1);
 session.markSaved(snapshot);
 assert.equal(session.isDirty(),false);
 assert.equal(h.window.sessionStorage.length,0);
 session.dispose();session.dispose();
 assert.throws(()=>session.save(),/no longer mounted/);
 const reopened=h.mountSession();reopened.load(snapshot);
 assert.equal(reopened.isDirty(),false);
 assert.equal(reopened.exportLatex(),'Magnitude x^2');
});

test('live layout capture exposes painted formula input and rejects an outdated layout',async t=>{
 const h=await harness(t,{numbered:true}),session=h.mountSession();
 session.text('Mixed content');session.insertFormula('x',true);
 h.window.ready=true;session.setEquationNumberOffset(7);
 const {root,formulas,equationNumberCount,document,latex}=await session.captureLayout(layout=>layout);
 const formula=h.state.host.entry.element;
 assert.equal(root,h.state.mount);
 assert.equal(root.contains(formula),true);
 assert.equal(formulas.size,1);
 assert.deepEqual({...formulas.get(formula)},{
   source:h.renders.at(-1).source,display:true,firstNumber:7,containerWidthPx:960,mathFont:'mathjax-newcm',
 });
 assert.equal(equationNumberCount,1);
 assert.equal(document,session.save());
 assert.equal(latex,'Mixed content x');
 await session.captureLayout(layout=>assert.equal(layout.equationNumberCount,1));
 assert.equal(h.renders.length,1,'capturing unchanged content reuses its existing SVG');
 await assert.rejects(session.captureLayout(()=>session.setEquationNumberOffset(8)),/changed during layout capture/);
 assert.equal(await session.captureLayout(layout=>layout.formulas.get(formula).firstNumber),8);
 assert.throws(()=>session.setEquationNumberOffset(-1),/Invalid equation number offset/);
});
