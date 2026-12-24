// SPDX-License-Identifier: GPL-3.0-or-later
// Compile continuous outlines from the same MathJax fonts shipped by the SDK.
// Resolve optional delimiter tables, such as double brackets, locally.
require('@mathjax/src/cjs/util/asyncLoad/node.js');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {packages} = require('./block-fonts.cjs');
const {dinishComponent} = require('./dinish-font.cjs');

function loadFont(name) {
  if (!['lete', 'noto', 'dinish'].includes(name)) {
    const [Font] = Object.values(require('@mathjax/mathjax-' + name + '-font/cjs/svg.js'));
    return new Font();
  }
  const output = {
    common: {FontData: require('@mathjax/src/cjs/output/common/FontData.js')},
    svg: {FontData: require('@mathjax/src/cjs/output/svg/FontData.js')},
  };
  const filename = path.join(__dirname, '../vendor', name, 'runtime/svg.js');
  const source = name === 'dinish' ? dinishComponent('svg') : fs.readFileSync(filename, 'utf8');
  vm.runInNewContext(source, {MathJax: {_: {output}}, structuredClone}, {filename});
  const [Font] = Object.values(output.fonts['mathjax-' + name].svg_ts);
  return new Font();
}

// MathJax omits the initial M and final Z. Expand implicit lines, preserving
// the quadratic and cubic control points when reversing an edge.
function outline(data) {
  const tokens = data.match(/[A-Za-z]|-?[\d.]+/g);
  const point = () => [Number(tokens.shift()), Number(tokens.shift())];
  const start = point(), edges = [];
  let from = start, command = 'L';
  while (tokens.length) {
    if (/^[A-Za-z]$/.test(tokens[0])) command = tokens.shift();
    const controls = command === 'C' ? [point(), point()] : command === 'Q' ? [point()] : [];
    let to;
    switch (command) {
      case 'Q': case 'C': case 'L': to = point(); break;
      case 'H': to = [Number(tokens.shift()), from[1]]; break;
      case 'V': to = [from[0], Number(tokens.shift())]; break;
      default: throw Error('Unexpected font path command: ' + command);
    }
    edges.push([from, ...controls, to]);
    from = to;
  }
  if (from[0] !== start[0] || from[1] !== start[1]) edges.push([from, start]);
  return edges;
}

function relative(edges) {
  const command = {1: 'l', 2: 'q', 3: 'c'};
  return edges.map(([a, ...points]) => command[points.length] +
    points.map(b => (b[0] - a[0]) + ' ' + (a[1] - b[1])).join(' ')).join('');
}

function radical([h, d, , {p}], tall) {
  const top = Math.round(h * 1000), bottom = -Math.round(d * 1000);
  // Cross only the rising stroke, below the round cap or built-in bar.
  // For a stretchy radical the bottom glyph already has a vertical stem.
  const cut = top - (tall ? 40 : 120);
  const edges = outline(p);
  const below = point => point[1] < cut;
  const crossing = edge => below(edge[0]) !== below(edge.at(-1));
  if (edges.filter(crossing).length !== 2) throw Error('Unexpected radical contour: ' + p);
  const first = edges.findIndex(edge => crossing(edge) && below(edge.at(-1)));
  const body = edges.slice(first).concat(edges.slice(0, first));
  body.length = 1 + body.findIndex(edge => crossing(edge) && below(edge[0]));
  // Trace down the right edge, around the original hook, back up the left.
  if (body[0][0][0] < body.at(-1).at(-1)[0]) {
    body.reverse().forEach(edge => edge.reverse());
  }
  const down = body.shift(), up = body.pop();
  const slope = edge => (edge.at(-1)[0] - edge[0][0]) / (edge.at(-1)[1] - edge[0][1]);
  const atTop = edge => edge[0][0] + (top - edge[0][1]) * slope(edge);
  const left = tall ? up[0][0] : atTop(up);
  const right = tall ? down.at(-1)[0] : atTop(down);
  // Extend the stroke to a miter. The perpendicular distance from the
  // outside corner to the inside edge is also the thickness of the bar.
  const dx = tall ? 0 : slope(down);
  const weight = (right - left) / Math.hypot(1, dx);
  const inner = right - weight * dx;
  if (!(weight > 0 && weight < 120 && inner > left)) throw Error('Invalid radical stroke: ' + p);
  // Relative commands let a tall root grow by moving the whole hook down.
  // Its two stem edges and the rule remain part of this same closed path.
  const [x, y] = down.at(-1);
  const hook = relative(body);
  const round = n => Number(n.toFixed(3));
  return {left: round(left), weight: round(weight), inner: round(inner), x, rise: y - bottom, hook};
}

