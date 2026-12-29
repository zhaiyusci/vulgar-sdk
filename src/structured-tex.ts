// SPDX-License-Identifier: GPL-3.0-or-later
import {catalog,structureTex,texChar,type EditorModel,type MathNode,type Region} from './editor-model';
import {textNormal} from './letter-variants';
import {dinishScript,joinsDinishBase} from './dinish-tex-input';

// Keep the ordinary zero atom: a bare \rule is a space and can be
// discarded as a script base (e.g. \fdv*). Its transparent background
// supplies a native SVG rectangle at the font's advance and script size.
export const placeholderTex='\\class{math-placeholder}{\\mmlToken{mn}[mathbackground="transparent"]{0}}';
export const isChemical=(node:MathNode)=>node.type==='chem-ce'||node.type==='chem-pu';

interface InputOptions {
  dinish:boolean;
  literalSource?:boolean;
  blockEditor?:boolean;
  editing?:boolean;
  /** Only a live editor may show the unfinished source at its caret. */
  chemicalStates?:ReadonlyMap<MathNode,{source:string;valid:boolean}>;
}

/** Encode the same math atoms for interactive and unattended layout.
 * A class around an atom can affect TeX grouping, spacing and the size
 * of a stretchable sign. Never reparse a saved LaTeX string for print
 * if the structured model is available. */
