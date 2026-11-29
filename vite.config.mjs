import { defineConfig } from 'vite';
import os from 'node:os';
import WebSocket from 'ws';
import basicSsl from '@vitejs/plugin-basic-ssl';

const NET_PORT = Number(process.env.FRAME_LOCK_NET_PORT) || 8787;
const SHUTDOWN_PATH = '/__frame-lock/shutdown';

/** Addresses of this computer: only it may stop the servers, not other devices on the Wi-Fi. */
function ownAddresses() {
  const set = new Set(['127.0.0.1', '::1']);
  for (const list of Object.values(os.networkInterfaces())) for (const a of list ?? []) set.add(a.address);
  return set;
}
const isThisMachine = (req) => ownAddresses().has((req.socket.remoteAddress ?? '').replace(/^::ffff:/, ''));

/** Ask the relay (if it's running) to exit. Resolves true once it has closed. */
function stopRelay() {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${NET_PORT}/?shutdown=1`);
    const done = (ok) => {
      clearTimeout(timer);
      resolve(ok);
    };
    const timer = setTimeout(() => {
      ws.terminate();
      done(false);
    }, 1500);
    ws.on('close', () => done(true));
    ws.on('error', () => done(false)); // not running
  });
}

/**
 * Dev-only endpoint behind the game's "stop game & close servers" option.
 *   GET  -> { local }  (may this browser stop the servers?)
 *   POST -> stops the relay, then this dev server
 */
function shutdownPlugin() {
  return {
    name: 'frame-lock-shutdown',
    configureServer(server) {
      server.middlewares.use(SHUTDOWN_PATH, (req, res) => {
        const local = isThisMachine(req);
        res.setHeader('Content-Type', 'application/json');
        if (req.method === 'GET') {
          res.end(JSON.stringify({ local }));
          return;
        }
        // same-origin requests from this computer only
        const origin = req.headers.origin;
        const sameOrigin = !origin || origin === `http://${req.headers.host}`;
        if (req.method !== 'POST' || !local || !sameOrigin || req.headers['x-frame-lock'] !== 'shutdown') {
          res.statusCode = 403;
          res.end(JSON.stringify({ ok: false }));
          return;
        }
        stopRelay().then((relay) => {
          res.end(JSON.stringify({ ok: true, relay }));
          console.log('\n  FRAME LOCK: stop requested from the game, closing servers.\n');
          setTimeout(() => server.close().finally(() => process.exit(0)), 200);
        });
      });
    },
  };
}

export default defineConfig({
  // HTTPS (self-signed): phones only allow tilt controls on secure pages.
  plugins: [basicSsl(), shutdownPlugin()],
  server: {
    // The online relay is reached through this server at /relay, so it's wss:// on the same address.
    proxy: {
      '/relay': {
        target: `ws://127.0.0.1:${NET_PORT}`,
        ws: true,
        rewrite: (p) => p.replace(/^\/relay/, '') || '/',
      },
    },
  },
});
