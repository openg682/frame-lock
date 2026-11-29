/**
 * "Stop game & close servers": talks to the dev-server endpoint in
 * vite.config.mjs, which stops the relay and then itself. Only offered when
 * running under `npm run dev` on the computer that runs the servers.
 */
const PATH = '/__frame-lock/shutdown';

export async function canStopServers(): Promise<boolean> {
  if (!import.meta.env.DEV) return false;
  try {
    const r = await fetch(PATH);
    if (!r.ok) return false;
    const j = (await r.json()) as { local?: unknown };
    return j.local === true;
  } catch {
    return false;
  }
}

export async function stopServers(): Promise<boolean> {
  try {
    const r = await fetch(PATH, { method: 'POST', headers: { 'x-frame-lock': 'shutdown' } });
    return r.ok;
  } catch {
    return false;
  }
}
