// Parser for server/.env (src/env.js). Runs on temp files; never touches the real .env or process.env.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parse, load } = require('../src/env');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gapeka-env-'));
const file = path.join(dir, '.env');
const write = (s) => fs.writeFileSync(file, s);

// ---- parse: comments, blank lines, quotes, inline comments, invalid names
const p = parse([
  '# komentar',
  '',
  'PLAIN=value',
  'SPACED =  dua kata  ',
  'DQ="a # bukan komentar"',
  "SQ='single'",
  'INLINE=value # komentar',
  'HASH=abc#def',
  'EMPTY=',
  '1BAD=x',
  'BAD KEY=x',
  'NOEQUALS',
  'EQUALS=a=b=c',
].join('\r\n'));
assert.equal(p.PLAIN, 'value');
assert.equal(p.SPACED, 'dua kata');
assert.equal(p.DQ, 'a # bukan komentar', '# inside quotes is literal');
assert.equal(p.SQ, 'single');
assert.equal(p.INLINE, 'value', 'unquoted value drops the trailing comment');
assert.equal(p.HASH, 'abc#def', 'a # without preceding whitespace is part of the value');
assert.equal(p.EMPTY, '');
assert(!('1BAD' in p) && !('BAD KEY' in p) && !('NOEQUALS' in p), 'invalid keys are skipped');
assert.equal(p.EQUALS, 'a=b=c', 'only the first = separates the key');

// ---- load: fills only missing variables (real environment wins); missing file is a no-op
write('A=from-file\nB="quoted value"\nC=ignored\n');
process.env.A = 'from-env';
delete process.env.B; delete process.env.C;
const got = load(file);
assert.equal(got.A, 'from-file');
assert.equal(process.env.A, 'from-env', 'existing environment variable is not overwritten');
assert.equal(process.env.B, 'quoted value');
assert.equal(process.env.C, 'ignored');
assert.deepEqual(load(path.join(dir, 'missing.env')), {}, 'missing file returns {} without throwing');
delete process.env.A; delete process.env.B; delete process.env.C;

fs.rmSync(dir, { recursive: true, force: true });
console.log('ENV OK');
