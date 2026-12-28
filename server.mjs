// Serves only the files listed here, only to this computer.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
const files = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/gestures.js': ['gestures.js', 'text/javascript'],
  '/panel.js': ['panel.js', 'text/javascript'],
  '/looper.js': ['looper.js', 'text/javascript'],
  '/visuals.js': ['visuals.js', 'text/javascript'],
  '/guitar.js': ['guitar.js', 'text/javascript'],
  '/voice.js': ['voice.js', 'text/javascript'],
  '/mic-worklet.js': ['mic-worklet.js', 'text/javascript'],
  '/tutorial.js': ['tutorial.js', 'text/javascript'],
  '/show.js': ['show.js', 'text/javascript'],
  '/audio.js': ['audio.js', 'text/javascript'],
};
const port = 5178;
createServer(async (req, res) => {
  const f = files[req.url.split('?')[0]];
  if (!f) return res.writeHead(404).end('Not found');
  try {
    const body = await readFile(new URL(f[0], import.meta.url));
    res.writeHead(200, { 'Content-Type': f[1] + '; charset=utf-8', 'Cache-Control': 'no-store' }).end(body);
  } catch { res.writeHead(500).end('Could not read file'); }
}).listen(port, '127.0.0.1', () => console.log(`Hand Music: http://localhost:${port}`));
