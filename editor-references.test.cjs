// SPDX-License-Identifier: GPL-3.0-or-later
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {buildSync}=require('esbuild');
const {outputFiles}=buildSync({
  entryPoints:['src/references.ts'],bundle:true,platform:'node',format:'cjs',write:false,
});
const lib={exports:{}};
new Function('module',outputFiles[0].text)(lib);
const {editorReferences,resolveReference,endnoteItems}=lib.exports;

const heading={type:'h1',texLabel:'sec:one',children:[{text:'Chapter'}]};
const equation={type:'inline_equation',display:true,id:'formula',texLabel:'eq:a',texExpression:'x',children:[{text:''}]};
const note=id=>({type:'footnoteDefinition',identifier:id,children:[{type:'p',children:[{text:id}]}]});
const mention=id=>({type:'footnoteReference',identifier:id,children:[{text:''}]});

test('Live references agree with exported numbers across independent tag and document changes',()=>{
  const original=[heading,{type:'p',children:[{text:''},equation,{text:''}]}];
  const index=editorReferences(original);
  assert.equal(editorReferences(original),index);
  const inserted=[{type:'h1',children:[{text:'Foreword'}]},...original];
  assert.equal(editorReferences(inserted).number(heading),'2');
  assert.equal(editorReferences(original).number(heading),'1');
  for(const value of [original,inserted,[...original,{...heading,texLabel:'eq:a'}],
    [...original,{...equation,id:'second'}],[heading]]){
    for(const numbers of [undefined,new Map([['formula','7b']]),new Map([['formula','']])]){
      for(const [command,key] of [['ref','sec:one'],['ref','eq:a'],['eqref','eq:a'],['eqref','sec:one']]){
        const ref={command,keys:[key]};
        const expected=resolveReference(value,ref,numbers);
        const live=editorReferences(value).resolve(ref,numbers);
        assert.equal(live.invalid,expected.invalid);
        assert.equal(live.text,expected.text);
        assert.equal(live.target,expected.targets[0]?.node);
      }
    }
  }
});

test('A repeated endnote, a duplicate definition and a moved reference use current reading order',()=>{
  const a=note('A'),b=note('B');
  const prose=(...ids)=>({type:'p',children:ids.map(mention)});
  for(const value of [[prose('B','A','B'),a,b],[prose('A','B'),b,a],[prose('A','B'),a,b,note('A')]]){
    const index=editorReferences(value);
    for(const item of endnoteItems(value)){
      assert.equal(index.number(item.node),item.number);
      assert.equal(index.endnote(item.identifier),item.number);
    }
  }
});
