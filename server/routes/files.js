import { Router } from 'express';
import multer from 'multer';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import db, { UPLOADS_DIR } from '../db.js';

const router = Router();
const id = (p) => `${p}_${crypto.randomUUID()}`;

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const safeExt = path.extname(file.originalname).slice(0, 12).replace(/[^a-zA-Z0-9.]/g, '');
    cb(null, `${crypto.randomUUID()}${safeExt}`);
  },
});
const upload = multer({ storage, limits: { fileSize: 25 * 1024 * 1024 } }); // 25MB per file

function recordFile(req, file, { deadlineId, courseId }) {
  const row = {
    id: id('file'), deadline_id: deadlineId || null, course_id: courseId || null,
    original_name: file.originalname, stored_name: file.filename,
    size: file.size, mime: file.mimetype, uploaded_at: Date.now(),
  };
  db.prepare(`INSERT INTO files (id, deadline_id, course_id, original_name, stored_name, size, mime, uploaded_at)
    VALUES (@id,@deadline_id,@course_id,@original_name,@stored_name,@size,@mime,@uploaded_at)`).run(row);
  return { id: row.id, name: row.original_name, size: row.size, mime: row.mime };
}

router.post('/deadlines/:id/files', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file received.' });
  res.json(recordFile(req, req.file, { deadlineId: req.params.id }));
});
router.post('/courses/:id/files', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file received.' });
  res.json(recordFile(req, req.file, { courseId: req.params.id }));
});

router.get('/files/:id', (req, res) => {
  const f = db.prepare('SELECT * FROM files WHERE id = ?').get(req.params.id);
  if (!f) return res.status(404).json({ error: 'File not found.' });
  const filePath = path.join(UPLOADS_DIR, f.stored_name);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'File missing on disk.' });
  res.download(filePath, f.original_name);
});

router.delete('/files/:id', (req, res) => {
  const f = db.prepare('SELECT * FROM files WHERE id = ?').get(req.params.id);
  if (f) {
    const filePath = path.join(UPLOADS_DIR, f.stored_name);
    fs.unlink(filePath, () => {});
    db.prepare('DELETE FROM files WHERE id = ?').run(req.params.id);
  }
  res.json({ ok: true });
});

export default router;
