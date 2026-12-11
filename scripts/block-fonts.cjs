// SPDX-License-Identifier: GPL-3.0-or-later
const fs = require('node:fs');
const path = require('node:path');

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
        // Include the CHTML/SVG loaders, dynamic ranges, WOFF2 and license files.
        const name = path.basename(file);
        return !['cjs', 'mjs', 'def', 'examples', 'tsconfig', 'tsconfig.json', 'node_modules'].includes(name)
          && !name.endsWith('.map') && !name.startsWith('tex-mml-');
      },
    });
  }
  fs.cpSync(path.join(__dirname, '../vendor/lete/runtime'), path.join(out, 'vendor/mathjax-lete'),
    {recursive: true});
}

module.exports = {copyBlockFonts, packages};
