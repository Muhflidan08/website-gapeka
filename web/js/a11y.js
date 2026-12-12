// Small accessibility helpers (Sesi 13). The rules themselves are pure so Node can check them; the
// apply half only touches DOM that is already rendered.
//
// Why this file exists: the app draws a lot of typographic shorthand — times like "08:15+1" for a
// departure on the next day, routes like "GMR → SLO", and stand-in avatars. A screen reader reads
// "+1" as "plus one" with no hint that it means "the next day". Rather than change the visible
// design, the helpers below provide a spoken alternative and keep focus/announcements correct.

// "08:15+1" means the train crosses midnight: the time is on the following day. Readers of the
// written page infer this from the small "+1"; screen readers need the word.
export function spokenTime(t, day) {
  if (!t) return 'jam tidak tercantum';
  const d = Number(day) || 0;
  return d > 0 ? t + ' hari berikutnya' : t;
}

// The spoken suffix alone, for markup that already prints the clock text: " hari berikutnya".
export const dayWord = (day) => (Number(day) > 0 ? ' hari berikutnya' : '');

// ---- DOM half: focus + announcements --------------------------------------

// Move focus into <main> after an in-app navigation. Keyboard and switch users then continue from
// the top of the new page instead of the previous link. A heading is focused so the screen reader
// also announces the page title; `preventScroll` leaves the existing scroll-to-top behaviour intact.
export function focusMain(main) {
  if (!main) return;
  const target = main.querySelector('h1') || main;
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  try { target.focus({ preventScroll: true }); } catch { try { target.focus(); } catch { /* ignore */ } }
}

// Write a message into a persistent polite live region so it is spoken without moving the layout.
// The text is cleared first so repeating the same message still triggers a fresh announcement.
export function announce(msg, id = 'live-status') {
  try {
    let host = document.getElementById(id);
    if (!host) {
      host = document.createElement('div');
      host.id = id;
      host.className = 'sr-only';
      host.setAttribute('role', 'status');
      host.setAttribute('aria-live', 'polite');
      host.setAttribute('aria-atomic', 'true');
      document.body.append(host);
    }
    host.textContent = '';
    setTimeout(() => { try { host.textContent = String(msg || ''); } catch { /* ignore */ } }, 30);
  } catch { /* ignore */ }
}

// Results summary for a list update ("1.234 perjalanan ditemukan", "Halaman 2 dari 5").
export const announceResults = (label) => announce(label, 'results-live');

// Roving Tab / arrow-key navigation for a tab strip. The strip is a single Tab stop: only the
// selected tab is focusable, Arrow keys move the selection, Home/End jump to the ends. `onPick`
// receives the tab key (`data-k`) so the caller re-renders the panel. Existing `onclick` handlers
// keep working, so a view only needs to add `tabindex="-1"` to its buttons and call this once.
export function tabKeys(host, onPick) {
  const btns = [...host.querySelectorAll('button[role=tab]')];
  if (!btns.length) return;
  const mark = () => {
    const cur = btns.find((b) => b.getAttribute('aria-selected') === 'true') || btns[0];
    btns.forEach((b) => { b.tabIndex = b === cur ? 0 : -1; });
  };
  const go = (i) => {
    const t = btns[(i + btns.length) % btns.length];
    t.focus();
    if (onPick) onPick(t.dataset.k);
    else t.click();
  };
  btns.forEach((b, i) => b.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); go(i + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(i - 1); }
    else if (e.key === 'Home') { e.preventDefault(); go(0); }
    else if (e.key === 'End') { e.preventDefault(); go(btns.length - 1); }
  }));
  // Keep the roving index correct after the view re-marks aria-selected.
  new MutationObserver(mark).observe(host, { subtree: true, attributes: true, attributeFilter: ['aria-selected'] });
  mark();
}
