import { Router } from 'express';
import crypto from 'crypto';
import db from '../db.js';

const router = Router();
const id = (p) => `${p}_${crypto.randomUUID()}`;
const TYPES = new Set(['exam', 'quiz', 'assignment', 'project', 'reading', 'other']);

function parseISODate(s) {
  if (!s || typeof s !== 'string') return false;
  const parts = s.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return false;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  return !Number.isNaN(dt.getTime());
}

const TOOLS = [
  {
    name: 'add_course',
    description: 'Create a new course on the board.',
    input_schema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Full course name, e.g. "Fluid Mechanics"' },
        code: { type: 'string', description: 'Short course code, e.g. "MFGT 301"' },
        color: { type: 'string', description: 'Hex color for the course tag, e.g. #0EA5A0. Pick something reasonable if not specified.' },
      },
      required: ['name', 'code'],
    },
  },
  {
    name: 'add_deadline',
    description: 'Add a new deadline (assignment, exam, quiz, project, or reading) to a course. Use the exact course id from the context — never invent one.',
    input_schema: {
      type: 'object',
      properties: {
        course_id: { type: 'string' },
        title: { type: 'string' },
        type: { type: 'string', enum: ['exam', 'quiz', 'assignment', 'project', 'reading', 'other'] },
        due_date: { type: 'string', description: 'YYYY-MM-DD' },
        weight: { type: 'string', description: 'e.g. "15% of grade" — optional' },
      },
      required: ['course_id', 'title', 'type', 'due_date'],
    },
  },
  {
    name: 'update_deadline',
    description: 'Update an existing deadline — mark it done/undone, change its date, title, weight, or notes. Only include fields that should change.',
    input_schema: {
      type: 'object',
      properties: {
        deadline_id: { type: 'string' },
        done: { type: 'boolean' },
        title: { type: 'string' },
        due_date: { type: 'string' },
        weight: { type: 'string' },
        notes: { type: 'string' },
      },
      required: ['deadline_id'],
    },
  },
  {
    name: 'delete_deadline',
    description: 'Permanently remove a deadline.',
    input_schema: { type: 'object', properties: { deadline_id: { type: 'string' } }, required: ['deadline_id'] },
  },
  {
    name: 'add_grade_category',
    description: 'Add a weighted grade category to a course, e.g. "Homework" at 20%.',
    input_schema: {
      type: 'object',
      properties: { course_id: { type: 'string' }, name: { type: 'string' }, weight: { type: 'number', description: 'percent, e.g. 20 for 20%' } },
      required: ['course_id', 'name', 'weight'],
    },
  },
  {
    name: 'add_grade_entry',
    description: 'Log a score against a grade category, e.g. "Quiz 2: 18/20".',
    input_schema: {
      type: 'object',
      properties: { category_id: { type: 'string' }, title: { type: 'string' }, earned: { type: 'number' }, possible: { type: 'number' } },
      required: ['category_id', 'title', 'earned', 'possible'],
    },
  },
  {
    name: 'add_link',
    description: 'Attach a resource link (e.g. a Drive link, a PDF url) to a deadline.',
    input_schema: {
      type: 'object',
      properties: { deadline_id: { type: 'string' }, url: { type: 'string' }, label: { type: 'string' } },
      required: ['deadline_id', 'url'],
    },
  },
];

