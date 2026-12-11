// SPDX-License-Identifier: GPL-3.0-or-later
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const modules = path.join(root, 'node_modules');

// Look up the actual installed package for every bundled input, including
// nested versions. Preserve license and attribution files verbatim.
function writeNotices(out, results, extraPackages) {
  const locations = new Set(extraPackages.map(name => path.join(modules, name)));
  for (const result of results) {
    for (const file of Object.keys(result.metafile.inputs)) {
      const absolute = path.resolve(root, file);
      if (!absolute.startsWith(modules + path.sep)) continue;
      const tail = absolute.split(path.sep + 'node_modules' + path.sep).pop();
      const name = tail.split(path.sep).slice(0, tail.startsWith('@') ? 2 : 1);
      locations.add(path.join(absolute.slice(0, -tail.length), ...name));
    }
  }
  const entries = new Map();
  for (const folder of locations) {
    const pkg = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8'));
    const id = pkg.name + '@' + pkg.version;
    const notices = fs.readdirSync(folder, {withFileTypes: true})
      .filter(item => item.isFile() && /^(licen[sc]e|notice|copyright|copying)(?:[.-]|$)/i.test(item.name))
      .map(item => item.name).sort()
      .map(file => fs.readFileSync(path.join(folder, file), 'utf8'));
    const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
    const license = typeof pkg.license === 'object' ? pkg.license?.type : pkg.license;
    entries.set(id, [id, license, repo, ...notices].filter(Boolean).join('\n'));
  }
  const text = [...entries.keys()].sort().map(key => entries.get(key)).join('\n\n' + '-'.repeat(72) + '\n\n');
  fs.writeFileSync(path.join(out, 'licenses', 'bundled-packages.txt'), text + '\n');
}

module.exports = {writeNotices};

