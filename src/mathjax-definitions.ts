// SPDX-License-Identifier: GPL-3.0-or-later

// MathJax 4.1's texReset resets equation tags, but definitions added by
// the newcommand and color packages live as long as the input processor.
// Keep the built-in command maps and the standard color palette untouched.
export function texDefinitions(){
  const maps:Map<string,unknown>[]=[];
  const handler=MathJax._?.input?.tex?.MapHandler?.MapHandler;
  for(const name of ['new-Command','new-Delimiter','new-Environment']){
    const table=handler?.getMap(name) as unknown as {map:Map<string,unknown>}|undefined;
    if(table)maps.push(table.map);
  }
  const packages=MathJax.startup?.input?.[0]?.parseOptions?.packageData;
  const colors=packages?.get('color')?.model?.userColors;
  if(colors)maps.push(colors);
  return {
    get active(){return maps.some(map=>map.size>0);},
    clear(){for(const map of maps)map.clear();},
  };
}
