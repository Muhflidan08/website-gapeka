const likeEsc = (s) => '%' + String(s).replace(/[\\%_]/g, (m) => '\\' + m) + '%';
const int = (v, d, min, max) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : d; };
const list = (v) => (v == null || v === '' ? [] : String(v).split(',').map((x) => x.trim()).filter(Boolean));
module.exports = { likeEsc, int, list };
