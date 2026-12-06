// Station coordinate integration. Pure functions (parse / validate / match) + a transactional apply().
// Principles: never invent a coordinate; match by station CODE first and verify the NAME; every automatic result is
// cross-checked (country/island bounds, neighbours along real GAPEKA routes, second source) and anything doubtful is
// stored only as a *candidate* for human review. Existing confirmed/manual coordinates are never overwritten.
const crypto = require('crypto');
const D = require('./dataops');
const { httpError } = require('./http');
const ID_BBOX = [-11.5, 6.5, 94.0, 141.5];                       // lat min,max, lon min,max (Indonesia incl. margin)
const ISLAND_BBOX = { Jawa: [-8.95, -5.70, 105.0, 114.8], Sumatera: [-6.2, 6.0, 94.8, 106.3], Sulawesi: [-7.0, 2.0, 118.5, 125.5] };
const LIMITS = { agree_m: 300, conflict_m: 500, existing_m: 200, dup_m: 300, neighbor_km: 100 };

// ---------- geo helpers
const rad = (d) => (d * Math.PI) / 180;
function haversine(a, b) { const R = 6371008.8, dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon), x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); }
function mercatorToWgs84(x, y) { const R = 6378137; return { lon: (x / R) * 180 / Math.PI, lat: (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * 180 / Math.PI }; }
function classifyCoord(lat, lon) {
  if (lat === null && lon === null) return { ok: false, issue: 'kosong' };
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { ok: false, issue: 'bukan_angka' };
  if (lat === 0 && lon === 0) return { ok: false, issue: 'nol' };
  const inB = (a, o) => a >= ID_BBOX[0] && a <= ID_BBOX[1] && o >= ID_BBOX[2] && o <= ID_BBOX[3];
  if (inB(lat, lon)) return { ok: true };
  if (inB(lon, lat)) return { ok: false, issue: 'tertukar_lat_lon' };
  return { ok: false, issue: 'luar_indonesia' };
}
const outsideIsland = (island, lat, lon) => { const b = ISLAND_BBOX[island]; return !!b && !(lat >= b[0] && lat <= b[1] && lon >= b[2] && lon <= b[3]); };

// ---------- name matching
const ALIAS = { univ: 'universitas', kb: 'kebon', 'jln': 'jalan' };
function normName(s) {
  let x = String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9 ]+/g, ' ');
  x = x.split(/\s+/).filter(Boolean).map((w) => ALIAS[w] || w).filter((w) => !['stasiun', 'sta', 'stn', 'halte', 'ka'].includes(w)).join('');
  return x;
}
function lev(a, b) { const m = a.length, n = b.length; if (!m) return n; if (!n) return m; let p = Array.from({ length: n + 1 }, (_, j) => j); for (let i = 1; i <= m; i++) { const c = [i]; for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; } return p[n]; }
function nameCompat(a, b) {
  const x = normName(a), y = normName(b); if (!x || !y) return { ok: false, sim: 0 };
  if (x === y) return { ok: true, sim: 1 };
  const sim = 1 - lev(x, y) / Math.max(x.length, y.length);
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  if (sim >= 0.85) return { ok: true, sim };
  if (s.length >= 6 && l.includes(s) && s.length / l.length >= 0.5) return { ok: true, sim: Math.max(sim, s.length / l.length) };
  return { ok: false, sim };
}
const sameWords = (a, b) => { const x = normName(a), y = normName(b); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };

