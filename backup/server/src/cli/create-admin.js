// Usage: GAPEKA_ADMIN_PASSWORD='...' node src/cli/create-admin.js email username ["Nama Tampilan"]
// Creates an admin, or promotes an existing user (password is only set for new accounts).
const { openApp, audit } = require('../appdb');
const { hashPassword } = require('../auth');
(async () => {
  const [email, username, name] = process.argv.slice(2);
  const pw = process.env.GAPEKA_ADMIN_PASSWORD;
  if (!email || !username) { console.error('Usage: GAPEKA_ADMIN_PASSWORD=... node src/cli/create-admin.js email username [nama]'); process.exit(1); }
  const db = openApp();
  const ex = db.prepare('SELECT * FROM users WHERE email=? OR username=?').get(email, username);
  if (ex) { db.prepare("UPDATE users SET role='admin', status='active' WHERE id=?").run(ex.id); audit(db, null, 'admin_promoted_cli', ex.username); console.log('Promoted to admin:', ex.username); return; }
  if (!pw || pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) { console.error('Set GAPEKA_ADMIN_PASSWORD (min 8 chars, letters+digits).'); process.exit(1); }
  const i = db.prepare("INSERT INTO users (email,username,display_name,password_hash,role) VALUES (?,?,?,?, 'admin')").run(email, username, name || username, await hashPassword(pw));
  audit(db, null, 'admin_created_cli', username); console.log('Admin created:', username, '(id ' + i.lastInsertRowid + ')');
})();
