// SPDX-License-Identifier: GPL-3.0-or-later

/** Null is the initial environment. Unchanged maps share a checkpoint across
 * any number of formulas, including those that only read a user command. */
export type TexDefinitions=readonly ReadonlyMap<string,unknown>[]|null;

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
    clear(){for(const map of maps)map.clear();},
    capture(previous:TexDefinitions):TexDefinitions{
      if(!maps.some(map=>map.size))return null;
      // MathJax installs a new command object when redefining a command,
      // including a renewal which leaves the number of names unchanged.
      if(previous&&maps.every((map,i)=>{
        const saved=previous[i];
        if(!saved||saved.size!==map.size)return false;
        for(const [name,value] of map)if(saved.get(name)!==value)return false;
        return true;
      }))return previous;
      return maps.map(map=>new Map(map));
    },
    restore(saved:TexDefinitions){
      maps.forEach((map,i)=>{
        map.clear();
        if(saved)for(const [name,value] of saved[i])map.set(name,value);
      });
    },
  };
}