// ---------- source parsing
const pick = (o, keys) => { for (const k of keys) { const v = o[k]; if (v !== undefined && v !== null && String(v).trim() !== '') return v; } return null; };
const lower = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [String(k).trim().toLowerCase(), v]));
function num(v) {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  let s = String(v).trim().replace(/\s/g, ''); if (/^-?\d+,\d+$/.test(s)) s = s.replace(',', '.');
  return /^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(s) ? Number(s) : NaN;
}
function toRecord(row, i, geo) {
  const o = lower(row);
  let lat = num(pick(o, ['lat', 'latitude', 'lintang', 'y_coord', 'y'])), lon = num(pick(o, ['lon', 'lng', 'long', 'longitude', 'bujur', 'x_coord', 'x']));
  if (geo && (lat === null || lon === null) && geo.lat !== undefined) { lat = geo.lat; lon = geo.lon; }
  const c = classifyCoord(lat, lon);
  return { i, ref: String(pick(o, ['objectid', 'fid', 'id', 'gid']) ?? ''), code: String(pick(o, ['kodkod', 'kode_stasiun', 'kode stasiun', 'kode', 'code', 'kd_sta']) ?? '').trim().toUpperCase(),
    name: String(pick(o, ['namobj', 'nama_stasiun', 'nama stasiun', 'nama', 'name', 'stasiun']) ?? '').trim(), lat, lon, ok: c.ok, issue: c.issue || null,
    daop: String(pick(o, ['daop_divre', 'daop', 'divre', 'wilsta', 'dopsta']) ?? ''), kabkot: String(pick(o, ['kabkot', 'kab_kota', 'wadmkk']) ?? ''), prov: String(pick(o, ['prov', 'provinsi', 'wadmpr']) ?? ''), status: String(pick(o, ['stat_ops', 'status_operasi']) ?? '') };
}
function recordsFromJson(j) {
  if (j && typeof j === 'object' && !Array.isArray(j) && Array.isArray(j.features)) {
    const wkid = j.spatialReference && (j.spatialReference.latestWkid || j.spatialReference.wkid);
    return j.features.map((f, i) => {
      let geo; const g = f.geometry;
      if (g && f.type === 'Feature' && Array.isArray(g.coordinates)) geo = { lon: num(g.coordinates[0]), lat: num(g.coordinates[1]) };                       // GeoJSON (always WGS84)
      else if (g && g.x !== undefined) { geo = [102100, 102113, 3857, 900913].includes(Number(wkid)) ? (() => { const r = mercatorToWgs84(g.x, g.y); return { lat: r.lat, lon: r.lon }; })() : { lon: num(g.x), lat: num(g.y) }; }   // ArcGIS JSON
      return toRecord(f.attributes || f.properties || {}, i + 1, geo);
    });
  }
  let arr = Array.isArray(j) ? j : null;
  if (!arr && j && typeof j === 'object') { for (const k of ['data', 'rows', 'records', 'result', 'results', 'items']) if (Array.isArray(j[k])) { arr = j[k]; break; } if (!arr) arr = Object.values(j).find((v) => Array.isArray(v) && v.length && typeof v[0] === 'object') || null; }
  if (!arr) throw httpError(400, 'Format JSON tidak dikenali: harus berupa daftar stasiun, FeatureCollection GeoJSON, atau hasil kueri ArcGIS (features).');
  if (!arr.every((r) => r && typeof r === 'object' && !Array.isArray(r))) throw httpError(400, 'Setiap data stasiun harus berupa objek.');
  return arr.map((r, i) => toRecord(r, i + 1, null));
}
async function parseSource(buf, filename, label) {
  const { parseFile } = require('./importer');
  const parsed = await parseFile(buf, filename);
  const records = parsed.format === 'json' ? recordsFromJson(parsed.data) : parsed.data.map((r, i) => toRecord(r, i + 1, null));
  if (!records.length) throw httpError(400, 'Berkas sumber tidak berisi data.');
  if (records.length > 20000) throw httpError(400, 'Terlalu banyak data.');
  const noKey = records.filter((r) => !r.code && !r.name).length;
  if (noKey === records.length) throw httpError(400, 'Kolom kode/nama stasiun tidak ditemukan (dicari: kodkod, namobj, atau code, name).');
  if (records.every((r) => r.issue === 'kosong')) throw httpError(400, 'Kolom koordinat tidak ditemukan atau semuanya kosong (dicari: lat/lon, latitude/longitude, atau geometri).');
  return { label, filename, format: parsed.format, sha256: crypto.createHash('sha256').update(buf).digest('hex'), records };
}

