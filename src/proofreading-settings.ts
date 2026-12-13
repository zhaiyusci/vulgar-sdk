// SPDX-License-Identifier: GPL-3.0-or-later
import {resolveLanguageToolEndpoint} from './languagetool-provider';

export interface ProofreadingSettings {
  enabled:boolean;
  languageToolEndpoint:string;
  languageToolLanguage:string;
}

const preferencesKey='editor.proofreading';
const defaults:ProofreadingSettings=Object.freeze({
  enabled:false,languageToolEndpoint:'http://127.0.0.1:8081/v2',languageToolLanguage:'en-US',
});
let snapshot:ProofreadingSettings|undefined;
const listeners=new Set<()=>void>();

const same=(left:ProofreadingSettings,right:ProofreadingSettings)=>
  left.enabled===right.enabled&&left.languageToolEndpoint===right.languageToolEndpoint&&left.languageToolLanguage===right.languageToolLanguage;
const normalized=(value:ProofreadingSettings):ProofreadingSettings=>({
  enabled:value.enabled===true,
  languageToolEndpoint:value.languageToolEndpoint.trim(),
  languageToolLanguage:value.languageToolLanguage.trim(),
});

export function validateProofreadingSettings(next:ProofreadingSettings):string|undefined {
  const {enabled,languageToolEndpoint:endpoint,languageToolLanguage:language}=normalized(next);
  if(enabled&&!endpoint)return 'Enter a valid LanguageTool service address.';
  if(endpoint){
    try{resolveLanguageToolEndpoint(endpoint);}
    catch(error){return error instanceof Error?error.message:'Enter a valid LanguageTool service address.';}
  }
  if((enabled&&!language)||language.length>35||(language&&language!=='auto'&&!/^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/u.test(language)))
    return 'Enter a valid LanguageTool language code.';
}

function load():ProofreadingSettings {
  try{
    const stored=JSON.parse(window.localStorage.getItem(preferencesKey)??'null');
    // Older releases stored other providers here. Never reuse their consent or endpoints.
    if(stored?.provider==='languagetool'&&typeof stored.languageToolEndpoint==='string'&&typeof stored.languageToolLanguage==='string'){
      const value=normalized(stored);
      if(!validateProofreadingSettings(value))return value;
    }
  }catch{/* Unavailable or malformed preferences leave proofreading off. */}
  return {...defaults};
}

function publish(value:ProofreadingSettings):void {
  if(snapshot&&same(snapshot,value))return;
  snapshot=Object.freeze(value);
  for(const listener of listeners)listener();
}

export function readProofreadingSettings():ProofreadingSettings {
  if(!snapshot)snapshot=Object.freeze(typeof window==='undefined'?{...defaults}:load());
  return snapshot;
}

export function saveProofreadingSettings(next:ProofreadingSettings):boolean {
  if(validateProofreadingSettings(next)||typeof window==='undefined')return false;
  const value=normalized(next);
  try{
    window.localStorage.setItem(preferencesKey,JSON.stringify({provider:'languagetool',...value}));
  }catch{return false;}
  publish(value);
  return true;
}

function storageChanged(event:StorageEvent):void {
  if(event.key!==null&&event.key!==preferencesKey)return;
  publish(load());
}

export function subscribeProofreadingSettings(listener:()=>void):()=>void {
  readProofreadingSettings();
  if(!listeners.size&&typeof window!=='undefined'){
    window.addEventListener('storage',storageChanged);
    publish(load());
  }
  listeners.add(listener);
  return ()=>{
    listeners.delete(listener);
    if(!listeners.size&&typeof window!=='undefined')window.removeEventListener('storage',storageChanged);
  };
}
