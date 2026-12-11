// Service worker registration + small offline status nudges.
// Registration is skipped on non-secure contexts (plain http on a LAN address) because the browser
// would reject it anyway; localhost and https both work. Offline support is a bonus, so every
// failure here is swallowed rather than breaking the app.
import { toast } from './ui.js';

function register() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  // The SPA lives under a sub-path on some deployments, so resolve sw.js relative to the page.
  const swUrl = new URL('sw.js', document.baseURI).href;
  const scope = new URL('./', document.baseURI).href;
  navigator.serviceWorker.register(swUrl, { scope }).then((reg) => {
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      if (!w) return;
      w.addEventListener('statechange', () => {
        // Only announce an update when an older worker is already in charge; the very first
        // install needs no message.
        if (w.state === 'installed' && navigator.serviceWorker.controller) {
          toast('Versi baru tersedia. Muat ulang halaman untuk memakainya.');
        }
      });
    });
  }).catch(() => { /* offline support is optional */ });
  // Connection loss/return is surfaced by offline.js (fixed offline bar + toast), which is mounted
  // separately so it also works when the service worker itself is unavailable.
}

export function registerServiceWorker() {
  if (document.readyState === 'complete') register();
  else addEventListener('load', register, { once: true });
}
