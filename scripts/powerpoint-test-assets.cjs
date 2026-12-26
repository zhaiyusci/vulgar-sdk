// SPDX-License-Identifier: GPL-3.0-or-later
// Recent Tormulaext projects copy artifacts/web from their own pinned SDK.
// Keep their formula adapters but give the test assembly an isolated copy of
// the SDK under test, including its unmodified PowerPoint block entry.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');

const [office, destination] = process.argv.slice(2);
const dist = path.resolve(__dirname, '../dist');
const assets = path.join(dist, 'assets');
const web = path.join(office, 'artifacts', 'web');
fs.mkdirSync(destination);
for (const name of ['office.css', 'editor.js', 'sdk-formula-render.js', 'office-block.js']) {
  fs.copyFileSync(path.join(web, name), path.join(destination, name));
}
fs.cpSync(assets, path.join(destination, 'vulgar-sdk'), {recursive: true});
fs.copyFileSync(path.join(dist, 'powerpoint', 'document.html'), path.join(destination, 'document.html'));

function entry(name) {
  return fs.readFileSync(path.join(assets, name), 'utf8')
    .replace('<head>', '<head><base href="./vulgar-sdk/">');
}
const formula = entry('formula.html')
  .replace(' data-embedded-editor="formula"', '')
  .replace('.formula-file-actions,.formula-file-name,.formula-language{display:none}', '')
  .replace('</head>', '<link rel="stylesheet" href="../office.css"></head>')
  .replace('</body>', '<iframe id="svgRenderer" src="../render.html" hidden title="SVG renderer"></iframe><script type="module" src="../editor.js"></script></body>');
const render = entry('render-svg.html')
  .replace('</body>', '<script type="module" src="../sdk-formula-render.js"></script></body>');
fs.writeFileSync(path.join(destination, 'index.html'), formula);
fs.writeFileSync(path.join(destination, 'render.html'), render);

const hash = createHash('sha256');
for (const name of fs.readdirSync(destination, {recursive: true}).sort()) {
  const file = path.join(destination, name);
  if (fs.statSync(file).isFile()) hash.update(name.replaceAll('\\', '/')).update('\0').update(fs.readFileSync(file));
}
fs.writeFileSync(path.join(destination, 'asset-version.txt'), hash.digest('hex').slice(0, 16));
