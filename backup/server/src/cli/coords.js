// Usage:
//   node src/cli/coords.js --primary hubnet.json [--primary-label "HUBNET Kemenhub (dataset 424)"] \
//        [--compare big.json --compare-label "BIG RBI layer 430"] [--apply] [--out dir]
// Dry-run by default: reads the sources, matches them to the stations already in the database and writes a report.
// Nothing is changed in the database unless --apply is given (a backup of the database is made first).
const fs = require('fs'), path = require('path');
const C = require('../coords'), { open, DB_PATH } = require('../db');
const args = process.argv.slice(2), get = (k) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : null; }, all = (k) => args.flatMap((a, i) => (a === '--' + k ? [args[i + 1]] : []));
(async () => {
  const primary = get('primary'); if (!primary) { console.error('Usage: node src/cli/coords.js --primary <file> [--compare <file>] [--apply] [--out dir]'); process.exit(1); }
  const sources = [await C.parseSource(fs.readFileSync(primary), path.basename(primary), get('primary-label') || 'HUBNET Kemenhub (dataset 424)')]; sources[0].role = 'primary';
  const cmp = all('compare'), lab = all('compare-label'); for (let i = 0; i < cmp.length; i++) { const s = await C.parseSource(fs.readFileSync(cmp[i]), path.basename(cmp[i]), lab[i] || 'Pembanding ' + (i + 1)); s.role = 'compare'; sources.push(s); }
  const db = open(false), p = C.plan(db, sources), data = C.reportData(p);
  const out = get('out') || path.join(path.dirname(DB_PATH), 'coords-report-' + new Date().toISOString().replace(/[:.]/g, '-')); fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'laporan.md'), C.reportMarkdown(data)); fs.writeFileSync(path.join(out, 'ringkasan.json'), JSON.stringify(data.summary, null, 2));
  for (const k of Object.keys(C.REPORT_COLS)) fs.writeFileSync(path.join(out, k + '.csv'), C.reportCsv(data, k));
  console.log(C.reportMarkdown(data).split('\n').slice(0, 14).join('\n')); console.log('\nLaporan lengkap:', out);
  if (!args.includes('--apply')) { console.log('\nDRY-RUN: database tidak diubah. Tambahkan --apply untuk menulis koordinat otomatis.'); return; }
  const bdir = path.join(path.dirname(DB_PATH), 'backups'); fs.mkdirSync(bdir, { recursive: true }); const bname = 'gapeka-before-coords-' + new Date().toISOString().replace(/[:.]/g, '-') + '.db'; await db.backup(path.join(bdir, bname));
  const r = C.apply(db, p, null, { sources, backup: bname }); console.log(`\nDITERAPKAN: ${r.applied} koordinat ditulis (run #${r.runId}). Cadangan: ${bname}`);
})().catch((e) => { console.error('GAGAL:', e.message); process.exit(1); });