// ---------- matching
const cluster = (cands) => { const out = []; for (const c of cands) { const g = out.find((x) => haversine(x[0], c) <= LIMITS.dup_m); g ? g.push(c) : out.push([c]); } return out; };
/** stations: [{code,name,island,kab_kota,provinsi,area,in_schedules,lat,lon,coord_status}]; sources: [{label,role,records}]; neighbors: Map(code -> Set(codes)) */
function buildCoordPlan({ stations, sources, neighbors = new Map() }) {
  const primary = sources.find((s) => s.role === 'primary'); if (!primary) throw httpError(400, 'Sumber utama wajib ada.');
  const idx = sources.map((s) => { const byCode = new Map(), byName = new Map(), dupCode = new Map(); s.records.forEach((r) => { if (r.code) { if (!byCode.has(r.code)) byCode.set(r.code, []); byCode.get(r.code).push(r); } const n = normName(r.name); if (n) { if (!byName.has(n)) byName.set(n, []); byName.get(n).push(r); } }); for (const [c, l] of byCode) if (l.length > 1) dupCode.set(c, l); return { s, byCode, byName, dupCode, used: new Set() }; });
  const results = [];
  for (const st of stations) {
    const cands = []; const flags = new Set();
    for (const ix of idx) {
      const mk = (rec, method, extra = {}) => ({ source: ix.s.label, role: ix.s.role, method, rec, flags: [], ...extra });
      const byCode = ix.byCode.get(st.code) || [];
      if (byCode.length) {
        byCode.forEach((r) => ix.used.add(r));
        const good = byCode.filter((r) => nameCompat(st.name, r.name).ok);
        if (good.length) {
          const validGood = good.filter((r) => r.ok), cl = cluster(validGood);
          if (cl.length <= 1) cands.push(mk(validGood[0] || good[0], 'code', { n_dup: good.length }));
          else { cands.push(mk(cl[0][0], 'code', { ambiguous: true, alt: cl.slice(1).map((g) => g[0]) })); }
        } else byCode.forEach((r) => cands.push(mk(r, 'code', { flags: ['code_name_conflict'], name_sim: nameCompat(st.name, r.name).sim })));
      } else {
        const nm = normName(st.name), byName = nm ? (ix.byName.get(nm) || []) : [];
        if (byName.length) {
          byName.forEach((r) => ix.used.add(r));
          const cl = cluster(byName.filter((r) => r.ok)), r0 = (byName.find((r) => r.ok) || byName[0]);
          const adminOk = (st.kab_kota && sameWords(st.kab_kota, r0.kabkot)) || (st.provinsi && sameWords(st.provinsi, r0.prov));
          const fl = []; if (r0.code && r0.code !== st.code) fl.push('kode_beda_' + r0.code); if (!adminOk) fl.push('name_no_admin_validation');
          cands.push(mk(r0, 'name', { flags: fl, ambiguous: cl.length > 1 }));
        }
      }
    }
    results.push({ st, cands, flags });
  }
  // ---- decide per station (first pass: tentative coordinate = primary candidate)
  const tentative = new Map();
  for (const r of results) {
    const p = r.cands.find((c) => c.role === 'primary' && !c.flags.includes('code_name_conflict'));
    if (p && p.rec.ok && !p.ambiguous) tentative.set(r.st.code, { lat: p.rec.lat, lon: p.rec.lon });
  }
  const dupCoord = new Map(); // code -> other code at (almost) identical coordinates
  const tl = [...tentative.entries()]; for (let i = 0; i < tl.length; i++) for (let j = i + 1; j < tl.length; j++) if (Math.abs(tl[i][1].lat - tl[j][1].lat) < 0.01 && haversine(tl[i][1], tl[j][1]) <= 30) { dupCoord.set(tl[i][0], tl[j][0]); dupCoord.set(tl[j][0], tl[i][0]); }
  const out = [];
  for (const r of results) {
    const { st, cands } = r; const flags = [];
    const pc = cands.filter((c) => c.role === 'primary'), cc = cands.filter((c) => c.role !== 'primary');
    const prim = pc.find((c) => !c.flags.includes('code_name_conflict')) || null;
    const conflictOnly = !prim && pc.length > 0;
    const compValid = cc.filter((c) => !c.flags.includes('code_name_conflict') && c.rec.ok);
    let status, chosen = null, method = null;
    const existing = st.lat !== null && st.lat !== undefined && st.lon !== null && st.lon !== undefined ? { lat: st.lat, lon: st.lon } : null;
    const humanOwned = existing && (['confirmed', 'manual'].includes(st.coord_status) || !st.coord_status);
    if (!pc.length && !cc.length) status = 'not_found';
    else if (conflictOnly) { status = 'review'; flags.push('code_name_conflict'); }
    else if (!prim) { status = 'review'; flags.push('hanya_sumber_pembanding'); chosen = compValid[0] || null; method = chosen ? chosen.method : null; }
    else if (!prim.rec.ok) { status = 'invalid'; flags.push('koordinat_' + prim.rec.issue); if (compValid.length) { flags.push('pembanding_punya_koordinat_valid'); } }
    else {
      const block = [];
      if (prim.ambiguous) block.push('kandidat_ganda_berbeda');
      if (prim.method === 'name' && prim.flags.includes('name_no_admin_validation')) block.push('nama_tanpa_validasi_wilayah');
      if (outsideIsland(st.island, prim.rec.lat, prim.rec.lon)) block.push('di_luar_pulau_' + st.island);
      const nb = [...(neighbors.get(st.code) || [])].map((c) => tentative.get(c)).filter(Boolean);
      if (nb.length && Math.min(...nb.map((p) => haversine(p, prim.rec))) > LIMITS.neighbor_km * 1000) block.push('jauh_dari_stasiun_tetangga_rute');
      let agree = false;
      if (compValid.length) {
        const d = Math.min(...compValid.map((c) => haversine(c.rec, prim.rec)));
        if (d > LIMITS.conflict_m) block.push('selisih_sumber_' + Math.round(d) + 'm'); else agree = true;
        if (d > 100 && d <= LIMITS.conflict_m) flags.push('selisih_sumber_' + Math.round(d) + 'm');
      }
      if (cc.some((c) => c.flags.includes('code_name_conflict'))) flags.push('pembanding_kode_nama_beda');
      if (dupCoord.has(st.code)) flags.push('koordinat_sama_dengan_' + dupCoord.get(st.code));
      if (existing && humanOwned && haversine(existing, prim.rec) > LIMITS.existing_m) block.push('beda_dengan_koordinat_yang_ada_' + Math.round(haversine(existing, prim.rec)) + 'm');
      flags.push(...block);
      chosen = prim; method = prim.method;
      status = block.length ? 'review' : agree ? 'auto_verified' : 'auto';
    }
    if (st.coord_status === 'rejected') flags.push('ditolak_admin_sebelumnya');
    out.push({ code: st.code, name: st.name, in_schedules: !!st.in_schedules, island: st.island, area: st.area, status, method, flags, chosen: chosen ? { source: chosen.source, ref: chosen.rec.ref, src_code: chosen.rec.code, src_name: chosen.rec.name, lat: chosen.rec.lat, lon: chosen.rec.lon } : null,
      apply: (status === 'auto' || status === 'auto_verified') && !humanOwned && st.coord_status !== 'rejected', keep_existing: !!humanOwned || st.coord_status === 'rejected',
      candidates: cands.map((c) => ({ source: c.source, role: c.role, method: c.method, src_code: c.rec.code, src_name: c.rec.name, src_ref: c.rec.ref, lat: c.rec.lat, lon: c.rec.lon, issue: c.rec.issue, flags: c.flags, chosen: !!chosen && c.rec === chosen.rec })) });
  }
  const used = new Set(); idx.forEach((ix) => ix.used.forEach((r) => used.add(r)));
  const source_only = []; idx.forEach((ix) => ix.s.records.forEach((r) => { if (!used.has(r)) source_only.push({ source: ix.s.label, ref: r.ref, code: r.code, name: r.name, lat: r.lat, lon: r.lon, issue: r.issue }); }));
  const source_issues = []; idx.forEach((ix) => { for (const [c, l] of ix.dupCode) source_issues.push({ source: ix.s.label, type: 'kode_ganda_di_sumber', code: c, rows: l.map((r) => r.i), same_place: cluster(l.filter((r) => r.ok)).length <= 1 }); ix.s.records.forEach((r) => { if (!r.ok) source_issues.push({ source: ix.s.label, type: 'koordinat_' + r.issue, code: r.code, name: r.name, rows: [r.i] }); }); });
  return { results: out, source_only, source_issues, summary: summarize(out, source_only, sources) };
}
function summarize(out, source_only, sources) {
  const by = (list) => list.reduce((a, r) => ((a[r.status] = (a[r.status] || 0) + 1), a), { auto_verified: 0, auto: 0, review: 0, invalid: 0, not_found: 0 });
  const sched = out.filter((r) => r.in_schedules), flags = {};
  out.forEach((r) => r.flags.forEach((f) => { const k = f.replace(/_\d+m?$/, '').replace(/^(di_luar_pulau_|beda_dengan_koordinat_yang_ada_|koordinat_sama_dengan_|kode_beda_).*/, '$1*'); flags[k] = (flags[k] || 0) + 1; }));
  const applied = out.filter((r) => r.apply).length;
  return { stations_total: out.length, stations_in_schedules: sched.length, all: by(out), in_schedules: by(sched), will_apply: applied, will_apply_in_schedules: sched.filter((r) => r.apply).length, source_only: source_only.length, flags,
    sources: sources.map((s) => ({ label: s.label, role: s.role, filename: s.filename, records: s.records.length, with_valid_coords: s.records.filter((r) => r.ok).length, invalid: s.records.filter((r) => !r.ok).length })) };
}

