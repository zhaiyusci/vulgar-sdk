export function formulaTypesetSource(
  source:string,display:boolean,numbered:boolean,print:boolean,intrinsic:boolean,
):string {
  const content=source||'\\vphantom{X}';
  if(intrinsic)return print?'\\['+content+'\\]':content;
  if(!display)return '\\('+content+'\\)';
  const name=numbered?'equation':'equation*';
  return '\\begin{'+name+'}'+content+'\\end{'+name+'}';
}
