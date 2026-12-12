// Minimal SMTP client (no dependencies). Speaks just enough of RFC 5321 to submit one message:
// EHLO, optional STARTTLS, AUTH PLAIN/LOGIN, MAIL FROM, RCPT TO, DATA, QUIT.
//
// Transports are chosen by MAIL_TRANSPORT:
//   console (default) — do not dial anything; the caller prints the link to the server log.
//   smtp              — SMTP_HOST (default 127.0.0.1), SMTP_PORT (default 587), SMTP_SECURE=true for
//                       implicit TLS (port 465), SMTP_USER/SMTP_PASS for AUTH, SMTP_MAIL_FROM.
// STARTTLS is used automatically on non-secure connections when the server advertises it.
// Every value can be overridden per call, which the tests use to point at a fake SMTP server.
//
// IMPORTANT: SMTP_MAIL_FROM must be the same as SMTP_USER (or a verified alias). Mail servers
// (especially Gmail) reject messages where From differs from the authenticated account.
// Error: "550 ... must be same as sender" → check .env SMTP_MAIL_FROM vs SMTP_USER.
const net = require('net');
const tls = require('tls');
const crypto = require('crypto');

const bool = (v) => /^(1|true|yes|on)$/i.test(String(v ?? '').trim());
const addr = (v, fallback) => String(v ?? '').trim() || fallback;

function config(over = {}) {
  const env = process.env;
  return {
    transport: String(over.transport || env.MAIL_TRANSPORT || 'console').toLowerCase(),
    host: addr(over.host ?? env.SMTP_HOST, '127.0.0.1'),
    port: Number(over.port ?? env.SMTP_PORT ?? 587),
    secure: over.secure ?? bool(env.SMTP_SECURE),
    user: over.user ?? env.SMTP_USER ?? '',
    pass: over.pass ?? env.SMTP_PASS ?? '',
    from: addr(over.from ?? env.SMTP_MAIL_FROM, 'no-reply@localhost'),
    fromName: addr(over.fromName ?? env.SMTP_MAIL_FROM_NAME, 'GAPEKA'),
    timeoutMs: Number(over.timeoutMs ?? env.SMTP_TIMEOUT_MS ?? 15000),
    rejectUnauthorized: over.rejectUnauthorized ?? !bool(env.SMTP_INSECURE),
  };
}

