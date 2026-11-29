/**
 * Minimal DOM keyboard bus (we don't use Phaser's keyboard plugin: it can
 * re-dispatch queued events when several keys land in one frame).
 */
type Handler = (e: KeyboardEvent) => void;

const handlers = new Set<Handler>();
const down = new Set<string>();
/** Keys pressed since they were last consumed (so sub-frame taps aren't lost). */
const tapped = new Set<string>();
const PREVENT = new Set(['Space', 'Backspace', 'Tab', 'F1', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

window.addEventListener('keydown', (e) => {
  if (PREVENT.has(e.code)) e.preventDefault();
  down.add(e.code);
  if (!e.repeat) tapped.add(e.code);
  for (const h of [...handlers]) h(e);
});
window.addEventListener('keyup', (e) => down.delete(e.code));
window.addEventListener('blur', () => down.clear());

/** Subscribe to keydown. Returns an unsubscribe function. */
export function onKeyDown(h: Handler): () => void {
  handlers.add(h);
  return () => handlers.delete(h);
}

/** Was any of these keys pressed since the last call? Consumes the taps. */
export function consumeTap(...codes: string[]): boolean {
  let hit = false;
  for (const c of codes) if (tapped.delete(c)) hit = true;
  return hit;
}

/** Is any of these keys currently held? */
export function isDown(...codes: string[]): boolean {
  return codes.some((c) => down.has(c));
}
