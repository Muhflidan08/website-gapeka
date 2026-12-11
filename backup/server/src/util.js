const likeEsc = (s) => '%' + String(s).replace(/[\\%_]/g, (m) => '\\' + m) + '%';
const int = (v, d, min, max) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : d; };
const list = (v) => (v == null || v === '' ? [] : String(v).split(',').map((x) => x.trim()).filter(Boolean));
// Strict 24-hour clock value ("07:05"). Anything else is treated as "not set" instead of an error:
// the UI may send an empty string while the user is still picking a time.
const hhmm = (v) => { const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(v || '').trim()); return m ? m[1] + ':' + m[2] : null; };
module.exports = { likeEsc, int, list, hhmm };
