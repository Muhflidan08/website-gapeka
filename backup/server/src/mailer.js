// Outgoing mail. Two things are sent: password-reset links and email-verification links.
//
// MAIL_TRANSPORT=console (default) keeps the old development behaviour: nothing leaves the machine
// and the link is printed to the server log. MAIL_TRANSPORT=smtp sends through src/smtp.js using
// SMTP_HOST / SMTP_PORT / SMTP_SECURE / SMTP_USER / SMTP_PASS / SMTP_MAIL_FROM / SMTP_MAIL_FROM_NAME.
// Tests replace `mailer.onSend` (console) or `mailer.transport.deliver` (smtp) to capture messages.
const smtp = require('./smtp');

const appUrl = () => (process.env.APP_URL || process.env.PUBLIC_URL || 'http://localhost:3000').replace(/\/+$/, '');
const link = (path, token) => `${appUrl()}/#/${path}?token=${encodeURIComponent(token)}`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function layout(title, intro, cta, url, footer) {
  return `<!doctype html><html lang="id"><body style="margin:0;padding:24px;background:#f4f6f8;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#1f2937">
  <div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:28px;border:1px solid #e5e7eb">
    <h1 style="margin:0 0 .5rem;font-size:20px">${esc(title)}</h1>
    <p style="margin:0 0 1.2rem;line-height:1.6">${esc(intro)}</p>
    <p style="margin:0 0 1.2rem"><a href="${esc(url)}" style="display:inline-block;background:#0f766e;color:#fff;text-decoration:none;padding:.7rem 1.1rem;border-radius:8px;font-weight:600">${esc(cta)}</a></p>
    <p style="margin:0 0 .4rem;font-size:13px;color:#6b7280">Jika tombol tidak berfungsi, salin tautan ini ke browser:</p>
    <p style="margin:0 0 1.2rem;font-size:13px;word-break:break-all"><a href="${esc(url)}" style="color:#0f766e">${esc(url)}</a></p>
    <p style="margin:0;font-size:13px;color:#6b7280">${esc(footer)}</p>
  </div></body></html>`;
}

const templates = {
  reset(user, token) {
    const url = link('reset', token);
    return {
      subject: 'Atur ulang kata sandi GAPEKA',
      text: `Halo ${user.display_name || user.username},\n\nKami menerima permintaan mengatur ulang kata sandi akun GAPEKA Anda.\nBuka tautan ini untuk membuat kata sandi baru (berlaku 1 jam, sekali pakai):\n${url}\n\nJika Anda tidak meminta ini, abaikan email ini — kata sandi Anda tidak berubah.`,
      html: layout('Atur ulang kata sandi', `Halo ${user.display_name || user.username}, kami menerima permintaan mengatur ulang kata sandi akun GAPEKA Anda. Tautan berlaku 1 jam dan hanya dapat dipakai sekali.`, 'Buat kata sandi baru', url, 'Jika Anda tidak meminta ini, abaikan email ini — kata sandi Anda tidak berubah.'),
      url,
    };
  },
  verify(user, token) {
    const url = link('verifikasi', token);
    return {
      subject: 'Verifikasi email akun GAPEKA',
      text: `Halo ${user.display_name || user.username},\n\nTerima kasih telah mendaftar di GAPEKA. Konfirmasikan alamat email Anda dengan membuka tautan ini (berlaku 24 jam):\n${url}\n\nJika Anda tidak mendaftar, abaikan email ini.`,
      html: layout('Verifikasi email Anda', `Halo ${user.display_name || user.username}, terima kasih telah mendaftar di GAPEKA. Konfirmasikan alamat email Anda untuk memastikan kami dapat menghubungi Anda. Tautan berlaku 24 jam.`, 'Verifikasi email', url, 'Jika Anda tidak mendaftar, abaikan email ini.'),
      url,
    };
  },
};

async function send(kind, user, token) {
  const msg = templates[kind](user, token);
  const cfg = smtp.config();
  if (cfg.transport === 'smtp') {
    const r = await (module.exports.transport.deliver)(cfg, { to: user.email, subject: msg.subject, text: msg.text, html: msg.html });
    // One concise line per accepted message, so production logs show what was sent and when.
    console.log(`[mailer:smtp] ${kind} -> ${user.email} ${r && r.response ? '(' + r.response + ')' : ''}`);
  } else {
    console.log(`[mailer:DEV] ${kind} link for ${user.email}: ${msg.url}`);
  }
  // Test hook: receives the user, token and template (works in both transports).
  if (module.exports.onSend) module.exports.onSend(user, token, { kind, ...msg });
}

module.exports = {
  transport: { deliver: smtp.deliver },
  sendReset: (user, token) => send('reset', user, token),
  sendVerify: (user, token) => send('verify', user, token),
  templates,
  appUrl,
};
