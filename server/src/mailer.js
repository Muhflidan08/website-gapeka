// No SMTP is configured yet: reset links are written to the server log (development).
// Replace sendReset with a real provider (SMTP/SES/...) before going to production.
module.exports = {
  async sendReset(user, token) {
    const base = process.env.PUBLIC_URL || 'http://localhost:3000';
    console.log(`[mailer:DEV] reset link for ${user.email}: ${base}/#/reset?token=${token}`);
    if (module.exports.onSend) module.exports.onSend(user, token);
  },
};