// Header values must not be able to break out into new headers (CR/LF injection).
const clean = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ').trim();
function address(name, email) {
  const e = clean(email).replace(/[<>]/g, '');
  return name ? `${clean(name).replace(/"/g, "'")} <${e}>` : `<${e}>`;
}
const base64 = (s) => Buffer.from(s, 'utf8').toString('base64');
// Subject lines are UTF-8 encoded-words; long ones are split on a byte budget so no word exceeds 76 chars.
function encodeSubject(s) {
  const words = []; let chunk = '';
  for (const ch of String(s ?? '')) {
    if (Buffer.byteLength(chunk + ch, 'utf8') > 42) { words.push(chunk); chunk = ch; } else chunk += ch;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => '=?UTF-8?B?' + base64(w) + '?=').join('\r\n ');
}
function mime({ from, to, subject, text, html }) {
  const boundary = 'g-' + crypto.randomBytes(12).toString('hex');
  const domain = (String(from).match(/@([^>\s]+)/) || [])[1] || 'localhost';
  const head = [
    `From: ${from}`, `To: ${clean(to)}`, `Subject: ${encodeSubject(subject)}`, `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomBytes(12).toString('hex')}@${domain}>`, 'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];
  // Dot-stuffing (RFC 5321 §4.5.2): a line consisting of a single "." would otherwise end DATA early.
  const body = (s) => String(s ?? '').replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
  const parts = [
    `--${boundary}`, 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: 8bit', '', body(text),
    `--${boundary}`, 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: 8bit', '', body(html),
    `--${boundary}--`, '',
  ];
  return head.join('\r\n') + '\r\n\r\n' + parts.join('\r\n');
}

// One connection, one message. Resolves with { accepted, response } or rejects on any SMTP error.
function deliver(cfg, msg) {
  return new Promise((resolve, reject) => {
    let socket = null, buffer = '', done = false;
    const pending = [];
    const timer = setTimeout(() => finish(new Error('SMTP timeout')), cfg.timeoutMs);
    const finish = (err, result) => {
      if (done) return; done = true; clearTimeout(timer); try { socket && socket.end(); } catch { /* already closed */ }
      err ? reject(err) : resolve(result);
    };
    const attach = (s) => {
      socket = s;
      socket.setTimeout(cfg.timeoutMs, () => finish(new Error('SMTP timeout')));
      socket.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        let i;
        while ((i = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, i).replace(/\r$/, ''); buffer = buffer.slice(i + 1);
          const w = pending[0]; if (!w) continue;                       // stray line: ignore
          if (/^\d{3}-/.test(line)) { w.lines.push(line); continue; }
          pending.shift(); w.resolve({ code: Number(line.slice(0, 3)), line, text: [...w.lines, line].join('\n') });
        }
      });
      socket.on('error', (e) => finish(new Error('SMTP connection failed: ' + e.message)));
      socket.on('close', () => { if (!done) finish(new Error('SMTP connection closed early')); });
    };
    // Reads one reply; a multi-line reply resolves when its final "NNN ..." line arrives.
    const readReply = () => new Promise((res, rej) => pending.push({ resolve: res, reject: rej, lines: [] }));
    const step = async (line, expect) => {
      socket.write(line + '\r\n');
      const r = await readReply();
      if (r.code !== expect) throw new Error(`SMTP ${line.split(' ')[0] || 'DATA'} ditolak: ${r.line}`);
      return r;
    };
    const startTls = () => new Promise((res, rej) => {
      const raw = socket; raw.removeAllListeners('data'); raw.removeAllListeners('error'); raw.removeAllListeners('close');
      attach(tls.connect({ socket: raw, servername: cfg.host, rejectUnauthorized: cfg.rejectUnauthorized }, res));
      socket.on('error', rej);
    });
    const helo = `[${cfg.heloDomain || 'localhost'}]`;
    attach(cfg.secure
      ? tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host, rejectUnauthorized: cfg.rejectUnauthorized })
      : net.connect({ host: cfg.host, port: cfg.port }));
    (async () => {
      const greet = await readReply();
      if (greet.code !== 220) throw new Error('SMTP menolak koneksi: ' + greet.line);
      let ehlo = await step('EHLO ' + helo, 250).catch(() => null);
      if (!ehlo) ehlo = await step('HELO ' + helo, 250);
      if (!cfg.secure && /\bSTARTTLS\b/i.test(ehlo.text)) { await step('STARTTLS', 220); await startTls(); ehlo = await step('EHLO ' + helo, 250); }
      if (cfg.user) {
        if (/AUTH[^\r\n]*\bPLAIN\b/i.test(ehlo.text)) await step('AUTH PLAIN ' + base64('\0' + cfg.user + '\0' + cfg.pass), 235);
        else { await step('AUTH LOGIN', 334); await step(base64(cfg.user), 334); await step(base64(cfg.pass), 235); }
      }
      await step(`MAIL FROM:<${cfg.from}>`, 250);
      // Some servers answer RCPT with 251 ("user not local; will forward") — still accepted.
      socket.write(`RCPT TO:<${clean(msg.to)}>\r\n`); const rcpt = await readReply();
      if (![250, 251, 252].includes(rcpt.code)) throw new Error('SMTP RCPT ditolak: ' + rcpt.line);
      await step('DATA', 354);
      socket.write(mime({ from: address(cfg.fromName, cfg.from), to: msg.to, subject: msg.subject, text: msg.text, html: msg.html }) + '\r\n.\r\n');
      const end = await readReply(); if (end.code !== 250) throw new Error('SMTP pesan ditolak: ' + end.line);
      await step('QUIT', 221).catch(() => {});
      finish(null, { accepted: true, response: end.line });
    })().catch((e) => finish(e));
  });
}

module.exports = { config, deliver, mime, address, encodeSubject };
