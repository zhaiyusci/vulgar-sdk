// Rebuild the offline Lete adapters from the Veusz font data and both alphabets.
// Then run: uv run --with fonttools==4.61.1 --with brotli python scripts/build-lete-fonts.py
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),dir=path.join(root,'vendor/lete');
const common=require('@mathjax/src/cjs/output/common/FontData.js');
const {SvgFontData}=require('@mathjax/src/cjs/output/svg/FontData.js');
const source=fs.readFileSync(path.join(dir,'veusz-mathjax-lete.js'),'utf8');
const lowercaseScript=require('../vendor/lete/lowercase-script.json');
const calligraphic=require('../vendor/lete/calligraphic.json');
const {overhangs}=require('../vendor/lete/operators.json');
let Font;
vm.runInNewContext(source,{__veuszMathjax:{...common,H:common.DIRECTION.Horizontal,V:common.DIRECTION.Vertical,SvgFontData,registerFont:f=>Font=f.FontClass}});
// MathJax's TeX parser inserts invisible operators after large operators.
// The converted OpenType tables omit them; they must not become unknown text.
function completeFont(Font,lowercaseScript,calligraphic,overhangs){
 // The converted source retains a generic 0.45 ex/em value although its
 // actual upright x is 0.506 em (matching Lato). MathJax's matchFontHeight
 // otherwise enlarges every glyph by about 12.4%. Use the glyph metric in
 // both outputs; do not compensate with CSS or change the saved point size.
 Font.defaultParams={...Font.defaultParams,x_height:Font.defaultChars.normal[0x78][0]};
 // OpenType brace parts carry long connector stems. MathJax overlaps whole
 // parts, so those stems otherwise paint across the middle cusp at matrix
 // heights. Make private assembly glyphs by trimming ONLY straight stems;
 // keep every curved outline and the public Unicode glyphs unchanged.
 const trimBrace=(code,low,high)=>{
  const glyph=structuredClone(Font.defaultChars.normal[code]);
  if((glyph[3].p.match(/[a-z]/gi)||[]).some(c=>!['M','L','C'].includes(c)))throw Error('Re-audit Lete brace outline commands.');
  let coordinate=0;
  glyph[3].p=glyph[3].p.replace(/-?\d+(?:\.\d+)?/g,value=>coordinate++%2?String(Math.max(0,Math.min(high-low,Number(value)-low))):value);
  glyph[0]=(high-low)/1000;glyph[1]=0;
  const privateCode=0xF0000+code;Font.defaultChars.normal[privateCode]=glyph;return privateCode;
 };
 for(const code of [0x7B,0x7D]){
  const delimiter=Font.defaultDelimiters[code],parts=[...delimiter.stretch];
  parts[0]=trimBrace(parts[0],1500,2000);
  parts[2]=trimBrace(parts[2],0,500);
  parts[3]=trimBrace(parts[3],500,1500);
  Font.defaultDelimiters[code]={...delimiter,stretch:parts};
 }
 // HDW's width is the assembled width, not the normal-size character's
 // width. CHTML centers end pieces differently when this is too narrow,
 // shifting the extender sideways; SVG also needs this width for spacing.
 for(const [code,delimiter] of Object.entries(Font.defaultDelimiters)){
  if(delimiter.dir!=='v'||!delimiter.stretch||!delimiter.HDW)continue;
  const widths=delimiter.stretch.map((part,i)=>{
   const variant=Font.defaultStretchVariants[delimiter.stretchv?.[i]??0];
   return part?Font.defaultChars[variant]?.[part]?.[2]??0:0;
  });
  Font.defaultDelimiters[code]={...delimiter,HDW:[...delimiter.HDW.slice(0,2),Math.max(delimiter.HDW[2],...widths)]};
 }
 for(const code of [0x200B,0x2060,0x2061,0x2062,0x2063,0x2064])Font.defaultChars.normal[code]=[0,0,0,{p:''}];
 // Keep the accent's absolute position as the advance grows to fit the ink.
 for(const [symbol,extra] of Object.entries(overhangs)){
  const glyph=Font.defaultChars.normal[symbol.codePointAt(0)];
  glyph[2]=(Math.round(glyph[2]*1000)+extra)/1000;
  glyph[3].sk=(Math.round((glyph[3].sk||0)*2000)-extra)/2000;
 }
 // Keep Unicode Script (including the letterlike e/g/o) and \mathscr
 // together. Only the TeX calligraphic variants select Chancery.
 for(const [variant,lower,weight] of [
  ['-tex-calligraphic',0x1D4B6,'regular'],
  ['-tex-bold-calligraphic',0x1D4EA,'bold'],
 ]){
  const table={};
  for(let n=0;n<26;n++){
   const lowerCode=Font.SmpRemap[lower+n]||lower+n;
   const letter=String.fromCharCode(97+n);
   Font.defaultChars.normal[lowerCode]=lowercaseScript[weight][letter];
   table[65+n]=calligraphic[weight][letter.toUpperCase()];
   table[97+n]=calligraphic[weight][letter];
  }
  Font.defaultChars[variant]=table;
 }
}
completeFont(Font,lowercaseScript,calligraphic,overhangs);
const runtime=path.join(dir,'runtime');fs.mkdirSync(path.join(runtime,'chtml/woff2'),{recursive:true});
const properties={};
for(const key of ['defaultVariants','defaultCssFonts','defaultParams','defaultSizeVariants','defaultStretchVariants','defaultDelimiters'])properties[key]=Font[key];
const chars=structuredClone(Font.defaultChars),letters={},styles={},fontFaces={};
let index=0;
for(const [variant,table] of Object.entries(chars)){
 const letter='V'+index++,family='MJX-LETE-'+letter;letters[variant]=letter;
 styles['.LETE-'+letter]={'font-family':'MJX-LETE-ZERO, '+family};
 fontFaces['@font-face /* '+family+' */']={'font-family':family,src:'url("%%URL%%/'+letter+'.woff2") format("woff2")'};
 for(const data of Object.values(table))if(Array.isArray(data)){
  const options=data[3]||{};delete options.p;options.f=letter;data[3]=options;
 }
}
// MathJax emits the normal `-N` class on mjx-math, independent of the
// numbered glyph variants. Its zero font gives empty line boxes (including
// the end marker of a stretched delimiter) a symmetric baseline strut.
const normalStyle=styles['.LETE-'+letters.normal];
styles['.LETE-N']=normalStyle;
styles['mjx-container[jax="CHTML"] > mjx-math.LETE-N[breakable] > *']=normalStyle;
// CHTML's implicit table alignment uses the default 0.25 em axis. Lete
// needs the same axis here as its delimiters and the SVG output.
const axisHeight=Font.defaultParams.axis_height;
styles['mjx-math.LETE-N mjx-mtable:not([align])']={'vertical-align':axisHeight+'em'};
styles['mjx-math.LETE-N mjx-mstyle[size="s"] mjx-mtable:not([align])']={'vertical-align':(axisHeight*Math.SQRT2).toFixed(3)+'em'};
for(const [family,file] of [['MJX-LETE-ZERO','zero'],['MJX-BRK','brk']]){
 fontFaces['@font-face /* '+family+' */']={'font-family':family,src:'url("%%URL%%/'+file+'.woff2") format("woff2")'};
 fs.copyFileSync(path.join(root,'node_modules/@mathjax/mathjax-fira-font/chtml/woff2/mjx-fira-'+file+'.woff2'),path.join(runtime,'chtml/woff2',file+'.woff2'));
}
fs.writeFileSync(path.join(dir,'glyphs.json'),JSON.stringify({chars:Font.defaultChars,letters}));
for(const mode of ['chtml','svg']){
 let body;
 if(mode==='svg')body=`let Font; const common=MathJax._.output.common.FontData; const bridge={...common,H:common.DIRECTION.Horizontal,V:common.DIRECTION.Vertical,SvgFontData:MathJax._.output.svg.FontData.SvgFontData,registerFont:f=>Font=f.FontClass};\n`+source.replace('globalThis.__veuszMathjax','bridge')+'\n('+completeFont.toString()+`)(Font,${JSON.stringify(lowercaseScript)},${JSON.stringify(calligraphic)},${JSON.stringify(overhangs)});`;
 else body=`const Base=MathJax._.output.chtml.FontData.ChtmlFontData;
 class Font extends Base { constructor(options={}) { super(options); this.cssFontPrefix='LETE'; } }
 Font.NAME='MathJaxLete'; Font.OPTIONS={...Base.OPTIONS};
 Object.assign(Font,${JSON.stringify(properties)});
 Font.defaultChars=${JSON.stringify(chars)};
 Font.defaultVariantLetters=${JSON.stringify(letters)};
 Font.defaultCssFamilyPrefix='MJX-LETE-ZERO';
 Font.defaultStyles={...Base.defaultStyles,...${JSON.stringify(styles)}};
 Font.defaultFonts={...Base.defaultFonts,...${JSON.stringify(fontFaces)}};
 Font.dynamicFiles=Base.defineDynamicFiles([]);`;
 body+=`\nconst fonts=MathJax._.output.fonts||(MathJax._.output.fonts={});
 (fonts['mathjax-lete']||(fonts['mathjax-lete']={})).${mode}_ts={MathJaxLeteFont:Font};
 MathJax.loader?.checkVersion('[mathjax-lete]/${mode}','4.1.3','font');
 if(MathJax.startup){
  const config=MathJax.config.${mode}||(MathJax.config.${mode}={});
  config.fontData=Font;
  config.fontURL=MathJax._.components.package.Package.resolvePath('[mathjax-lete]/chtml/woff2',false);
 }
 `;
 fs.writeFileSync(path.join(runtime,mode+'.js'),'/*! Lete Sans Math: OFL-1.1. See OFL.txt and SOURCE.md. */\n(()=>{'+body+'})();\n');
}
for(const name of ['OFL.txt','PLAYWRITE-OFL.txt','SOURCE.md','UPSTREAM-LICENSE.txt','UPSTREAM-NOTICE.txt'])fs.copyFileSync(path.join(dir,name),path.join(runtime,name));
console.log('Generated Lete CHTML and SVG adapters.');
