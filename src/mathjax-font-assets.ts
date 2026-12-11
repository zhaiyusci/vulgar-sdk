export const mathFonts={'mathjax-newcm':'New Computer Modern','mathjax-stix2':'STIX Two Math'} as const;
export type MathFont=keyof typeof mathFonts;

export function mathFontBase(font:MathFont,document:Document):string {
  const entry=Array.from(document.scripts).find(script=>script.src.includes('/vendor/mathjax/tex-chtml.js'));
  return entry?new URL('../'+font,entry.src).href:'https://cdn.jsdelivr.net/npm/@mathjax/'+font+'-font@4.1.3';
}
