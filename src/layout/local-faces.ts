// SPDX-License-Identifier: GPL-3.0-or-later
import faces from './simsun.css' with {type:'text'};

// The Windows font collection can supply an artificial bold face whose
// embedded PDF font has only the regular outlines. Declare the local regular
// faces explicitly so the browser owns synthesis on screen and in print.
// No font data or user-supplied CSS is added to the portable page.
export const localFaceStyle='<style>'+faces.trim().replaceAll('\r','')+'</style>';
export const usesLocalFace=(families:string)=>
  /(?:^|,)\s*["']?(?:n?simsun|新?宋体)["']?\s*(?:$|,)/i.test(families);
