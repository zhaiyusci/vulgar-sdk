// SPDX-License-Identifier: GPL-3.0-or-later
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {once} = require('node:events');
const {randomInt} = require('node:crypto');

const root = path.resolve(__dirname, '..');
const assets = path.join(root, 'dist', 'assets');
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

function resolveRequest(url) {
  const pathname = decodeURIComponent(url.split('?', 1)[0]);
  if (pathname === '/' || pathname === '/index.html' || pathname === '/examples/index.html') {
    return path.join(root, 'examples', 'index.html');
  }
  if (pathname === '/document.html' || pathname === '/examples/document.html') return path.join(root, 'examples', 'document.html');
  if (pathname === '/output.js') return path.join(root, 'examples', 'output.js');
  if (pathname === '/client/index.js') return path.join(root, 'client', 'index.js');
  if (!pathname.startsWith('/assets/') || /[\\:\0]/.test(pathname) || pathname.split('/').includes('..')) return;
  const file = fs.realpathSync(path.join(assets, pathname.slice('/assets/'.length)));
  if (file.startsWith(fs.realpathSync(assets) + path.sep) && fs.statSync(file).isFile()) return file;
}

function createDemoServer() {
  const server = http.createServer((request, response) => {
    const {port} = server.address();
    if (!['127.0.0.1:' + port, 'localhost:' + port].includes(request.headers.host)) {
      response.writeHead(403).end();
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, {Allow: 'GET, HEAD'}).end();
      return;
    }
    let file;
    try {
      file = resolveRequest(request.url);
    } catch {
      response.writeHead(404).end();
      return;
    }
    if (!file) {
      response.writeHead(404).end();
      return;
    }
    response.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'no-store');
    if (request.method === 'HEAD') {
      response.end();
      return;
    }
    const stream = fs.createReadStream(file);
    stream.on('error', () => {
      if (response.headersSent) response.destroy();
      else response.writeHead(404).end();
    });
    stream.pipe(response);
  });
  return server;
}

// On Windows a system-assigned port can be blocked by the browser (e.g.
// 6666). Bind directly in the dynamic range, retrying occupied ports.
async function startDemoServer(port = 0) {
  const server = createDemoServer();
  for (let attempt = 1; ; attempt++) {
    try {
      await once(server.listen(port || randomInt(49152, 65536), '127.0.0.1'), 'listening');
      return server;
    } catch (error) {
      if (port || attempt >= 16 || !['EADDRINUSE','EACCES'].includes(error.code)) throw error;
    }
  }
}

if (require.main === module) {
  const port = Number(process.env.PORT ?? 4173);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Invalid PORT.');
  if (!fs.existsSync(path.join(assets, 'document.html'))) throw Error('Run npm run build first.');
  startDemoServer(port).then(server => {
    console.log('Vulgar SDK demo at http://127.0.0.1:' + server.address().port + '/');
  });
}

module.exports = {createDemoServer, startDemoServer};
