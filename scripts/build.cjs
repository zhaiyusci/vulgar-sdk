// SPDX-License-Identifier: GPL-3.0-or-later
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {build} = require('esbuild');
const {reactDOMSelectionPlugin} = require('./react-dom-selection.cjs');
const blockFonts = require('./block-fonts.cjs');
const {mathOutlines} = require('./math-outlines.cjs');
const {writeNotices} = require('./notices.cjs');

const root = fs.realpathSync(path.resolve(__dirname, '..'));
const dist = path.join(root, 'dist');
const assets = path.join(dist, 'assets');
const modules = path.join(root, 'node_modules');

function stylesheet(input, output) {
  execFileSync(process.execPath, [
    path.join(modules, '@tailwindcss/cli/dist/index.mjs'),
    '--input', input, '--output', output, '--minify',
  ], {cwd: root, stdio: 'inherit'});
}

function copyRuntime(out, bundles) {
  const packages = [
    ['mathjax', 'mathjax'],
    ['@mathjax/mathjax-newcm-font', 'mathjax-newcm'],
    ['@mathjax/mathjax-stix2-font', 'mathjax-stix2'],
    ['@mathjax/mathjax-bboldx-font-extension', 'mathjax-bboldx'],
    ['@mathjax/mathjax-mhchem-font-extension', 'mathjax-mhchem'],
  ];
  for (const [pkg, folder] of packages) {
    const source = path.join(modules, pkg);
    fs.cpSync(source, path.join(out, 'vendor', folder), {
      recursive: true,
      dereference: true,
      filter(file) {
        const name = path.basename(file);
        if (['chtml', 'chtml.js', 'cjs', 'mjs', 'def', 'examples', 'tsconfig', 'tsconfig.json'].includes(name)) return false;
        if (name.endsWith('.map') || /^node-main|^require\.mjs$/.test(name)) return false;
        // The only combined browser components used by the four pages.
        if (path.dirname(file) === source && /^(tex|mml)-/.test(name)) {
          return name === 'tex-svg.js';
        }
        return true;
      },
    });
  }
  for (const name of ['licenses', 'LICENSE', 'THIRD_PARTY_NOTICES.md']) {
    fs.cpSync(path.join(root, name), path.join(out, name), {recursive: true});
  }
  fs.copyFileSync(path.join(modules, 'mathjax/LICENSE'), path.join(out, 'licenses/mathjax-Apache-2.0.txt'));
  blockFonts.copyBlockFonts(modules, out);
  writeNotices(out, bundles, [...blockFonts.packages.map(([name]) => name), ...packages.map(([name]) => name),
    'tailwindcss', 'tailwind-scrollbar-hide', 'tw-animate-css']);
  const formulaStyles = ['standalone-math-editor.css', 'math-interaction.css', 'color-picker.css']
    .map(file => fs.readFileSync(path.join(root, 'src', file), 'utf8'));
  fs.writeFileSync(path.join(out, 'standalone-math-editor.css'), formulaStyles.join('\n'));
}

function writePages(out) {
  const documentStyle = '.document-zoom-surface{max-inline-size:calc(var(--vn-embed-width,720pt) + 80px)}' +
    '@media(max-width:850px){.document-zoom-surface{max-inline-size:calc(var(--vn-embed-width,720pt) + 48px)}}';
  const formulaStyle = '#textFlow{max-width:var(--vn-embed-width,720pt);font-size:12pt}' +
    '.formula-file-actions,.formula-file-name,.formula-language{display:none}';
  const pages = [
    ['document', 'mathjax4_editor_prototype_document_typeset.html', 'editor-ui.js', documentStyle],
    ['block', 'mathjax4_editor_prototype_document_typeset.html', 'editor-ui.js', ''],
    ['formula', 'math-editor.html', 'standalone-math-editor.js', formulaStyle],
  ];
  for (const [name, template, entry, style] of pages) {
    const html = fs.readFileSync(path.join(root, template), 'utf8')
      .replace('src="' + entry + '"', 'src="' + name + '.js"')
      .replace('<link rel="stylesheet" href="editor-ui.css">', fs.existsSync(path.join(out,name+'.css')) ? '<link rel="stylesheet" href="'+name+'.css">' : '')
      .replace('</head>', '<link rel="icon" href="data:,"><style>' + style + '</style></head>');
    if (!html.includes('src="' + name + '.js"') || !html.includes('src="vendor/mathjax/tex-svg.js"')) {
      throw Error('Missing editor or local MathJax entry in ' + template);
    }
    const page = name === 'formula' ? html.replace('<body>', '<body data-embedded-editor="formula">') : html;
    fs.writeFileSync(path.join(out, name + '.html'), page);
  }
  fs.writeFileSync(path.join(out, 'render.html'),
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Print renderer</title>' +
    (fs.existsSync(path.join(out,'render.css')) ? '<link rel="stylesheet" href="render.css">' : '') + '<link rel="stylesheet" href="plate.css">' +
    '<script type="module" src="render.js"></script></head><body></body></html>');
  fs.writeFileSync(path.join(out, 'render-svg.html'),
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Formula SVG renderer</title>' +
    '<script src="mathjax-svg-config.js"></script><script defer src="vendor/mathjax/tex-svg.js"></script>' +
    '<script type="module" src="render-svg.js"></script></head><body></body></html>');
}

async function bundle(out) {
  const shared = {
    absWorkingDir: root, outdir: out, platform: 'browser', target: 'es2022',
    bundle: true, minify: true, conditions: ['production'], metafile: true,
  };
  return Promise.all([
    build({
      ...shared,
      entryPoints: ['src/embed/block.ts', 'src/embed/document.ts', 'src/embed/formula.ts', 'src/embed/render.ts', 'src/embed/render-svg.ts'],
      format: 'esm', splitting: true, chunkNames: 'chunks/[name]-[hash]',
      define: {'process.env.NODE_ENV': '"production"'},
      alias: {path: 'path-browserify'},
      loader: {'.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl'},
      plugins: [reactDOMSelectionPlugin()],
    }),
    build({...shared, entryPoints: ['src/mathjax-config.ts'], format: 'iife'}),
    build({
      ...shared, format: 'iife',
      entryPoints: {
        'mathjax-svg-config': 'src/embed/mathjax-svg-config.ts',
      },
    }),
  ]);
}

async function main() {
  fs.mkdirSync(dist, {recursive: true});
  if (fs.realpathSync(dist) !== dist) throw Error('Expected a local dist directory.');
  const out = fs.mkdtempSync(path.join(dist, '.assets-'));
  try {
    // The print renderer imports this compiled stylesheet as a string.
    stylesheet('src/print-content.css', path.join(dist, 'print-content.css'));
    fs.writeFileSync(path.join(dist, 'math-outlines.json'), JSON.stringify(mathOutlines()));
    stylesheet('src/styles.css', path.join(out, 'plate.css'));
    const bundles = await bundle(out);
    copyRuntime(out, bundles);
    writePages(out);
    // Replace the entire generated tree, so old hashed chunks cannot leak into a release.
    if (path.dirname(assets) !== dist || path.dirname(out) !== dist) throw Error('Invalid SDK output path.');
    fs.rmSync(assets, {recursive: true, force: true});
    fs.renameSync(out, assets);
    // Keep npm pack --json stdout machine-readable.
    console.error('Built ' + assets);
  } finally {
    if (path.dirname(out) === dist) fs.rmSync(out, {recursive: true, force: true});
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