function executeTool(name, input) {
  input = input || {};
  try {
    switch (name) {
      case 'add_course': {
        if (!input.name || !input.code) return { ok: false, error: 'name and code are required.' };
        const row = { id: id('course'), name: String(input.name).slice(0, 120), code: String(input.code).toUpperCase().slice(0, 20), color: input.color || '#0EA5A0', created_at: Date.now() };
        db.prepare('INSERT INTO courses (id,name,code,color,created_at) VALUES (@id,@name,@code,@color,@created_at)').run(row);
        return { ok: true, course_id: row.id };
      }
      case 'add_deadline': {
        const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(input.course_id);
        if (!course) return { ok: false, error: 'course_id not found. Check the context for the correct id.' };
        if (!parseISODate(input.due_date)) return { ok: false, error: 'due_date must be a valid YYYY-MM-DD date.' };
        const row = {
          id: id('dl'), course_id: input.course_id, title: String(input.title || '').slice(0, 120),
          type: TYPES.has(input.type) ? input.type : 'other', due_date: input.due_date,
          weight: input.weight ? String(input.weight).slice(0, 60) : '', notes: '', done: 0, created_at: Date.now(),
        };
        db.prepare('INSERT INTO deadlines (id,course_id,title,type,due_date,weight,notes,done,created_at) VALUES (@id,@course_id,@title,@type,@due_date,@weight,@notes,@done,@created_at)').run(row);
        return { ok: true, deadline_id: row.id };
      }
      case 'update_deadline': {
        const dl = db.prepare('SELECT * FROM deadlines WHERE id = ?').get(input.deadline_id);
        if (!dl) return { ok: false, error: 'deadline_id not found.' };
        const fields = ['title', 'type', 'due_date', 'weight', 'notes', 'done'];
        const sets = []; const params = { id: input.deadline_id };
        for (const f of fields) {
          if (input[f] === undefined) continue;
          sets.push(`${f} = @${f}`);
          params[f] = f === 'done' ? (input[f] ? 1 : 0) : input[f];
        }
        if (sets.length === 0) return { ok: false, error: 'No fields provided to update.' };
        db.prepare(`UPDATE deadlines SET ${sets.join(', ')} WHERE id = @id`).run(params);
        return { ok: true };
      }
      case 'delete_deadline': {
        db.prepare('DELETE FROM deadlines WHERE id = ?').run(input.deadline_id);
        return { ok: true };
      }
      case 'add_grade_category': {
        const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(input.course_id);
        if (!course) return { ok: false, error: 'course_id not found.' };
        if (!input.name || input.weight == null) return { ok: false, error: 'name and weight are required.' };
        const row = { id: id('cat'), course_id: input.course_id, name: String(input.name).slice(0, 60), weight: Number(input.weight) };
        db.prepare('INSERT INTO categories (id,course_id,name,weight) VALUES (@id,@course_id,@name,@weight)').run(row);
        return { ok: true, category_id: row.id };
      }
      case 'add_grade_entry': {
        const cat = db.prepare('SELECT * FROM categories WHERE id = ?').get(input.category_id);
        if (!cat) return { ok: false, error: 'category_id not found.' };
        if (!input.title || input.earned == null || input.possible == null) return { ok: false, error: 'title, earned, and possible are required.' };
        const row = { id: id('entry'), category_id: input.category_id, title: String(input.title).slice(0, 120), earned: Number(input.earned), possible: Number(input.possible) };
        db.prepare('INSERT INTO grade_entries (id,category_id,title,earned,possible) VALUES (@id,@category_id,@title,@earned,@possible)').run(row);
        return { ok: true, entry_id: row.id };
      }
      case 'add_link': {
        const dl = db.prepare('SELECT * FROM deadlines WHERE id = ?').get(input.deadline_id);
        if (!dl) return { ok: false, error: 'deadline_id not found.' };
        if (!input.url) return { ok: false, error: 'url is required.' };
        const row = { id: id('link'), deadline_id: input.deadline_id, label: (input.label || input.url).slice(0, 120), url: input.url };
        db.prepare('INSERT INTO links (id,deadline_id,label,url) VALUES (@id,@deadline_id,@label,@url)').run(row);
        return { ok: true, link_id: row.id };
      }
      default:
        return { ok: false, error: `Unknown tool: ${name}` };
    }
  } catch (e) {
    return { ok: false, error: e.message || 'Tool execution failed.' };
  }
}

