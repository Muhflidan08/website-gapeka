// Journey planner endpoint: GET /api/journeys?from=GMR&to=ML
//
// Returns direct trains together with one-transfer itineraries in a single answer, so the page can
// show "kereta langsung" first and still be useful when no direct train exists. Every field is
// derived from the timetable; see ../journeys.js for the search rules.
const express = require('express');
const { int, hhmm } = require('../util');
const { plan } = require('../journeys');

const MODES = ['all', 'direct', 'transfer'];

module.exports = (db) => {
  const r = express.Router();
  r.get('/', (req, res) => {
    const q = req.query;
    const from = String(q.from || q.origin || '').trim();
    const to = String(q.to || q.dest || '').trim();
    if (!from || !to) {
      return res.status(400).json({ error: 'Parameter from dan to wajib diisi.', field: !from ? 'from' : 'to' });
    }
    const mode = MODES.includes(q.mode) ? q.mode : 'all';
    const result = plan(db, {
      from,
      to,
      // Unknown/invalid values fall back to the documented defaults rather than failing the request.
      after: hhmm(q.after || q.dep_after),
      minTransfer: int(q.min_transfer, 15, 0, 600),
      maxWait: int(q.max_wait, 360, 0, 1440),
      limit: int(q.limit, 10, 1, 50),
      sort: q.sort === 'dep' ? 'dep' : 'arr',
      mode,
      version: q.version,
    });
    res.json({ ...result, mode });
  });
  return r;
};
