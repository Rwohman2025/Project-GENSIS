import { Router } from 'express';
import crypto from 'crypto';
import db from '../db.js';

const router = Router();
const id = (p) => `${p}_${crypto.randomUUID()}`;

router.get('/state', (req, res) => {
  const courses = db.prepare('SELECT * FROM courses ORDER BY created_at ASC').all();
  const categories = db.prepare('SELECT * FROM categories').all();
  const entries = db.prepare('SELECT * FROM grade_entries').all();
  const deadlines = db.prepare('SELECT * FROM deadlines ORDER BY due_date ASC').all();
  const links = db.prepare('SELECT * FROM links').all();
  const files = db.prepare('SELECT id, deadline_id, course_id, original_name, size, mime, uploaded_at FROM files').all();

  const byCourse = (rows, key) => {
    const m = {};
    rows.forEach((r) => { (m[r[key]] ||= []).push(r); });
    return m;
  };
  const catsByCourse = byCourse(categories, 'course_id');
  const entriesByCat = byCourse(entries, 'category_id');
  const dlByCourse = byCourse(deadlines, 'course_id');
  const linksByDl = byCourse(links, 'deadline_id');
  const filesByDl = byCourse(files.filter((f) => f.deadline_id), 'deadline_id');
  const filesByCourse = byCourse(files.filter((f) => f.course_id && !f.deadline_id), 'course_id');

  const out = courses.map((c) => ({
    id: c.id, name: c.name, code: c.code, color: c.color,
    categories: (catsByCourse[c.id] || []).map((cat) => ({
      id: cat.id, name: cat.name, weight: cat.weight,
      entries: (entriesByCat[cat.id] || []).map((e) => ({ id: e.id, title: e.title, earned: e.earned, possible: e.possible })),
    })),
    deadlines: (dlByCourse[c.id] || []).map((d) => ({
      id: d.id, title: d.title, type: d.type, dueDate: d.due_date, weight: d.weight, notes: d.notes,
      done: !!d.done,
      links: (linksByDl[d.id] || []).map((l) => ({ id: l.id, label: l.label, url: l.url })),
      files: (filesByDl[d.id] || []).map((f) => ({ id: f.id, name: f.original_name, size: f.size, mime: f.mime })),
    })),
    files: (filesByCourse[c.id] || []).map((f) => ({ id: f.id, name: f.original_name, size: f.size, mime: f.mime })),
  }));

  res.json({ courses: out });
});

// Courses
router.post('/courses', (req, res) => {
  const { name, code, color } = req.body || {};
  if (!name || !code || !color) return res.status(400).json({ error: 'name, code, and color are required.' });
  const row = { id: id('course'), name, code, color, created_at: Date.now() };
  db.prepare('INSERT INTO courses (id, name, code, color, created_at) VALUES (@id,@name,@code,@color,@created_at)').run(row);
  res.json(row);
});
router.delete('/courses/:id', (req, res) => {
  db.prepare('DELETE FROM courses WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// Categories
router.post('/courses/:id/categories', (req, res) => {
  const { name, weight } = req.body || {};
  if (!name || weight == null) return res.status(400).json({ error: 'name and weight are required.' });
  const row = { id: id('cat'), course_id: req.params.id, name, weight: Number(weight) };
  db.prepare('INSERT INTO categories (id, course_id, name, weight) VALUES (@id,@course_id,@name,@weight)').run(row);
  res.json(row);
});
router.delete('/categories/:id', (req, res) => {
  db.prepare('DELETE FROM categories WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// Grade entries
router.post('/categories/:id/entries', (req, res) => {
  const { title, earned, possible } = req.body || {};
  if (!title || earned == null || possible == null) return res.status(400).json({ error: 'title, earned, and possible are required.' });
  const row = { id: id('entry'), category_id: req.params.id, title, earned: Number(earned), possible: Number(possible) };
  db.prepare('INSERT INTO grade_entries (id, category_id, title, earned, possible) VALUES (@id,@category_id,@title,@earned,@possible)').run(row);
  res.json(row);
});
router.delete('/entries/:id', (req, res) => {
  db.prepare('DELETE FROM grade_entries WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// Deadlines
router.post('/courses/:id/deadlines', (req, res) => {
  const { title, type, dueDate, weight } = req.body || {};
  if (!title || !type || !dueDate) return res.status(400).json({ error: 'title, type, and dueDate are required.' });
  const row = { id: id('dl'), course_id: req.params.id, title, type, due_date: dueDate, weight: weight || '', notes: '', done: 0, created_at: Date.now() };
  db.prepare('INSERT INTO deadlines (id, course_id, title, type, due_date, weight, notes, done, created_at) VALUES (@id,@course_id,@title,@type,@due_date,@weight,@notes,@done,@created_at)').run(row);
  res.json(row);
});
router.patch('/deadlines/:id', (req, res) => {
  const fields = ['title', 'type', 'due_date', 'weight', 'notes', 'done'];
  const body = req.body || {};
  const map = { dueDate: 'due_date' };
  const sets = [];
  const params = { id: req.params.id };
  for (const [k, v] of Object.entries(body)) {
    const col = map[k] || k;
    if (!fields.includes(col)) continue;
    sets.push(`${col} = @${col}`);
    params[col] = col === 'done' ? (v ? 1 : 0) : v;
  }
  if (sets.length === 0) return res.status(400).json({ error: 'No valid fields to update.' });
  db.prepare(`UPDATE deadlines SET ${sets.join(', ')} WHERE id = @id`).run(params);
  res.json({ ok: true });
});
router.delete('/deadlines/:id', (req, res) => {
  db.prepare('DELETE FROM deadlines WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// Links
router.post('/deadlines/:id/links', (req, res) => {
  const { label, url } = req.body || {};
  if (!url) return res.status(400).json({ error: 'url is required.' });
  const row = { id: id('link'), deadline_id: req.params.id, label: label || url, url };
  db.prepare('INSERT INTO links (id, deadline_id, label, url) VALUES (@id,@deadline_id,@label,@url)').run(row);
  res.json(row);
});
router.delete('/links/:id', (req, res) => {
  db.prepare('DELETE FROM links WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

export default router;
