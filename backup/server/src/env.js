// Minimal .env loader (no dependency). Reads `server/.env` once at startup and fills any variable
// that is not already present in the real environment, so production/system env always wins.
//
// Format: KEY=value, one per line. Blank lines and lines starting with # are ignored. Surrounding
// single or double quotes are stripped; `#` starts a comment after an unquoted value.
const fs = require('fs');
const path = require('path');

const FILE = process.env.GAPEKA_ENV_FILE || path.join(__dirname, '..', '.env');

function parse(text) {
  const out = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 1) continue;
    const key = line.slice(0, i).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let val = line.slice(i + 1).trim();
    const q = val[0];
    if ((q === '"' || q === "'") && val.length >= 2 && val[val.length - 1] === q) val = val.slice(1, -1);
    else val = val.replace(/\s+#.*$/, '');
    out[key] = val;
  }
  return out;
}

function load(file = FILE) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return {}; }
  const vars = parse(text);
  for (const [k, v] of Object.entries(vars)) if (process.env[k] === undefined) process.env[k] = v;
  return vars;
}

module.exports = { load, parse, FILE };
