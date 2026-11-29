import { CONFIG } from '../config';

const ROOM_KEY = 'framelock.room';

/** Any JSON message relayed between the two browsers. */
export type NetMsg = { t: string; [k: string]: unknown };
type Handler = (msg: NetMsg) => void;

/**
 * WebSocket client for online play. Slot 0 is the HOST (runs the simulation),
 * slot 1 is the GUEST (mirrors snapshots, sends inputs).
 */
class Net {
  online = false;
  slot = -1;
  peer = false;
  /** Round-trip time to the peer through the relay (ms). */
  rtt = 0;
  /** Artificial lag the server reports adding to each hop (ms). */
  serverLag = 0;
  status = 'offline';

  private ws?: WebSocket;
  private handlers = new Map<string, Set<Handler>>();
  private pingTimer = 0;

  get isHost() {
    return this.online && this.slot === 0;
  }
  get isGuest() {
    return this.online && this.slot === 1;
  }
  /** One-way latency estimate. */
  get latency() {
    return this.rtt / 2;
  }

  serverUrl(): string {
    const params = new URLSearchParams(location.search);
    const explicit = params.get('server');
    if (explicit) return explicit;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    // the dev server proxies /relay to the relay (so it works on https pages, which phones need)
    if (location.host) return `${proto}://${location.host}/relay`;
    return `ws://localhost:${CONFIG.NET_PORT}`;
  }

  /** Room: from ?room= in the link, else the last one chosen in the lobby (the installed app has no address bar). */
  roomId(): string {
    const fromUrl = new URLSearchParams(location.search).get('room');
    if (fromUrl) return fromUrl;
    try {
      return localStorage.getItem(ROOM_KEY) || 'default';
    } catch {
      return 'default';
    }
  }

  /** Change room (letters, digits, - and _), remember it, and reconnect. Returns the cleaned name. */
  setRoom(name: string): string {
    const clean = name.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24) || 'default';
    try {
      localStorage.setItem(ROOM_KEY, clean);
    } catch {
      /* not remembered */
    }
    const url = new URL(location.href);
    url.searchParams.set('room', clean);
    history.replaceState(null, '', url);
    this.connect();
    return clean;
  }

  connect() {
    this.disconnect();
    this.status = 'connecting…';
    const url = `${this.serverUrl()}/?room=${encodeURIComponent(this.roomId())}`;
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.status = 'bad server url';
      return;
    }
    this.ws = ws;
    ws.onmessage = (ev) => {
      let msg: NetMsg;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      this.handle(msg);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.online = false;
      this.peer = false;
      this.status = 'disconnected';
      window.clearInterval(this.pingTimer);
      this.emit({ t: 'closed' });
    };
    ws.onerror = () => {
      this.status = `can't reach ${this.serverUrl()} (run: npm run server)`;
    };
  }

  disconnect() {
    window.clearInterval(this.pingTimer);
    const ws = this.ws;
    this.ws = undefined;
    ws?.close();
    this.online = false;
    this.peer = false;
    this.slot = -1;
    this.status = 'offline';
  }

  send<T extends { t: string }>(msg: T) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  on(type: string, h: Handler): () => void {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type)!.add(h);
    return () => this.handlers.get(type)?.delete(h);
  }

  private emit(msg: NetMsg) {
    for (const h of [...(this.handlers.get(msg.t) ?? [])]) h(msg);
  }

  private handle(msg: NetMsg) {
    switch (msg.t) {
      case 'welcome':
        this.online = true;
        this.slot = Number(msg.slot);
        this.serverLag = Number(msg.lag) || 0;
        this.status = `connected as PLAYER ${this.slot + 1}`;
        window.clearInterval(this.pingTimer);
        this.pingTimer = window.setInterval(() => this.send({ t: 'ping', ts: performance.now() }), CONFIG.PING_INTERVAL_MS);
        break;
      case 'full':
        this.status = 'room is full';
        break;
      case 'peer':
        this.peer = !!msg.connected;
        break;
      case 'ping':
        this.send({ t: 'pong', ts: msg.ts });
        return;
      case 'pong':
        this.rtt = Math.max(0, performance.now() - Number(msg.ts));
        return;
    }
    this.emit(msg);
  }
}

export const net = new Net();
