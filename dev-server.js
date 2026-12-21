// Zero-dependency static server. ES modules need http://, not file://.
import http from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
try { process.loadEnvFile(join(root, '.env')); } catch { console.warn('No .env found: /api routes will fail.'); }

// /api/<name> → api/<name>.js, the same handlers Vercel runs in production ("_" files are helpers, not routes)
function apiFile(url) {
  const m = /^\/api\/([a-z][a-z-]*)$/.exec(url);
  if (!m) return null;
  const file = join(root, 'api', `${m[1]}.js`);
  try { return statSync(file).isFile() ? file : null; } catch { return null; }
}
const port = Number(process.env.PORT) || 5173;
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.otf': 'font/otf',
};

http.createServer(async (req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  const api = apiFile(url);
  if (api) {
    try { await (await import(api)).default(req, res); }
    catch (err) { console.error(err); if (!res.headersSent) res.writeHead(500).end('API error'); }
    return;
  }
  if (url.startsWith('/api/')) { res.writeHead(404).end('Not found'); return; }
  // cleanUrls, as on Vercel: /admin → admin.html
  const page = url === '/' ? 'index.html' : !extname(url) ? `${url}.html` : url;
  const file = normalize(join(root, page));
  if (!file.startsWith(root) || /_previous-draft|\.env|node_modules/.test(file)) { res.writeHead(403).end('Forbidden'); return; }
  try {
    if (!statSync(file).isFile()) throw 0;
  } catch { res.writeHead(404).end('Not found'); return; }
  res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  createReadStream(file).pipe(res);
}).listen(port, () => console.log(`Carne & Gusto → http://localhost:${port}`));
