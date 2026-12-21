import {mathFonts,type MathFont} from './mathjax-font-assets';
export {availableMathFonts,mathFonts,mathFontBase,mathFontOrDefault,type MathFont} from './mathjax-font-assets';
export interface DocumentTypography {bodyFont:string;bodyPt:number;mathFont:MathFont;mathPt:number|null}
export const defaultTypography:DocumentTypography={bodyFont:'',bodyPt:12,mathFont:'mathjax-newcm',mathPt:null};

const genericFamilies=new Set(['serif','sans-serif','monospace','system-ui','cursive','fantasy',
  'ui-serif','ui-sans-serif','ui-monospace','ui-rounded','emoji','math','fangsong']);

/** Keep comma-separated fallback families distinct, including names with spaces. */
export function bodyFontCss(fonts:string):string {
  return fonts.split(',').map(name=>name.trim()).filter(Boolean).map(name=>
    genericFamilies.has(name.toLowerCase())?name.toLowerCase():'"'+name+'"'
  ).join(', ');
}

export function validBodyFont(value:unknown):value is string {
  return typeof value==='string'&&value.length<=200&&!/[\x00-\x1f\x7f-\x9f"\\]/.test(value);
}

export function parseTypography(value:unknown):DocumentTypography {
  if(value===undefined)return {...defaultTypography};
  const v=value as DocumentTypography;
  const size=(n:number)=>Number.isFinite(n)&&n>=1&&n<=200;
  if(!v||!validBodyFont(v.bodyFont)||
    !size(v.bodyPt)||typeof v.mathFont!=='string'||!Object.hasOwn(mathFonts,v.mathFont)||
    !(v.mathPt===null||size(v.mathPt)))throw Error('Invalid document typography');
  return {bodyFont:v.bodyFont.trim(),bodyPt:v.bodyPt,mathFont:v.mathFont,mathPt:v.mathPt};
}
