// SPDX-License-Identifier: GPL-3.0-or-later
import {applyColorScheme,readColorScheme} from './color-scheme';
import {mathConfiguration} from './mathjax-setup';

// This blocking head script runs before the first body paint.
applyColorScheme(readColorScheme());
const config=mathConfiguration({
  runtime:()=>MathJax,assets:new URL('vendor/',document.baseURI),
  office:location.pathname.endsWith('/block.html')||document.documentElement.hasAttribute('data-office-bridge'),
});
const {pageReady}=config.startup;
config.startup.pageReady=async()=>{
  await pageReady();
  window.ready=true;
  window.dispatchEvent(new Event('mathjax-ready'));
};
window.MathJax=config;
