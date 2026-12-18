import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
const port = Number(process.argv[2] ?? 8812);
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw Error('Use a port between 1024 and 65535.');
const types = {
  html: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  svg: 'image/svg+xml',
  png: 'image/png',
};
const files = new Set(
  'index.html style.css mark.svg mallow.svg charms.svg display.js icons.js panes.js desk.js editor.js score.js player.js engine.js sound.js remix.js transformer.js weights.js midi-input.js'.split(
    ' '
  )
);
createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  const item = path === '/' ? 'index.html' : path.slice(1);
  if (req.headers.host !== '127.0.0.1:' + port && req.headers.host !== 'localhost:' + port) {
    res.writeHead(403).end();
    return;
  }
  if (!files.has(item) || !['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(404).end();
    return;
  }
  try {
    const v = await readFile(new URL('./' + item, import.meta.url));
    res.writeHead(200, {
      'Content-Type': types[item.split('.').pop()],
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'GET' ? v : undefined);
  } catch {
    res.writeHead(404).end();
  }
}).listen(port, '127.0.0.1', () => console.log('Loopmallow   http://127.0.0.1:' + port + '/'));
