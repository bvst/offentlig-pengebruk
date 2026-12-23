// Enkel lokal filserver for site/ (kun til utvikling).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const ROT = path.resolve('site');
const TYPER = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml' };
const port = Number(process.env.PORT ?? 8080);

createServer(async (req, res) => {
  const sti = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const fil = path.join(ROT, sti.endsWith('/') ? sti + 'index.html' : sti);
  if (!fil.startsWith(ROT)) { res.writeHead(403).end(); return; }
  try {
    const innhold = await readFile(fil);
    res.writeHead(200, { 'content-type': TYPER[path.extname(fil)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(innhold);
  } catch { res.writeHead(404, { 'content-type': 'text/plain' }).end('Ikke funnet'); }
}).listen(port, () => console.log(`http://localhost:${port}`));
