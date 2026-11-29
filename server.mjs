import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handler } from './backend/index.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dist');
const port = Number(process.env.PORT || 8080);
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.webp': 'image/webp'
};

const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url || '/', 'http://localhost').pathname;
  if (pathname.startsWith('/api/')) return handler(req, res);
  try {
    const decoded = decodeURIComponent(pathname);
    let filePath = path.resolve(root, decoded === '/' ? 'index.html' : `.${decoded}`);
    if (!filePath.startsWith(root + path.sep) && filePath !== path.join(root, 'index.html')) {
      filePath = path.join(root, 'index.html');
    }
    try { if (!(await stat(filePath)).isFile()) throw new Error('not_file'); }
    catch { filePath = path.join(root, 'index.html'); }
    const data = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': types[path.extname(filePath)] || 'application/octet-stream',
      'Cache-Control': path.basename(filePath) === 'index.html' ? 'no-cache' : 'public, max-age=31536000, immutable'
    });
    res.end(data);
  } catch (error) {
    console.error('Static Admin frontend error:', error);
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Admin frontend error');
  }
});

server.listen(port, '0.0.0.0', () => console.log(`Alpha Mate Admin frontend + API listening on ${port}`));
