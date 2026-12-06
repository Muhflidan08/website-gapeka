class HttpError extends Error { constructor(status, message, field) { super(message); this.status = status; this.field = field; } }
const httpError = (s, m, f) => new HttpError(s, m, f);
module.exports = { HttpError, httpError };
