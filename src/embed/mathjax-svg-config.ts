// SPDX-License-Identifier: GPL-3.0-or-later
import {mathConfiguration} from '../mathjax-setup';

window.MathJax=mathConfiguration({
  runtime:()=>MathJax,assets:new URL('vendor/',document.baseURI),standaloneImage:true,
});