// Cut the closures off the connecting ends of a font piece. Retain the
// curved caps and the cusp of a brace. The remaining straight stems will
// be drawn once, all the way between the endpoints of the retained curves.
function openPiece([h, d, , {p}], anchor) {
  const top = Math.round(1000 * h), height = top + Math.round(1000 * d);
  // Some fonts round the ends of otherwise straight connectors. Find
  // these small terminal edges in the outermost 0.1em of each piece.
  const band = Math.min(100, height / 5);
  function side([, y]) {
    if (anchor > 0 && y >= top - band) return 'above';
    if (anchor < 1 && y <= top - height + band) return 'below';
  }
  const closure = edge => side(edge[0]) && side(edge[0]) === side(edge.at(-1));
  const straight = edge => edge.every(([x]) => x === edge[0][0]) ||
    (Math.abs(edge[0][1] - edge.at(-1)[1]) > 100 && edge.every(([x]) => Math.abs(x - edge[0][0]) <= 6));
  const runs = [];
  for (const data of p.split(/Z?M/)) {
    const edges = outline(data);
    const cut = edges.findIndex(closure);
    if (cut < 0) throw Error('Missing delimiter connector: ' + data);
    let run = [];
    for (const edge of edges.slice(cut + 1).concat(edges.slice(0, cut + 1))) {
      if (!closure(edge)) {
        run.push(edge);
      } else if (run.length) {
        const ends = [side(run[0][0]), side(run.at(-1).at(-1))];
        while (run.length > 1 && straight(run[0])) run.shift();
        while (run.length > 1 && straight(run.at(-1))) run.pop();
        const points = [run[0][0], run.at(-1).at(-1)];
        const ports = points.map(([x, y], i) => ({x, y: top - height * anchor - y, anchor, side: ends[i]}));
        runs.push({edges: run, ports});
        run = [];
      }
    }
  }
  return runs;
}

function fence([top, extender, bottom, middle]) {
  // A port's y is relative to the top (0), axis (0.5) or bottom (1).
  // Floors and ceilings have one flat end, vertical bars have two.
  const pieces = [openPiece(top || extender, 0)];
  if (middle) pieces.push(openPiece(middle, 0.5));
  pieces.push(openPiece(bottom || extender, 1));
  const ends = (piece, side) => piece.flatMap(run => run.ports)
    .filter(port => port.side === side).sort((a, b) => a.x - b.x);
  // Match adjacent edges left to right. This also preserves the counters
  // in double brackets and the separate strokes of double vertical bars.
  let min = 0;
  const links = new Map();
  for (let i = 1; i < pieces.length; i++) {
    const upper = ends(pieces[i - 1], 'below'), lower = ends(pieces[i], 'above');
    if (!upper.length || upper.length !== lower.length) throw Error('Unmatched delimiter endpoints');
    upper.forEach((a, j) => {
      const b = lower[j];
      if (Math.abs(a.x - b.x) > 10) throw Error('Misaligned delimiter stems');
      min = Math.max(min, (a.y - b.y) / (b.anchor - a.anchor));
      links.set(a, b);
      links.set(b, a);
    });
  }
  // Trace each closed contour now, so typesetting only has to substitute
  // the target height into the few absolute endpoints between curves.
  const runs = new Map(), contours = [];
  for (const run of pieces.flat()) for (const port of run.ports) runs.set(port, run);
  while (runs.size) {
    const first = runs.keys().next().value, parts = [];
    let port = first;
    do {
      const {ports: [a, b], edges} = runs.get(port);
      runs.delete(a);
      runs.delete(b);
      if (port === b) edges.reverse().forEach(edge => edge.reverse());
      const {x, anchor, y} = port;
      parts.push({x, anchor, y, curve: relative(edges)});
      port = links.get(port === a ? b : a);
    } while (port !== first);
    contours.push(parts);
  }
  return {min, contours};
}

function mathOutlines() {
  const result = {};
  const code = 0x221a;
  for (const name of ['newcm', 'stix2', ...packages.map(([, id]) => id.slice(8)), 'lete', 'noto', 'dinish']) {
    const font = loadFont(name), delim = font.getDelimiter(code);
    const sizes = delim.sizes.map((_, i) =>
      radical(font.getChar(font.getSizeVariant(code, i), delim.schar?.[i] || code), false));
    const tall = radical(font.getChar(font.getStretchVariant(code, 2), delim.stretch[2]), true);
    const fences = {};
    for (const char of '()[]{}⌊⌋⌈⌉|‖∣∥⟦⟧⎰⎱⦃⦄⟮⟯') {
      const c = char.codePointAt(0), parts = font.getDelimiter(c)?.stretch;
      if (!parts) continue;
      try {
        fences[char] = fence(parts.map((part, i) => part && font.getChar(font.getStretchVariant(c, i), part)));
      } catch (error) {
        throw Error('Cannot trace ' + name + ' ' + char, {cause: error});
      }
    }
    result['mathjax-' + name] = {sizes, tall, fences};
  }
  return result;
}

module.exports = {loadFont, mathOutlines};
