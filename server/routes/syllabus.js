import { Router } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import db, { UPLOADS_DIR } from '../db.js';

const router = Router();
const id = (p) => `${p}_${crypto.randomUUID()}`;
const TYPES = new Set(['exam', 'quiz', 'assignment', 'project', 'reading', 'other']);

function stripFences(text) {
  return text.replace(/```json/gi, '').replace(/```/g, '').trim();
}
function parseISODate(s) {
  if (!s || typeof s !== 'string') return false;
  const parts = s.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return false;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  return !Number.isNaN(dt.getTime());
}

const PROMPT_INSTRUCTIONS = (today) => `Today's date is ${today}. Read this course syllabus and extract every graded deadline: exams, quizzes, assignments, projects, major readings.

Respond with ONLY a raw JSON array, nothing else. Each item:
{"title": "short title", "type": "exam" | "quiz" | "assignment" | "project" | "reading" | "other", "dueDate": "YYYY-MM-DD", "weight": "e.g. 15% of grade, or empty string"}

Infer the year from semester context if not stated. Skip items with no determinable date. Keep titles under 8 words.`;

function insertDeadlines(courseId, items) {
  const insert = db.prepare(`INSERT INTO deadlines (id, course_id, title, type, due_date, weight, notes, done, created_at)
    VALUES (@id,@course_id,@title,@type,@due_date,@weight,@notes,@done,@created_at)`);
  const inserted = [];
  const tx = db.transaction((rows) => {
    for (const it of rows) {
      if (!it || !it.title || !parseISODate(it.dueDate)) continue;
      const row = {
        id: id('dl'), course_id: courseId, title: String(it.title).slice(0, 120),
        type: TYPES.has(it.type) ? it.type : 'other', due_date: it.dueDate,
        weight: it.weight ? String(it.weight).slice(0, 60) : '', notes: '', done: 0, created_at: Date.now(),
      };
      insert.run(row);
      inserted.push(row);
    }
  });
  tx(items);
  return inserted;
}

async function callClaude(apiKey, content, maxTokens) {
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: 'claude-sonnet-4-6', max_tokens: maxTokens, messages: [{ role: 'user', content }] }),
  });
  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Anthropic API error ${response.status}: ${errText.slice(0, 300)}`);
  }
  const data = await response.json();
  return stripFences((data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n'));
}

// Paste-text syllabus parsing
router.post('/courses/:id/parse-syllabus', async (req, res) => {
  const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  const { text } = req.body || {};
  if (!text || !text.trim()) return res.status(400).json({ error: 'text is required.' });
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return res.status(500).json({ error: 'Server has no ANTHROPIC_API_KEY configured.' });

  const today = new Date().toISOString().slice(0, 10);
  const prompt = `${PROMPT_INSTRUCTIONS(today)}\n\nSyllabus text:\n${text.slice(0, 12000)}`;

  try {
    const raw = await callClaude(apiKey, prompt, 1500);
    let items;
    try { items = JSON.parse(raw); } catch (e) {
      return res.status(422).json({ error: 'Could not read the result back. Try pasting a shorter section, like just the schedule table.' });
    }
    if (!Array.isArray(items)) return res.status(422).json({ error: 'Unexpected response format from the model.' });
    const inserted = insertDeadlines(course.id, items);
    res.json({ count: inserted.length });
  } catch (e) {
    res.status(502).json({ error: e.message || 'Failed to reach Claude.' });
  }
});

// PDF syllabus parsing — reads the actual PDF via Claude's native document support,
// and also keeps the file as a course resource since it's already on disk.
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOADS_DIR),
    filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}.pdf`),
  }),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype !== 'application/pdf') return cb(new Error('Only PDF files are accepted here.'));
    cb(null, true);
  },
});

function requireApiKey(req, res, next) {
  if (!process.env.ANTHROPIC_API_KEY) return res.status(500).json({ error: 'Server has no ANTHROPIC_API_KEY configured.' });
  next();
}

router.post('/courses/:id/parse-syllabus-pdf', requireApiKey, upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No PDF received.' });
  const filePath = path.join(UPLOADS_DIR, req.file.filename);
  const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(req.params.id);
  if (!course) {
    fs.unlink(filePath, () => {});
    return res.status(404).json({ error: 'Course not found.' });
  }
  const apiKey = process.env.ANTHROPIC_API_KEY;
  try {
    const base64Data = fs.readFileSync(filePath).toString('base64');
    const today = new Date().toISOString().slice(0, 10);
    const content = [
      { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64Data } },
      { type: 'text', text: PROMPT_INSTRUCTIONS(today) },
    ];
    const raw = await callClaude(apiKey, content, 2048);
    let items;
    try { items = JSON.parse(raw); } catch (e) {
      return res.status(422).json({ error: 'Could not read the result back. The PDF may be scanned images rather than real text, or too long — try pasting the schedule section as text instead.' });
    }
    if (!Array.isArray(items)) return res.status(422).json({ error: 'Unexpected response format from the model.' });
    const inserted = insertDeadlines(course.id, items);

    // Keep the PDF as a course resource since it's already on disk.
    const fileRow = {
      id: id('file'), deadline_id: null, course_id: course.id,
      original_name: req.file.originalname, stored_name: req.file.filename,
      size: req.file.size, mime: 'application/pdf', uploaded_at: Date.now(),
    };
    db.prepare(`INSERT INTO files (id, deadline_id, course_id, original_name, stored_name, size, mime, uploaded_at)
      VALUES (@id,@deadline_id,@course_id,@original_name,@stored_name,@size,@mime,@uploaded_at)`).run(fileRow);

    res.json({ count: inserted.length, file: { id: fileRow.id, name: fileRow.original_name, size: fileRow.size } });
  } catch (e) {
    fs.unlink(filePath, () => {});
    res.status(502).json({ error: e.message || 'Failed to reach Claude.' });
  }
});

export default router;