function buildContext() {
  const courses = db.prepare('SELECT * FROM courses').all();
  const deadlines = db.prepare('SELECT * FROM deadlines ORDER BY due_date ASC').all();
  const categories = db.prepare('SELECT * FROM categories').all();
  const entries = db.prepare('SELECT * FROM grade_entries').all();
  const courseById = Object.fromEntries(courses.map((c) => [c.id, c]));

  const courseLines = courses.map((c) => `- id=${c.id} code=${c.code} name="${c.name}"`).join('\n') || 'none yet';
  const dlLines = deadlines.map((d) => {
    const c = courseById[d.course_id];
    return `- id=${d.id} course=${c ? c.code : '?'} "${d.title}" type=${d.type} due=${d.due_date} done=${!!d.done}`;
  }).join('\n') || 'none yet';
  const catLines = categories.map((cat) => {
    const c = courseById[cat.course_id];
    return `- id=${cat.id} course=${c ? c.code : '?'} "${cat.name}" weight=${cat.weight}%`;
  }).join('\n') || 'none yet';

  const gradeLines = courses.map((c) => {
    const cats = categories.filter((cat) => cat.course_id === c.id);
    if (cats.length === 0) return `- ${c.code}: no grade categories set`;
    let weightedSum = 0, weightUsed = 0;
    cats.forEach((cat) => {
      const es = entries.filter((e) => e.category_id === cat.id);
      if (es.length === 0) return;
      const earned = es.reduce((s, e) => s + e.earned, 0);
      const possible = es.reduce((s, e) => s + e.possible, 0);
      if (possible <= 0) return;
      weightedSum += (earned / possible) * 100 * cat.weight;
      weightUsed += cat.weight;
    });
    return `- ${c.code}: ${weightUsed === 0 ? 'no grades entered' : (weightedSum / weightUsed).toFixed(1) + '%'}`;
  }).join('\n') || 'no courses yet';

  return `You are the assistant embedded in Roman's engineering course hub. Today is ${new Date().toISOString().slice(0, 10)}.

You have tools that actually create and modify data: adding deadlines, logging grades, creating grade categories, attaching links, and adding whole courses. When Roman asks you to add, log, mark done, delete, or update something, USE THE TOOLS to actually do it — don't just describe what he should do himself. After acting, confirm briefly and concretely what you did (what you added, with the date or score). Always use the exact ids shown below — never invent one. If something he's referring to isn't in the lists below, ask which course or deadline he means rather than guessing.

Courses:
${courseLines}

Deadlines:
${dlLines}

Grade categories:
${catLines}

Current grades:
${gradeLines}

Be concise and direct, like a sharp study partner, not a customer-service bot.`;
}

router.get('/assistant/history', (req, res) => {
  const rows = db.prepare('SELECT role, content FROM chat_messages ORDER BY created_at ASC').all();
  res.json({ messages: rows });
});

router.delete('/assistant/history', (req, res) => {
  db.prepare('DELETE FROM chat_messages').run();
  res.json({ ok: true });
});

router.post('/assistant', async (req, res) => {
  const { message } = req.body || {};
  if (!message || !message.trim()) return res.status(400).json({ error: 'message is required.' });
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return res.status(500).json({ error: 'Server has no ANTHROPIC_API_KEY configured.' });

  const now = Date.now();
  db.prepare('INSERT INTO chat_messages (id, role, content, created_at) VALUES (?,?,?,?)').run(id('msg'), 'user', message, now);
  const history = db.prepare('SELECT role, content FROM chat_messages ORDER BY created_at ASC').all();
  let messages = history.map((m) => ({ role: m.role, content: m.content }));

  try {
    let finalText = '';
    const MAX_ROUNDS = 6;
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({
          model: 'claude-sonnet-4-6',
          max_tokens: 1536,
          system: buildContext(),
          tools: TOOLS,
          messages,
        }),
      });
      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Anthropic API error ${response.status}: ${errText.slice(0, 300)}`);
      }
      const data = await response.json();
      const textParts = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text);
      if (textParts.length) finalText = textParts.join('\n').trim();

      if (data.stop_reason !== 'tool_use') break;

      messages.push({ role: 'assistant', content: data.content });
      const toolResults = [];
      for (const block of data.content) {
        if (block.type !== 'tool_use') continue;
        const result = executeTool(block.name, block.input);
        toolResults.push({ type: 'tool_result', tool_use_id: block.id, content: JSON.stringify(result) });
      }
      messages.push({ role: 'user', content: toolResults });

      if (round === MAX_ROUNDS - 1 && !finalText) {
        finalText = 'Made those changes — check the Courses/Grades tabs for the details.';
      }
    }
    if (!finalText) finalText = '(no response)';
    db.prepare('INSERT INTO chat_messages (id, role, content, created_at) VALUES (?,?,?,?)').run(id('msg'), 'assistant', finalText, Date.now());
    res.json({ reply: finalText });
  } catch (e) {
    res.status(502).json({ error: e.message || 'Failed to reach Claude.' });
  }
});

export default router;