// ---------- DB glue
function loadStations(db) { return db.prepare('SELECT code,name,island,kab_kota,provinsi,area,in_schedules,lat,lon,coord_status FROM stations ORDER BY code').all(); }
function loadNeighbors(db) {
  const m = new Map(), add = (a, b) => { if (!m.has(a)) m.set(a, new Set()); m.get(a).add(b); };
  const rows = db.prepare('SELECT train_id, seq, station_id FROM stops ORDER BY train_id, seq').all();
  for (let i = 1; i < rows.length; i++) if (rows[i].train_id === rows[i - 1].train_id && rows[i].station_id !== rows[i - 1].station_id) { const a = rows[i - 1].station_id.slice(4), b = rows[i].station_id.slice(4); add(a, b); add(b, a); }
  return m;
}
function plan(db, sources) { return buildCoordPlan({ stations: loadStations(db), sources, neighbors: loadNeighbors(db) }); }
function apply(db, p, actor, { sources, backup = null } = {}) {
  const meta = sources.map((s) => ({ label: s.label, role: s.role, filename: s.filename, format: s.format, sha256: s.sha256, records: s.records.length }));
  const run = db.transaction(() => {
    const runId = Number(db.prepare('INSERT INTO coord_runs (actor_id,actor_name,sources,counts,applied,backup,report) VALUES (?,?,?,?,?,?,?)').run(actor ? actor.id : null, actor ? actor.username : 'cli', JSON.stringify(meta), JSON.stringify(p.summary), 1, backup, JSON.stringify(reportData(p))).lastInsertRowid);
    const insC = db.prepare('INSERT INTO coord_candidates (run_id,station_code,source,role,src_code,src_name,src_ref,lat,lon,method,flags,issue,chosen) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
    let applied = 0;
    for (const r of p.results) {
      r.candidates.forEach((c) => insC.run(runId, r.code, c.source, c.role, c.src_code, c.src_name, c.src_ref, Number.isFinite(c.lat) ? c.lat : null, Number.isFinite(c.lon) ? c.lon : null, c.method, JSON.stringify(c.flags), c.issue, c.chosen ? 1 : 0));
      const old = D.stationRow(db, r.code), cur = db.prepare('SELECT coord_status FROM stations WHERE code=?').get(r.code);
      if (['confirmed', 'manual', 'rejected'].includes(cur.coord_status)) continue;      // human decisions are final for automatic runs (candidates are still stored above)
      if (r.apply) {
        db.prepare("UPDATE stations SET lat=?,lon=?,coord_status=?,coord_source=?,coord_ref=?,coord_method=?,coord_flags=?,coord_updated_at=datetime('now') WHERE code=?").run(r.chosen.lat, r.chosen.lon, r.status, r.chosen.source, r.chosen.ref || null, r.method, JSON.stringify(r.flags), r.code);
        D.logChange(db, actor, { entity: 'station', entity_id: r.code, action: 'update', source: 'koordinat', import_id: null, old, new_: D.stationRow(db, r.code) }); applied++;
      } else if (old.lat === null || old.lat === undefined) {
        db.prepare("UPDATE stations SET coord_status=?,coord_flags=?,coord_source=NULL,coord_method=?,coord_updated_at=datetime('now') WHERE code=?").run(r.status, JSON.stringify(r.flags), r.method, r.code);
      }
    }
    return { runId, applied };
  });
  return run();
}
// ---------- reports (same data feeds the CLI files, the admin download buttons and the stored run history)
const candText = (r) => r.candidates.map((c) => c.source + ': ' + (c.src_code || '-') + ' / ' + (c.src_name || '-') + (Number.isFinite(c.lat) ? ' @' + c.lat.toFixed(5) + ',' + c.lon.toFixed(5) : ' @' + (c.issue || 'kosong')) + ' [' + c.method + (c.flags.length ? '; ' + c.flags.join(',') : '') + ']').join(' | ');
function reportData(p) {
  const row = (r) => ({ code: r.code, name: r.name, in_schedules: r.in_schedules ? 'ya' : 'tidak', island: r.island || '', area: r.area || '', status: r.status, method: r.method || '', diterapkan: r.apply ? 'ya' : 'tidak', lat: r.chosen ? r.chosen.lat : '', lon: r.chosen ? r.chosen.lon : '', sumber: r.chosen ? r.chosen.source : '', kode_sumber: r.chosen ? r.chosen.src_code : '', nama_sumber: r.chosen ? r.chosen.src_name : '', catatan: r.flags.join('; '), kandidat: candText(r) });
  const by = (st) => p.results.filter((r) => r.status === st).map(row);
  return { summary: p.summary, all: p.results.map(row), review: by('review'), invalid: by('invalid'), not_found: by('not_found'), source_only: p.source_only, issues: p.source_issues.map((x) => ({ ...x, rows: x.rows.join(',') })) };
}
const REPORT_COLS = { all: ['code', 'name', 'in_schedules', 'island', 'area', 'status', 'method', 'diterapkan', 'lat', 'lon', 'sumber', 'kode_sumber', 'nama_sumber', 'catatan', 'kandidat'], review: ['code', 'name', 'in_schedules', 'status', 'catatan', 'kandidat'], invalid: ['code', 'name', 'in_schedules', 'status', 'catatan', 'kandidat'], not_found: ['code', 'name', 'in_schedules', 'island', 'area'],
  source_only: ['source', 'ref', 'code', 'name', 'lat', 'lon', 'issue'], issues: ['source', 'type', 'code', 'name', 'rows', 'same_place'] };
const reportCsv = (data, kind) => { if (!REPORT_COLS[kind]) throw httpError(400, 'Jenis laporan tidak valid.'); return require('./csv').stringify(REPORT_COLS[kind], data[kind] || []); };
function reportMarkdown(data) {
  const s = data.summary, pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 + '%' : '-'), line = (o) => `auto_verified ${o.auto_verified} · auto ${o.auto} · perlu ditinjau ${o.review} · koordinat tidak valid ${o.invalid} · tidak ditemukan ${o.not_found}`;
  const ok = s.in_schedules.auto_verified + s.in_schedules.auto;
  return ['# Laporan integrasi koordinat stasiun', '', '## Sumber', ...s.sources.map((x) => `- **${x.label}** (${x.role}) — ${x.filename}: ${x.records} data, ${x.with_valid_coords} koordinat valid, ${x.invalid} tidak valid`), '',
    '## Ringkasan', `- Stasiun di database: ${s.stations_total} (dipakai jadwal GAPEKA: ${s.stations_in_schedules})`, `- Semua stasiun: ${line(s.all)}`, `- Stasiun di jadwal: ${line(s.in_schedules)}`,
    `- Koordinat otomatis yang akan ditulis: ${s.will_apply} (di jadwal: ${s.will_apply_in_schedules} = ${pct(s.will_apply_in_schedules, s.stations_in_schedules)} dari stasiun di jadwal)`, `- Perlu pemeriksaan manusia (di jadwal): ${s.in_schedules.review + s.in_schedules.invalid + s.in_schedules.not_found} (${pct(s.in_schedules.review + s.in_schedules.invalid + s.in_schedules.not_found, s.stations_in_schedules)})`, `- Data sumber yang tidak cocok dengan stasiun mana pun (tidak dibuat sebagai stasiun baru): ${s.source_only}`, '',
    '> Koordinat berstatus *auto* dan *auto_verified* ditulis otomatis tetapi **belum ditinjau manusia**; hanya status *confirmed*/*manual* yang sudah diputuskan admin.', '', '## Catatan pemeriksaan (jumlah stasiun)', ...Object.entries(s.flags).sort((a, b) => b[1] - a[1]).map(([k, v]) => `- ${k}: ${v}`), '',
    `## Perlu ditinjau (${data.review.length})`, ...data.review.slice(0, 60).map((r) => `- **${r.code}** ${r.name}: ${r.catatan}`), data.review.length > 60 ? `- … dan ${data.review.length - 60} lainnya (lihat review.csv)` : '', '',
    `## Koordinat tidak valid di sumber (${data.invalid.length})`, ...data.invalid.slice(0, 40).map((r) => `- **${r.code}** ${r.name}: ${r.catatan}`), '', `## Tidak ditemukan di sumber (${data.not_found.length})`, ...data.not_found.slice(0, 80).map((r) => `- **${r.code}** ${r.name}${r.in_schedules === 'ya' ? ' (dipakai jadwal)' : ''}`), data.not_found.length > 80 ? `- … dan ${data.not_found.length - 80} lainnya (lihat not_found.csv)` : ''].join('\n') + '\n';
}
module.exports = { outsideIsland, reportData, reportCsv, reportMarkdown, REPORT_COLS, parseSource, buildCoordPlan, plan, apply, classifyCoord, haversine, mercatorToWgs84, normName, nameCompat, loadStations, loadNeighbors, LIMITS };
