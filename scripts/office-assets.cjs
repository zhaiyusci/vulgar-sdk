// SPDX-License-Identifier: GPL-3.0-or-later
// A separate entry keeps the Office protocol out of the normal SDK pages.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const dist=path.resolve(__dirname,'../dist'),assets=path.join(dist,'assets'),out=path.join(dist,'powerpoint');
const html=fs.readFileSync(path.join(assets,'block.html'),'utf8')
  .replace('<html ','<html data-office-bridge ')
  .replace('<head>','<head><base href="./vulgar-sdk/">')
  .replace(/<title>[^<]*<\/title>/,'<title>Tormulaext · 内容块编辑器</title>');
if(!html.includes('data-office-bridge')||!html.includes('<base href='))throw Error('Unexpected block page.');
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'document.html'),html);
const hash=crypto.createHash('sha256').update(html);
for(const name of fs.readdirSync(assets,{recursive:true}).sort()){
  const file=path.join(assets,name);
  if(fs.statSync(file).isFile())hash.update(name).update(fs.readFileSync(file));
}
fs.writeFileSync(path.join(out,'asset-version.txt'),hash.digest('hex').slice(0,16));
