// FRAME LOCK server: serves the built game (dist/) and runs the online relay,
// which pairs two browsers in a room and relays their messages. The host
// (slot 0) runs the simulation; the server never inspects game state.
//
//   npm run build && node server/server.mjs [--port=8787] [--lag=0]
//
// One port does both, so a single web service (e.g. Render) hosts everything:
// the page at /, the relay as a WebSocket on the same address (the game uses /relay).
// In development, `npm run dev` serves the page and proxies /relay here.
//
// --lag adds artificial one-way latency (ms) to every relayed message, so you
// can demo "real network latency on top of the designed delay" on one machine.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const arg = (name, def) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? Number(hit.split('=')[1]) : def;
};
const PORT = arg('port', Number(process.env.PORT) || 8787);
const LAG = arg('lag', Number(process.env.LAG) || 0);

/** The in-game "stop servers" option: only for a server running on your own computer. */
const ALLOW_SHUTDOWN = !process.env.RENDER && process.env.NODE_ENV !== 'production';

// ---- static files (the built game)
const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};
/** Files that must always be re-checked (the page, the app manifest, the service worker). */
const NO_CACHE = new Set(['.html', '.webmanifest']);

function serveStatic(req, res) {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  if (pathname === '/healthz') {
    res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
    return;
  }
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  let file = path.join(DIST, rel);
  if (file !== DIST && !file.startsWith(DIST + path.sep)) {
    res.writeHead(403).end();
    return;
  }
  fs.stat(file, (err, st) => {
    if (err || st.isDirectory()) file = path.join(DIST, 'index.html');
    fs.readFile(file, (e, data) => {
      if (e) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('FRAME LOCK: the game is not built yet (npm run build).');
        return;
      }
      const isHtml = NO_CACHE.has(path.extname(file)) || path.basename(file) === 'sw.js';
      res.writeHead(200, {
        'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
        // hashed assets never change; the page itself is always re-checked
        'cache-control': isHtml ? 'no-cache' : 'public, max-age=31536000, immutable',
        'x-content-type-options': 'nosniff',
      });
      res.end(data);
    });
  });
}

/** room id -> [slot0, slot1] */
const rooms = new Map();
const server = http.createServer(serveStatic);
const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 });

const send = (ws, msg) => {
  if (ws && ws.readyState === ws.OPEN) ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
};

wss.on('connection', (ws, req) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  // Stop request from the dev server on this computer (the game's "close servers" option).
  // Browsers always send an Origin header, so web pages can't trigger this directly.
  if (url.searchParams.has('shutdown')) {
    const addr = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
    if (ALLOW_SHUTDOWN && (addr === '127.0.0.1' || addr === '::1') && !req.headers.origin) {
      console.log('stop requested from the game, closing relay');
      for (const c of wss.clients) c.close();
      wss.close();
      setTimeout(() => process.exit(0), 100);
    } else {
      ws.close();
    }
    return;
  }
  const room = (url.searchParams.get('room') || 'default').slice(0, 32);
  if (!rooms.has(room)) rooms.set(room, [null, null]);
  const slots = rooms.get(room);
  const slot = slots[0] === null ? 0 : slots[1] === null ? 1 : -1;
  if (slot < 0) {
    send(ws, { t: 'full' });
    ws.close();
    return;
  }
  slots[slot] = ws;
  const other = () => slots[1 - slot];
  send(ws, { t: 'welcome', slot, room, lag: LAG });
  send(ws, { t: 'peer', connected: !!other() });
  send(other(), { t: 'peer', connected: true });
  console.log(`[${room}] slot ${slot} joined`);

  ws.on('message', (data) => {
    const text = data.toString();
    if (text.length > 64 * 1024) return; // ignore oversized messages
    if (LAG > 0) setTimeout(() => send(other(), text), LAG);
    else send(other(), text);
  });

  ws.on('close', () => {
    if (slots[slot] === ws) slots[slot] = null;
    send(other(), { t: 'peer', connected: false });
    if (!slots[0] && !slots[1]) rooms.delete(room);
    console.log(`[${room}] slot ${slot} left`);
  });
});

server.listen(PORT, () => {
  console.log(`FRAME LOCK relay on ws://0.0.0.0:${PORT}${LAG ? `  (+${LAG}ms lag)` : ''}`);
  console.log(`FRAME LOCK game on http://0.0.0.0:${PORT}  (${fs.existsSync(DIST) ? 'serving dist/' : 'dist/ not built yet'})`);
});
