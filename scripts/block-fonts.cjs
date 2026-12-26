// SPDX-License-Identifier: GPL-3.0-or-later
const fs = require('node:fs');
const path = require('node:path');
const {copyDinishFont} = require('./dinish-font.cjs');

// NewCM and STIX Two are already copied by the base runtime.
const packages = ['asana', 'bonum', 'dejavu', 'fira', 'modern', 'pagella', 'schola', 'termes', 'tex']
  .map(name => ['@mathjax/mathjax-' + name + '-font', 'mathjax-' + name]);

function copyBlockFonts(modules, out) {
  for (const [pkg, folder] of packages) {
    const source = path.join(modules, pkg);
    fs.cpSync(source, path.join(out, 'vendor', folder), {
      recursive: true,
      dereference: true,
      filter(file) {
        // Ship only the SVG loaders, dynamic ranges and license files.
        const name = path.basename(file);
        return !['chtml', 'chtml.js', 'cjs', 'mjs', 'def', 'examples', 'tsconfig', 'tsconfig.json', 'node_modules'].includes(name)
          && !name.endsWith('.map') && !name.startsWith('tex-mml-');
      },
    });
  }
  copyDinishFont(out);
  for (const name of ['lete', 'noto']) {
    const source = path.join(__dirname, '../vendor', name);
    fs.cpSync(path.join(source, 'runtime'), path.join(out, 'vendor', 'mathjax-' + name), {
      recursive: true, filter: file => !['chtml', 'chtml.js'].includes(path.basename(file)),
    });
    // Keep notice links valid even when the host deploys only the default font.
    fs.cpSync(path.join(source, 'SOURCE.md'), path.join(out, 'vendor', name, 'SOURCE.md'));
  }
}

module.exports = {copyBlockFonts, packages};
