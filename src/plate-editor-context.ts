import {createContext,useContext,useSyncExternalStore} from 'react';
import type {PlateMathHost} from './plate-host';

/** Plate integration only. Reusable feature components receive their own interfaces as props. */
export const HostContext=createContext<PlateMathHost|null>(null);

const noSubscribe=()=>()=>{};
const noNumbers=()=>undefined;
export function useEquationNumbers(){
  const host=useContext(HostContext);
  return useSyncExternalStore<ReadonlyMap<string,string>|undefined>(
    host?.subscribeEquationNumbers??noSubscribe,host?.getEquationNumbers??noNumbers,noNumbers,
  );
}
