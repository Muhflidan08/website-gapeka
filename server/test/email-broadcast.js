// Email broadcast test: send test email to all users in the database.
// Usage: node test/email-broadcast.js [--verify|--reset] [--dry-run]
// Default: send test greeting email without token
// Example: node test/email-broadcast.js --verify  (send verify template)
//          node test/email-broadcast.js --reset   (send reset template)
//          node test/email-broadcast.js --dry-run (show what would be sent, don't actually send)

// Load .env before requiring anything else
require('../src/env').load();

const { openApp } = require('../src/appdb');
const mailer = require('../src/mailer');

const args = process.argv.slice(2);
const kind = args.includes('--verify') ? 'verify'
          : args.includes('--reset') ? 'reset'
          : 'greeting';
const dryRun = args.includes('--dry-run');

async function broadcast() {
  console.log(`\n📧 Email Broadcast Test (${kind}${dryRun ? ', dry-run' : ''})\n`);

  const db = openApp();
  const users = db.prepare('SELECT id, email, username, display_name FROM users WHERE email IS NOT NULL ORDER BY created_at DESC').all();

  if (!users.length) {
    console.log('❌ No users with email found in database.\n');
    process.exit(0);
  }

  console.log(`📋 Found ${users.length} user${users.length !== 1 ? 's' : ''} with email addresses:\n`);

  let sent = 0;
  let errors = 0;

  for (const user of users) {
    try {
      let token = '';
      let template = null;

      if (kind !== 'greeting') {
        // Generate a dummy token for verify/reset templates
        token = require('crypto').randomBytes(32).toString('base64url');
        template = mailer.templates[kind](user, token);
      } else {
        // Custom greeting template
        const appUrl = mailer.appUrl();
        template = {
          subject: 'Tes Email GAPEKA',
          text: `Halo ${user.display_name || user.username},\n\nIni adalah email tes untuk memverifikasi konfigurasi SMTP di production.\n\nJika Anda menerima email ini, konfigurasi email GAPEKA berfungsi dengan baik.\n\nSalam,\nTim GAPEKA`,
          html: `<p>Halo <strong>${(user.display_name || user.username).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
          }[c]))}</strong>,</p>
          <p>Ini adalah email tes untuk memverifikasi konfigurasi SMTP di production.</p>
          <p>Jika Anda menerima email ini, konfigurasi email GAPEKA berfungsi dengan baik.</p>
          <p>Salam,<br>Tim GAPEKA</p>`,
        };
      }

      if (dryRun) {
        console.log(`  ✓ ${user.email} (${user.display_name || user.username})`);
        console.log(`    Subject: ${template.subject}`);
      } else {
        console.log(`  📤 ${user.email} (${user.display_name || user.username})...`);
        const cfg = require('../src/smtp').config();
        if (cfg.transport === 'smtp') {
          const result = await mailer.transport.deliver(cfg, {
            to: user.email,
            subject: template.subject,
            text: template.text,
            html: template.html,
          });
          console.log(`      ✓ ${result && result.response ? result.response : 'sent'}`);
        } else {
          console.log(`      ⓘ [${cfg.transport}] ${template.subject}`);
        }
      }
      sent++;
    } catch (err) {
      console.log(`  ❌ ${user.email}: ${err.message}`);
      errors++;
    }
  }

  console.log(`\n${dryRun ? '📋 Dry-run summary' : '📊 Broadcast complete'}: ${sent} recipient${sent !== 1 ? 's' : ''}${errors ? `, ${errors} error${errors !== 1 ? 's' : ''}` : ''}\n`);
  process.exit(errors ? 1 : 0);
}

broadcast().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
