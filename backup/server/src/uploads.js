// Image uploads: files are received in memory, validated by actually decoding them with sharp (not by the
// client-supplied name/type), rotated, downscaled and re-encoded as WebP. Re-encoding drops EXIF/GPS metadata
// and neutralises polyglot/malicious payloads. Stored under random names outside the static web root.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const sharp = require('sharp');
const { httpError } = require('./http');
const UP_DIR = process.env.GAPEKA_UPLOADS || path.join(__dirname, '..', 'uploads');
fs.mkdirSync(UP_DIR, { recursive: true });
const MAX_FILE = 8 * 1024 * 1024, MAX_IMAGES = 4;
const mem = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE, files: MAX_IMAGES, fields: 12, fieldSize: 8 * 1024, parts: 20 } });
function wrap(mw) {
  return (req, res, next) => mw(req, res, (err) => {
    if (!err) return next();
    if (err.name === 'MulterError') {
      const m = { LIMIT_FILE_SIZE: 'Ukuran foto maksimal 8 MB.', LIMIT_FILE_COUNT: 'Maksimal ' + MAX_IMAGES + ' foto per postingan.', LIMIT_UNEXPECTED_FILE: 'Jumlah/nama berkas tidak sesuai.' }[err.code] || 'Unggahan tidak valid.';
      return next(httpError(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400, m));
    }
    next(err);
  });
}
const postImages = wrap(mem.array('images', MAX_IMAGES));
const singleFile = wrap(mem.single('file'));
const FORMATS = new Set(['jpeg', 'png', 'webp', 'gif']);
async function processImage(buf, { width = 1600, height = 1600, fit = 'inside' } = {}) {
  let info;
  try {
    const img = sharp(buf, { limitInputPixels: 40e6, failOn: 'error' });
    const meta = await img.metadata();
    if (!FORMATS.has(meta.format)) throw new Error('format');
    const out = await img.rotate().resize({ width, height, fit, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
    const file = crypto.randomBytes(16).toString('hex') + '.webp';
    fs.writeFileSync(path.join(UP_DIR, file), out.data, { flag: 'wx' });
    info = { file, width: out.info.width, height: out.info.height };
  } catch { throw httpError(400, 'Berkas bukan gambar yang valid (JPEG, PNG, WebP, atau GIF).'); }
  return info;
}
function removeFiles(files) {
  for (const f of [].concat(files || [])) {
    if (!f || !/^[a-f0-9]{32}\.webp$/.test(f)) continue;
    const p = path.join(UP_DIR, f);
    for (let i = 0; i < 5; i++) {
      try { fs.unlinkSync(p); break; } catch (e) {
        if (e && e.code === 'ENOENT') break;
        if ((e && (e.code === 'EBUSY' || e.code === 'EPERM')) && i < 4) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50); continue; }
        break; // other errors: keep best-effort behavior
      }
    }
  }
}
const url = (f) => (f ? '/uploads/' + f : null);
module.exports = { postImages, singleFile, processImage, removeFiles, url, UP_DIR, MAX_IMAGES };
