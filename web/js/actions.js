// Shared page-header pieces.
//
// `headerActions` keeps a page header to one line on phones. The two primary actions stay visible and
// the rest move into a "⋯" dropdown; desktop and tablet keep the full row exactly as before.
// The buttons are never rebuilt — the same nodes are re-parented when the breakpoint changes, so
// their listeners, aria state and pending work survive.
import { h } from './ui.js';
import { icon } from './icons.js';

export function headerActions(primary, more) {
  const extra = h('div', { class: 'row ha-extra' }, more);
  const menu = h('div', { class: 'user-menu ha-menu', role: 'group', 'aria-label': 'Aksi lainnya' });
  const dd = h('details', { class: 'more ha-more' },
    h('summary', { 'aria-label': 'Aksi lainnya', title: 'Aksi lainnya' }, icon('more', { size: 18 })),
    menu);
  const wrap = h('div', { class: 'ha-more-wrap' }, dd);
  const row = h('div', { class: 'row no-print ha-row' },
    h('div', { class: 'row ha-main' }, primary),
    extra,
    wrap);
  // A click on any item closes the menu (same rule as the post "⋯" menu).
  menu.addEventListener('click', () => { dd.open = false; });
  // Phones: the extra buttons live inside the dropdown. Wider: they sit back in the header row.
  const mq = matchMedia('(max-width:767px)');
  const sync = () => {
    if (mq.matches) { menu.append(extra); extra.className = 'ha-extra-list'; wrap.hidden = false; }
    else { row.insertBefore(extra, wrap); extra.className = 'row ha-extra'; wrap.hidden = true; dd.open = false; }
  };
  sync();
  mq.addEventListener('change', sync);
  return row;
}

// Only one open <details> popover at a time, and a click outside closes it. The app shell already
// does this for the post/DM "⋯" menus (app.js); header actions reuse the same `details.more` class,
// so they are covered without a second document-level listener.
