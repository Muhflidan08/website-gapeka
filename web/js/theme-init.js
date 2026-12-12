// Runs before first paint. Applies the saved theme, text size and motion preference so the page
// never flashes the wrong palette or scale. Kept as a classic script (no imports) because it is
// loaded in <head> ahead of the module bundle. The values are mirrored in js/prefs.js.
(function () {
  var d = document.documentElement;
  var p = {};
  try { p = JSON.parse(localStorage.getItem('prefs') || '{}') || {}; } catch (e) { p = {}; }
  // Fall back to the legacy single-value keys written by older versions.
  var t = p.theme;
  if (t !== 'light' && t !== 'dark' && t !== 'system') {
    try { t = localStorage.getItem('theme') || 'light'; } catch (e) { t = 'light'; }
  }
  var dark = t === 'dark' || (t === 'system' && (function () { try { return matchMedia('(prefers-color-scheme: dark)').matches; } catch (e) { return false; } })());
  d.dataset.theme = dark ? 'dark' : 'light';
  d.dataset.themePref = t === 'dark' || t === 'light' || t === 'system' ? t : 'light';
  d.dataset.text = p.text === 'large' ? 'large' : 'normal';
  // "reduce" pins reduced motion. When left on "system", the stylesheet's own
  // @media(prefers-reduced-motion:reduce) block follows the OS setting, so nothing extra is needed.
  d.dataset.motion = p.motion === 'reduce' ? 'reduce' : 'system';
  d.dataset.density = p.density === 'compact' ? 'compact' : 'comfortable';
  // Keep the address-bar colour in step even when the theme is forced against the OS setting.
  // The static media-query metas in index.html follow the OS; this live one wins after it.
  try {
    var meta = document.getElementById('theme-color-live');
    if (!meta) {
      meta = document.createElement('meta');
      meta.id = 'theme-color-live';
      meta.setAttribute('name', 'theme-color');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', dark ? '#0b1424' : '#ffffff');
  } catch (e) { /* ignore */ }
  // The compact one-row mobile header depends on JS moving tools into the drawer. Mark the
  // document as JS-enabled so the no-JS fallback keeps the tools visible in a second row.
  try { d.classList.add('js'); } catch (e) { /* ignore */ }
})();
