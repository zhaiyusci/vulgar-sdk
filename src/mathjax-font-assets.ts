import {hostFeatures} from './host-features';

export const defaultMathFont = 'mathjax-newcm';
export const mathFonts={
  'mathjax-newcm':'New Computer Modern',
  'mathjax-asana':'Asana Math',
  'mathjax-bonum':'TeX Gyre Bonum',
  'mathjax-dejavu':'TeX Gyre DejaVu',
  'mathjax-fira':'Fira Math',
  'mathjax-lete':'Lete Sans Math',
  'mathjax-modern':'Latin Modern',
  'mathjax-pagella':'TeX Gyre Pagella',
  'mathjax-schola':'TeX Gyre Schola',
  'mathjax-stix2':'STIX Two Math',
  'mathjax-termes':'TeX Gyre Termes',
  'mathjax-tex':'MathJax TeX',
} as const;
export type MathFont=keyof typeof mathFonts;
export const availableMathFonts = hostFeatures.mathFonts === 'default'
  ? { [defaultMathFont]: mathFonts[defaultMathFont] } : mathFonts;

export function parseMathFont(value:unknown):MathFont {
  if(typeof value!=='string'||!Object.hasOwn(mathFonts,value))throw Error('Unsupported math font');
  return value as MathFont;
}

export function mathFontOrDefault(value:unknown):MathFont {
  return typeof value==='string'&&Object.hasOwn(availableMathFonts,value)?value as MathFont:defaultMathFont;
}

export function mathFontBase(font:MathFont,document:Document):string {
  if(!Object.hasOwn(mathFonts,font))throw Error('Unsupported math font');
  const entry=Array.from(document.scripts).find(script=>/\/vendor\/mathjax\/tex-(?:chtml|svg)\.js(?:[?#]|$)/.test(script.src));
  if(!entry&&font==='mathjax-lete')return new URL('vendor/mathjax-lete',document.baseURI).href;
  return entry?new URL('../'+font,entry.src).href:'https://cdn.jsdelivr.net/npm/@mathjax/'+font+'-font@4.1.3';
}
