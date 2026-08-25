import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'path';
import { fileURLToPath } from 'url';
import { login, logout, requireAuth, checkSession } from './auth.js';
import dataRoutes from './routes/data.js';
import fileRoutes from './routes/files.js';
import assistantRoutes from './routes/assistant.js';
import syllabusRoutes from './routes/syllabus.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(cookieParser());

app.post('/api/login', login);
app.post('/api/logout', logout);
app.get('/api/session', checkSession);

app.use('/api', requireAuth, dataRoutes);
app.use('/api', requireAuth, fileRoutes);
app.use('/api', requireAuth, assistantRoutes);
app.use('/api', requireAuth, syllabusRoutes);

app.use((err, req, res, next) => {
  if (err && err.message && err.message.includes('File too large')) {
    return res.status(413).json({ error: 'File is too large (25MB limit).' });
  }
  if (err && err.message && err.message.includes('Only PDF files')) {
    return res.status(400).json({ error: err.message });
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong.' });
});

const clientDist = path.join(__dirname, '..', 'client', 'dist');
app.use(express.static(clientDist));
app.get('*', (req, res) => {
  if (req.path.startsWith('/api')) return res.status(404).json({ error: 'Not found.' });
  res.sendFile(path.join(clientDist, 'index.html'));
});

app.listen(PORT, () => console.log(`Hub server listening on :${PORT}`));
