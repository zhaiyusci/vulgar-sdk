// SPDX-License-Identifier: GPL-3.0-or-later
import type {FontParser} from './mathjax-font-types';

interface Parser extends FontParser {
  parse(kind:string,input:[Parser,string]):unknown;
  lookup(kind:string,name:string):{args?:unknown[]}|undefined;
  contains(kind:string,name:string):boolean;
  GetNext():string;
  GetDelimiter(name:string,braceOK?:boolean):string;
}
interface Runtime {
  startup:{output:{font:{constructor:{NAME:string}}}};
  _:{input:{tex:{
    TexParser:{default:{prototype:Parser}};
    base:{BaseMethods:{default:{Accent(parser:Parser,name:string,code:string,stretchy:boolean):void}}};
    ParseMethods:{default:{mathchar0mo(parser:Parser,token:{char:string;attributes:Record<string,boolean>}):void}};
  }}};
}

const accents:Record<string,string>={
  '\u0300':'grave','\u0301':'acute','\u0302':'hat','\u0303':'tilde',
  '\u0304':'bar','\u0305':'overline','\u0306':'breve','\u0307':'dot',
  '\u0308':'ddot','\u030A':'mathring','\u030C':'check','\u20D7':'vec',
  '\u20DB':'dddot','\u20DC':'ddddot','\u20D6':'overleftarrow','\u20E1':'overleftrightarrow',
  '\u20DD':'enclose{circle}',
};
const scripts=['⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾','₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎'];
const variantBases='∅≨≩⊊⊋⫋⫌';
const brackets='⟨⟩⟪⟫⟮⟯⦃⦄⦅⦆⦇⦈⦉⦊⦋⦌⦍⦎⦏⦐⦑⦒⦓⦔⦕⦖⦗⦘⧘⧙⧚⧛⧼⧽⦀⧸⧹⟬⟭❲❳';
const installed=new WeakSet<Parser>();

// The structured editor normally wraps every code point in its own
// \class. Keep the two halves of a math sequence inside the same token.
export function joinsDinishBase(base:string,mark:unknown):mark is string {
  if(typeof mark!=='string')return false;
  if(mark==='\uFE00')return variantBases.includes(base);
  if(mark==='\u0338')return /^\p{Sm}$/u.test(base);
  return !!accents[mark] && /^[\p{L}\p{N}]$/u.test(base);
}
export function dinishScript(ch:string){
  if(ch.length!==1)return null;
  const index=scripts.findIndex(set=>set.includes(ch));
  if(index<0)return null;
  return {operator:index?'_':'^',digit:'0123456789+-=()'[scripts[index].indexOf(ch)]};
}

/** Interpret Unicode sequences while TeX is scanning math tokens. Text
 * arguments, comments, saved source and other output fonts stay untouched.
 * Each editor/print frame has its own MathJax parser and output selection. */
export function installDinishInput(runtime:unknown):void {
  const {_,startup}=runtime as Runtime;
  const tex=_.input.tex;
  const parser=tex.TexParser.default.prototype;
  if(installed.has(parser))return;
  installed.add(parser);
  const active=()=>startup.output?.font?.constructor.NAME==='MathJaxDinish';
  const delimiter=parser.GetDelimiter;
  parser.GetDelimiter=function(name,braceOK){
    if(active()){
      const next=this.GetNext();
      if(next && brackets.includes(next)){
        this.i+=next.length;
        return next;
      }
    }
    return delimiter.call(this,name,braceOK);
  };
  const parse=parser.parse;
  parser.parse=function(kind,input){
    const ch=input[1];
    if(!active())return parse.call(this,kind,input);
    if(kind==='macro' && (ch==='widecheck' || ch==='ring') && !this.contains(kind,ch)){
      if(ch==='ring')return parse.call(this,kind,[this,'mathring']);
      return tex.base.BaseMethods.default.Accent(this,'\\widecheck','02C7',true);
    }
    // Mathtools constructs \bigtimes from a scaled text cross. Use the
    // large operator and its native movable limits for both spellings.
    if((kind==='macro' && ch==='bigtimes' && this.lookup(kind,ch)?.args?.[0]==='\\mathop{\\Large\\kern-.1em\\boldsymbol{\\times}\\kern-.1em}') ||
        (kind==='character' && ch==='⨉')){
      return tex.ParseMethods.default.mathchar0mo(this,{char:'⨉',attributes:{largeop:true,movesupsub:true,movablelimits:true}});
    }
    if(kind!=='character')return parse.call(this,kind,input);
    const next=this.string[this.i];
    if(next==='\uFE00' && variantBases.includes(ch)){
      this.i++;
      return tex.ParseMethods.default.mathchar0mo(this,{char:ch,attributes:{variantForm:true}});
    }
    // Expand only the current math atom. Let TeX build the same mover and
    // script nodes it uses for explicit commands, including script scaling.
    let replacement='';
    const start=this.i-ch.length;
    if(accents[next] && joinsDinishBase(ch,next)){
      const base=ch==='i'?'\\imath':ch==='j'?'\\jmath':ch;
      replacement='\\'+accents[next]+'{'+base+'}';
      this.i++;
    }else{
      const script=dinishScript(ch);
      if(!script)return parse.call(this,kind,input);
      let digits=script.digit;
      while(this.i<this.string.length){
        const part=dinishScript(this.string[this.i]);
        if(!part || part.operator!==script.operator)break;
        digits+=part.digit;
        this.i++;
      }
      replacement=script.operator+'{'+digits+'}';
    }
    this.string=this.string.slice(0,start)+replacement+this.string.slice(this.i);
    this.i=start;
  };
}