export function structuredTex(model:EditorModel,options:InputOptions,root=model.root):string {
  const {dinish,literalSource,blockEditor,editing=false,chemicalStates}=options;
  function chemicalTex(node:MathNode,isEditing:boolean):string {
    const child=node.regions[0],source=structureTex(node,r=>regionTex(r,false));
    if(!child.items.length)return regionTex(child,isEditing);
    const state=chemicalStates?.get(node);
    if((isEditing&&model.cursor.region===child.id)||(chemicalStates&&(state?.source!==source||!state.valid))){
      const fallback=regionTex(child,isEditing);
      return blockEditor&&state?.valid===false?'\\class{math-invalid-source}{'+fallback+'}':fallback;
    }
    return `\\class{math-region region-${child.id}}{${source}}`;
  }
  function sourceTex(node:MathNode,isEditing:boolean):string {
    const child=node.regions[0],state=chemicalStates?.get(node),raw=child.items.join('');
    const parent=model.parents.get(child.id),cell=parent&&model.parents.get(parent.region.id);
    // Only a direct condition cell is in text mode. A color/math wrapper in
    // that cell opens its own math context, just as the cases renderer does.
    const textContext=node.type==='case-text'&&cell?.node.type==='numbered-cases-body'&&cell.childIndex%2===1;
    const source=node.type==='case-text'&&!textContext?`\\textnormal{${raw}}`:raw;
    // Known MathJax syntax can still be displayed even when the editing grammar
    // cannot represent it. Entering that fragment reveals its exact source.
    const expected=node.type==='case-text'?structureTex(node,r=>regionTex(r,false)):source;
    const showSource=(isEditing&&model.cursor.region===child.id)||
      (chemicalStates&&(!state?.valid||state.source!==expected));
    const content=showSource?regionTex(child,isEditing):
      `\\class{math-region region-${child.id}}{${source}${textContext?'':'\n'}}`;
    const invalid=blockEditor&&state?.valid===false?' math-invalid-source':'';
    return `\\class{${node.type==='case-text'?'math-text-region':'math-source-region'}${invalid}}{${content}}`;
  }

  // Source and pending commands need a fixed advance even when a math
  // font supplies its own punctuation. The token also protects TeX syntax.
  function sourceCharacter(character:string):string {
    return Array.from(character,value=>{
      const blank=value===' '||value==='\t';
      const glyph=blank?'0':value==='\n'||value==='\r'?'↵':value;
      const token='\\mmlToken{mi}[fontfamily="Consolas, monospace"]{\\U{'+glyph.codePointAt(0)!.toString(16)+'}}';
      return blank?'\\class{math-code-space}{'+token+'}':token;
    }).join('');
  }
  // Match the plain TeX number token. A separate class around every digit
  // turns a decimal point into an operator and can break a number in two.
  function numberRun(items:Region['items'],start:number){
    let digits='',point=false;
    for(let i=start;i<items.length;i++){
      const part=items[i];
      if(typeof part!=='string'||(dinish&&joinsDinishBase(part,items[i+1])))break;
      if(part==='.'&&!point)point=true;
      else if(!/^[0-9]$/.test(part))break;
      digits+=part;
    }
    return digits;
  }
  function regionTex(region:Region,isEditing:boolean):string {
    const parent=model.parents.get(region.id),parentType=parent?.node.type;
    // A numbered-cases body is an alignment preamble, not a grouped math atom.
    // Class wrappers around the complete `a&b\\c&d` would hide its separators
    // from MathJax. Keep markers on each cell so row editing still finds the grid.
    if(parent&&model.formulaLayout()?.formula?.kind==='cases'&&parent.node===model.root.items[0]&&parent.childIndex===1&&region.items.length===1){
      const body=region.items[0];
      if(typeof body!=='string'&&['numbered-cases-body','formula-cases-body'].includes(body.type)){
        const columns=body.columns??2,cells=body.regions.map((cell,index)=>{
          const child=cell.items.length===1?cell.items[0]:undefined;
          const textCondition=child&&typeof child!=='string'&&child.type==='case-text';
          const content=`\\class{structure-node structure-${body.id}}{${regionTex(cell,isEditing)}}`;
          return body.type==='numbered-cases-body'&&index%columns===1&&!textCondition?'$'+content+'$':content;
        });
        return Array.from({length:cells.length/columns},(_,index)=>cells.slice(index*columns,(index+1)*columns).join('&')).join('\\\\');
      }
    }
    const code=parentType==='source-tex'||parentType==='chem-ce'||parentType==='chem-pu';
    const descriptive=code||parentType==='text-normal'||parentType==='case-text';
    let tex = '',command=false,consumed=0;
    region.items.forEach((item, i) => {
      if(i<consumed)return;
      const child=(r:Region)=>regionTex(r,isEditing);
      // Pending command characters stay code wherever the caret moves. This is
      // only their editing presentation; committing still inserts normal math.
      command=!descriptive&&typeof item==='string'&&(item==='\\'||command&&/^[a-zA-Z]$/.test(item));
      let content:string,marker='item-'+region.id+'-'+i;
      if(typeof item==='string'){
        const number=!descriptive&&!command&&/^[0-9.]$/.test(item)?numberRun(region.items,i):'';
        if(descriptive)content=code&&literalSource?sourceCharacter(item):textNormal(item==='\n'||item==='\r'?'↵':item,true);
        else if(command){
          const glyph=literalSource?sourceCharacter(item):'\\texttt{'+textNormal(item,true)+'}';
          content='\\class{math-code}{'+glyph+'}';
        }else if(number.length>1){
          content=number;consumed=i+number.length;
          for(let j=i+1;j<consumed;j++)marker+=' item-'+region.id+'-'+j;
        }else if(dinish){
          const next=region.items[i+1],script=dinishScript(item);
          if(script){
            // Attach the script to its base and retain a caret target for
            // each digit, including a pasted multi-digit exponent.
            let digits='';
            for(let j=i;j<region.items.length;j++){
              const token=region.items[j];
              const part=typeof token==='string' && dinishScript(token);
              if(!part || part.operator!==script.operator)break;
              digits+='\\class{math-item item-'+region.id+'-'+j+'}{'+part.digit+'}';
              consumed=j+1;
            }
            tex+=script.operator+'{'+digits+'}';
            return;
          }
          content=texChar(item);
          if(joinsDinishBase(item,next)){
            content+=next;
            marker+=' item-'+region.id+'-'+(i+1);
            consumed=i+2;
          }
        }else content=texChar(item);
      }else if(item.type==='source-tex'||item.type==='case-text')content=sourceTex(item,isEditing);
      else if(item.type==='text-normal')content=child(item.regions[0]);
      else content=isChemical(item)?chemicalTex(item,isEditing):structureTex(item,child);
      const structureMarker=typeof item==='string' || item.atom?'':` structure-node structure-${item.id}`;
      tex += `\\class{math-item ${marker}${structureMarker}}{${content}}`;
    });
    if (!region.items.length) tex += placeholderTex;
    // The editable region wrapper separates a leading relation from the
    // ordinary atom that AMS inserts at the start of a right-hand cell.
    if(parent&&parent.childIndex%2===1&&
      (parentType==='aligned'||parentType==='alignedat'||catalog.find(item=>item.type===parentType)?.formula?.kind==='align'))tex='{}'+tex;
    const result=`\\class{math-region region-${region.id}${code?' math-code':''}}{${tex}}`;
    return code?(literalSource?result:`\\texttt{${result}}`):descriptive?`\\textnormal{${result}}`:result;
  }
  return regionTex(root,editing);
}

export function markNumberDigits(stage:HTMLElement){
  for(const token of stage.querySelectorAll('[data-mml-node="mn"].math-item')){
    const markers=[...token.classList].filter(name=>name.startsWith('item-'));
    if(markers.length<2)continue;
    const glyphs=token.querySelectorAll(':scope > :is(use, path, text)[data-c]');
    if(glyphs.length!==markers.length)continue;
    token.classList.remove('math-item',...markers);
    glyphs.forEach((glyph,i)=>glyph.classList.add('math-item',markers[i]));
  }
}
