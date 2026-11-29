/**
 * Installing FRAME LOCK as an app (a PWA): fullscreen, no address bar, and on
 * Android locked to landscape. Chrome/Edge/Android offer a real install
 * prompt; iPhone/iPad have no prompt, so we show the Share → Add to Home
 * Screen steps instead.
 */
interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((f) => f());

const IS_IOS =
  typeof navigator !== 'undefined' &&
  (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // we show our own button instead of the browser's mini-bar
    deferred = e as InstallPrompt;
    changed();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    changed();
  });
}

/** Running as an installed app (not in a browser tab)? */
export function isInstalled(): boolean {
  return (
    matchMedia('(display-mode: fullscreen)').matches ||
    matchMedia('(display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export const install = {
  /** The browser will show an install dialog. */
  get canPrompt(): boolean {
    return !!deferred && !isInstalled();
  },
  /** iPhone/iPad in a browser: explain Add to Home Screen. */
  get needsIosSteps(): boolean {
    return IS_IOS && !isInstalled();
  },
  get available(): boolean {
    return this.canPrompt || this.needsIosSteps;
  },
  /** Show the browser's install dialog. Resolves true if accepted. */
  async prompt(): Promise<boolean> {
    if (!deferred) return false;
    const d = deferred;
    deferred = null;
    await d.prompt();
    const { outcome } = await d.userChoice;
    changed();
    return outcome === 'accepted';
  },
  onChange(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

/** Production only: the dev server's self-signed certificate can't host a service worker. */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* not installable here; the game still works */
    });
  });
}
