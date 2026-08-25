import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Plus, Trash2, Wand2, Check, Link2, ExternalLink, Send, Loader2,
  AlertTriangle, Clock, ChevronDown, ChevronRight, RotateCcw,
  Gauge, BookOpen, TrendingUp, Sparkles, GraduationCap, X, StickyNote,
  Paperclip, LogOut, FileText,
} from 'lucide-react';
import { api } from './api.js';
import Login from './Login.jsx';

const PALETTE = [
  { name: 'Teal', value: '#0EA5A0' }, { name: 'Blue', value: '#3B6CF6' },
  { name: 'Amber', value: '#D89614' }, { name: 'Rose', value: '#E5484D' },
  { name: 'Violet', value: '#8256E0' }, { name: 'Green', value: '#4B9B5F' },
];
const TYPE_META = {
  exam: { label: 'Exam', Icon: AlertTriangle }, quiz: { label: 'Quiz', Icon: Clock },
  assignment: { label: 'Assignment', Icon: BookOpen }, project: { label: 'Project', Icon: BookOpen },
  reading: { label: 'Reading', Icon: BookOpen }, other: { label: 'Other', Icon: Clock },
};
const NAV = [
  { key: 'overview', label: 'Overview', Icon: Gauge }, { key: 'courses', label: 'Courses', Icon: BookOpen },
  { key: 'grades', label: 'Grades', Icon: TrendingUp }, { key: 'assistant', label: 'Assistant', Icon: Sparkles },
];
const TODAY = new Date(); TODAY.setHours(0, 0, 0, 0);

function parseISODate(s) {
  if (!s) return null;
  const parts = s.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  return Number.isNaN(dt.getTime()) ? null : dt;
}
function daysUntil(dateStr) { const dt = parseISODate(dateStr); if (!dt) return null; return Math.round((dt.getTime() - TODAY.getTime()) / 86400000); }
function formatDate(dateStr) { const dt = parseISODate(dateStr); return dt ? dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—'; }
function countdownLabel(days) {
  if (days === null) return { text: '—', tone: 'muted' };
  if (days < 0) return { text: `${Math.abs(days)}D OVER`, tone: 'danger' };
  if (days === 0) return { text: 'TODAY', tone: 'danger' };
  if (days === 1) return { text: 'TOMRW', tone: 'warn' };
  if (days <= 6) return { text: `${days}D`, tone: 'warn' };
  return { text: `${days}D`, tone: 'ok' };
}
function toNum(v) { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; }
function fmtSize(bytes) { if (bytes < 1024) return `${bytes}B`; if (bytes < 1048576) return `${(bytes / 1024).toFixed(0)}KB`; return `${(bytes / 1048576).toFixed(1)}MB`; }
function courseGrade(course) {
  if (!course.categories || course.categories.length === 0) return null;
  let weightedSum = 0, weightUsed = 0;
  course.categories.forEach((cat) => {
    if (!cat.entries || cat.entries.length === 0) return;
    const earned = cat.entries.reduce((s, e) => s + toNum(e.earned), 0);
    const possible = cat.entries.reduce((s, e) => s + toNum(e.possible), 0);
    if (possible <= 0) return;
    weightedSum += (earned / possible) * 100 * toNum(cat.weight);
    weightUsed += toNum(cat.weight);
  });
  return weightUsed === 0 ? null : weightedSum / weightUsed;
}
function categoryAvg(cat) {
  if (!cat.entries || cat.entries.length === 0) return null;
  const earned = cat.entries.reduce((s, e) => s + toNum(e.earned), 0);
  const possible = cat.entries.reduce((s, e) => s + toNum(e.possible), 0);
  return possible <= 0 ? null : (earned / possible) * 100;
}

export default function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [loggedIn, setLoggedIn] = useState(false);
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [globalError, setGlobalError] = useState('');
  const [view, setView] = useState('overview');

  const [selectedCourseId, setSelectedCourseId] = useState(null);
  const [expanded, setExpanded] = useState(new Set());
  const [showAddCourse, setShowAddCourse] = useState(false);
  const [nc, setNc] = useState({ name: '', code: '', color: PALETTE[0].value });
  const [syllabusText, setSyllabusText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState('');
  const [parseNotice, setParseNotice] = useState('');
  const [showManualAdd, setShowManualAdd] = useState(false);
  const [md, setMd] = useState({ title: '', type: 'assignment', date: '', weight: '' });
  const [linkDraft, setLinkDraft] = useState({});
  const [catDraft, setCatDraft] = useState({ name: '', weight: '' });
  const [entryDraft, setEntryDraft] = useState({});
  const [expandedCats, setExpandedCats] = useState(new Set());
  const [showDone, setShowDone] = useState(false);
  const [uploadingIds, setUploadingIds] = useState(new Set());
  const fileInputRefs = useRef({});
  const syllabusPdfRef = useRef(null);

  const [chat, setChat] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const chatEndRef = useRef(null);

  const withError = useCallback(async (fn) => {
    try { await fn(); }
    catch (e) {
      if (e.unauthenticated) { setLoggedIn(false); return; }
      setGlobalError(e.message || 'Something went wrong.');
      setTimeout(() => setGlobalError(''), 4000);
    }
  }, []);

  const refresh = useCallback(() => withError(async () => {
    const data = await api.getState();
    setCourses(data.courses);
  }), [withError]);

  useEffect(() => {
    api.session().then((s) => { setLoggedIn(!!s.loggedIn); setAuthChecked(true); }).catch(() => setAuthChecked(true));
  }, []);

  useEffect(() => {
    if (!loggedIn) return;
    setLoading(true);
    Promise.all([
      api.getState().then((d) => setCourses(d.courses)),
      api.chatHistory().then((d) => setChat(d.messages)),
    ]).catch((e) => setGlobalError(e.message || 'Failed to load.')).finally(() => setLoading(false));
  }, [loggedIn]);

  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [chat, chatLoading]);

  const courseById = (id) => courses.find((c) => c.id === id);

  const addCourse = () => withError(async () => {
    if (!nc.name.trim()) return;
    const course = await api.addCourse({ name: nc.name.trim(), code: nc.code.trim().toUpperCase() || 'GEN', color: nc.color });
    await refresh();
    setNc({ name: '', code: '', color: PALETTE[courses.length % PALETTE.length].value });
    setShowAddCourse(false);
    setSelectedCourseId(course.id);
  });
  const deleteCourse = (id) => withError(async () => { await api.deleteCourse(id); if (selectedCourseId === id) setSelectedCourseId(null); await refresh(); });
  const deleteDeadline = (id) => withError(async () => { await api.deleteDeadline(id); await refresh(); });
  const toggleDone = (d) => withError(async () => { await api.patchDeadline(d.id, { done: !d.done }); await refresh(); });
  const toggleExpand = (id) => setExpanded((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const updateNotes = (id, notes) => withError(async () => { await api.patchDeadline(id, { notes }); });
  const saveNotesBlur = (id, notes) => withError(async () => { await api.patchDeadline(id, { notes }); await refresh(); });

  const addLink = (deadlineId) => withError(async () => {
    const draft = linkDraft[deadlineId];
    if (!draft || !draft.url || !draft.url.trim()) return;
    await api.addLink(deadlineId, { label: (draft.label || draft.url).trim(), url: draft.url.trim() });
    setLinkDraft((p) => ({ ...p, [deadlineId]: { label: '', url: '' } }));
    await refresh();
  });
  const deleteLink = (id) => withError(async () => { await api.deleteLink(id); await refresh(); });

  const uploadFile = (deadlineId, file) => withError(async () => {
    setUploadingIds((p) => new Set(p).add(deadlineId));
    try { await api.uploadFile(deadlineId, file); await refresh(); }
    finally { setUploadingIds((p) => { const n = new Set(p); n.delete(deadlineId); return n; }); }
  });
  const deleteFile = (id) => withError(async () => { await api.deleteFile(id); await refresh(); });

  const addManualDeadline = () => withError(async () => {
    if (!md.title.trim() || !md.date || !selectedCourseId) return;
    await api.addDeadline(selectedCourseId, { title: md.title.trim(), type: md.type, dueDate: md.date, weight: md.weight.trim() });
    setMd({ title: '', type: 'assignment', date: '', weight: '' });
    setShowManualAdd(false);
    await refresh();
  });

  const parseSyllabus = () => withError(async () => {
    if (!syllabusText.trim() || !selectedCourseId) return;
    setParsing(true); setParseError(''); setParseNotice('');
    try {
      const result = await api.parseSyllabus(selectedCourseId, syllabusText);
      setSyllabusText('');
      setParseNotice(result.count === 0 ? 'No dated deadlines found. Add them manually below, or try a different section.' : `Pulled ${result.count} deadline${result.count === 1 ? '' : 's'} in.`);
      await refresh();
    } catch (e) {
      setParseError(e.message || 'Parsing failed.');
    } finally { setParsing(false); }
  });

  const parseSyllabusPdf = (file) => withError(async () => {
    if (!file || !selectedCourseId) return;
    setParsing(true); setParseError(''); setParseNotice('');
    try {
      const result = await api.parseSyllabusPdf(selectedCourseId, file);
      setParseNotice(result.count === 0 ? 'No dated deadlines found in that PDF. Add them manually below, or try pasting the schedule as text.' : `Pulled ${result.count} deadline${result.count === 1 ? '' : 's'} from the PDF.`);
      await refresh();
    } catch (e) {
      setParseError(e.message || 'PDF parsing failed.');
    } finally { setParsing(false); }
  });

  const addCategory = (courseId) => withError(async () => {
    if (!catDraft.name.trim() || !catDraft.weight) return;
    await api.addCategory(courseId, { name: catDraft.name.trim(), weight: toNum(catDraft.weight) });
    setCatDraft({ name: '', weight: '' });
    await refresh();
  });
  const deleteCategory = (id) => withError(async () => { await api.deleteCategory(id); await refresh(); });
  const addEntry = (categoryId) => withError(async () => {
    const draft = entryDraft[categoryId];
    if (!draft || !draft.title || !draft.earned || !draft.possible) return;
    await api.addEntry(categoryId, { title: draft.title.trim(), earned: toNum(draft.earned), possible: toNum(draft.possible) });
    setEntryDraft((p) => ({ ...p, [categoryId]: { title: '', earned: '', possible: '' } }));
    await refresh();
  });
  const deleteEntry = (id) => withError(async () => { await api.deleteEntry(id); await refresh(); });
  const toggleCat = (id) => setExpandedCats((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const sendChat = () => withError(async () => {
    if (!chatInput.trim() || chatLoading) return;
    const text = chatInput.trim();
    setChat((p) => [...p, { role: 'user', content: text }]);
    setChatInput('');
    setChatLoading(true);
    try {
      const { reply } = await api.sendChat(text);
      setChat((p) => [...p, { role: 'assistant', content: reply }]);
      await refresh();
    } catch (e) {
      setChat((p) => [...p, { role: 'assistant', content: "Couldn't reach the model — check the server's API key and try again." }]);
    } finally { setChatLoading(false); }
  });

  const resetAll = () => withError(async () => {
    if (!window.confirm('Delete every course, deadline, and grade? This cannot be undone.')) return;
    for (const c of courses) await api.deleteCourse(c.id);
    setSelectedCourseId(null);
    await refresh();
  });

  const logout = () => withError(async () => { await api.logout(); setLoggedIn(false); });

  const allDeadlines = courses.flatMap((c) => (c.deadlines || []).map((d) => ({ ...d, courseId: c.id })));
  const openDeadlines = allDeadlines.filter((d) => !d.done).sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1));
  const overdueCount = openDeadlines.filter((d) => daysUntil(d.dueDate) < 0).length;
  const nextDeadline = openDeadlines[0];
  const gradedCourses = courses.map((c) => ({ c, g: courseGrade(c) })).filter((x) => x.g !== null);
  const avgGrade = gradedCourses.length ? gradedCourses.reduce((s, x) => s + x.g, 0) / gradedCourses.length : null;
  const selectedCourse = selectedCourseId ? courseById(selectedCourseId) : null;

  function DeadlineRow({ d, showCourse }) {
    const course = courseById(d.courseId);
    const days = daysUntil(d.dueDate);
    const cd = countdownLabel(days);
    const meta = TYPE_META[d.type] || TYPE_META.other;
    const isOpen = expanded.has(d.id);
    const draft = linkDraft[d.id] || { label: '', url: '' };
    const isUploading = uploadingIds.has(d.id);
    return (
      <div className="d-row" style={{ '--c': course ? course.color : '#C7CBD1' }}>
        <div className="d-main">
          <div className={`d-check ${d.done ? 'on' : ''}`} onClick={() => toggleDone(d)}>{d.done && <Check size={12} color="#fff" />}</div>
          <div className="d-body" onClick={() => toggleExpand(d.id)}>
            <div className="d-top">
              {showCourse && course && <span className="chip" style={{ background: course.color }}>{course.code}</span>}
              <span className="d-title" style={d.done ? { textDecoration: 'line-through', color: 'var(--ink-muted)' } : undefined}>{d.title}</span>
            </div>
            <div className="d-meta"><meta.Icon size={11} /> {meta.label}{d.weight ? ` · ${d.weight}` : ''}{(d.links || []).length + (d.files || []).length > 0 ? ` · ${(d.links || []).length + (d.files || []).length} attached` : ''}</div>
          </div>
          <div className="d-right"><div className={`mono d-count tone-${cd.tone}`}>{cd.text}</div><div className="mono d-date">{formatDate(d.dueDate)}</div></div>
          <button className="icon-btn" onClick={() => toggleExpand(d.id)}>{isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button>
          <button className="icon-btn danger" onClick={() => deleteDeadline(d.id)}><Trash2 size={14} /></button>
        </div>
        {isOpen && (
          <div className="d-expand">
            <label className="field-label"><StickyNote size={11} /> Notes</label>
            <textarea className="notes-area" defaultValue={d.notes || ''} onChange={(e) => updateNotes(d.id, e.target.value)} onBlur={(e) => saveNotesBlur(d.id, e.target.value)} placeholder="Add notes for this one…" />

            <label className="field-label" style={{ marginTop: 10 }}><Paperclip size={11} /> Files</label>
            {(d.files || []).map((f) => (
              <div className="link-row" key={f.id}>
                <a href={api.fileUrl(f.id)} className="link-pill"><FileText size={11} /> {f.name} <span style={{ opacity: 0.6 }}>({fmtSize(f.size)})</span></a>
                <button className="icon-btn danger" onClick={() => deleteFile(f.id)}><X size={12} /></button>
              </div>
            ))}
            <div className="row" style={{ marginTop: 6 }}>
              <input type="file" style={{ display: 'none' }} ref={(el) => { fileInputRefs.current[d.id] = el; }}
                onChange={(e) => { const f = e.target.files[0]; if (f) uploadFile(d.id, f); e.target.value = ''; }} />
              <button className="btn ghost" disabled={isUploading} onClick={() => fileInputRefs.current[d.id]?.click()}>
                {isUploading ? <Loader2 size={13} /> : <Paperclip size={13} />} {isUploading ? 'Uploading…' : 'Attach file'}
              </button>
              <span style={{ fontSize: 11, color: 'var(--ink-muted)', flex: 2 }}>up to 25MB</span>
            </div>

            <label className="field-label" style={{ marginTop: 10 }}><Link2 size={11} /> Resources</label>
            {(d.links || []).map((l) => (
              <div className="link-row" key={l.id}>
                <a href={l.url} target="_blank" rel="noreferrer" className="link-pill"><ExternalLink size={11} /> {l.label}</a>
                <button className="icon-btn danger" onClick={() => deleteLink(l.id)}><X size={12} /></button>
              </div>
            ))}
            <div className="row" style={{ marginTop: 6 }}>
              <input placeholder="Label (optional)" value={draft.label} onChange={(e) => setLinkDraft((p) => ({ ...p, [d.id]: { ...draft, label: e.target.value } }))} />
              <input placeholder="https://…" value={draft.url} onChange={(e) => setLinkDraft((p) => ({ ...p, [d.id]: { ...draft, url: e.target.value } }))} />
              <button className="btn ghost" onClick={() => addLink(d.id)}><Plus size={13} /> Add link</button>
            </div>
          </div>
        )}
      </div>
    );
  }

  function InstrumentCard({ label, value, sub, tone }) {
    return (
      <div className={`instrument tone-${tone || 'ink'}`}>
        <div className="instrument-ticks" />
        <div className="instrument-label">{label}</div>
        <div className="instrument-value mono">{value}</div>
        {sub && <div className="instrument-sub">{sub}</div>}
      </div>
    );
  }

  if (!authChecked) return <div className="hub-loading">Loading…</div>;
  if (!loggedIn) return <Login onSuccess={() => setLoggedIn(true)} />;

  return (
    <div className="hub-root">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500;600;700&display=swap');
        .hub-loading { min-height: 100vh; display: flex; align-items: center; justify-content: center; font-family: sans-serif; color: #6B7280; }
        .hub-root {
          --bg: #F7F8FA; --surface: #FFFFFF; --surface-2: #F1F3F6; --line: #E3E6EA;
          --ink: #12161C; --ink-muted: #6B7280; --teal: #0EA5A0; --blue: #3B6CF6;
          --amber: #B9790C; --red: #D5484D;
          font-family: 'IBM Plex Sans', sans-serif; background: var(--bg); color: var(--ink);
          min-height: 100vh; display: flex; width: 100%;
          background-image: linear-gradient(var(--line) 1px, transparent 1px), linear-gradient(90deg, var(--line) 1px, transparent 1px);
          background-size: 40px 40px; background-attachment: local;
        }
        .hub-root * { box-sizing: border-box; }
        .mono { font-family: 'IBM Plex Mono', monospace; }
        .toast { position: fixed; top: 16px; right: 16px; background: var(--red); color: #fff; padding: 10px 16px; border-radius: 8px; font-size: 13px; z-index: 50; }

        .rail { width: 208px; flex-shrink: 0; background: var(--surface); border-right: 1px solid var(--line); padding: 20px 12px; display: flex; flex-direction: column; gap: 18px; min-height: 100vh; }
        .brand { display: flex; align-items: center; gap: 8px; padding: 0 6px 14px; border-bottom: 1px solid var(--line); }
        .brand-title { font-family: 'Space Grotesk'; font-weight: 700; font-size: 17px; letter-spacing: -0.01em; }
        .nav { display: flex; flex-direction: column; gap: 3px; }
        .nav-item { display: flex; align-items: center; gap: 10px; padding: 9px 10px; border-radius: 6px; border: none; background: transparent; cursor: pointer; font-family: 'IBM Plex Sans'; font-size: 13.5px; color: var(--ink-muted); text-align: left; }
        .nav-item:hover { background: var(--surface-2); color: var(--ink); }
        .nav-item.active { background: var(--ink); color: #fff; }
        .rail-foot { margin-top: auto; border-top: 1px solid var(--line); padding-top: 10px; display: flex; flex-direction: column; gap: 6px; }

        .btn { font-family: 'IBM Plex Sans'; font-size: 13px; font-weight: 500; border: 1px solid var(--line); background: var(--surface); color: var(--ink); padding: 8px 12px; border-radius: 6px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
        .btn:hover { background: var(--surface-2); }
        .btn:disabled { opacity: 0.45; cursor: not-allowed; }
        .btn.primary { background: var(--ink); border-color: var(--ink); color: #fff; }
        .btn.primary:hover { background: #262b33; }
        .btn.ghost { border-color: transparent; background: transparent; color: var(--ink-muted); }
        .btn.ghost:hover { color: var(--ink); background: var(--surface-2); }
        .btn.full { width: 100%; justify-content: center; }
        .icon-btn { border: none; background: transparent; color: var(--ink-muted); cursor: pointer; padding: 5px; border-radius: 5px; display: flex; }
        .icon-btn:hover { background: var(--surface-2); color: var(--ink); }
        .icon-btn.danger:hover { color: var(--red); }

        .main { flex: 1; padding: 30px 38px 60px; max-width: 1040px; }
        .page-title { font-family: 'Space Grotesk'; font-size: 24px; font-weight: 700; margin-bottom: 3px; }
        .page-sub { font-size: 13px; color: var(--ink-muted); margin-bottom: 22px; }

        .instrument-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 26px; }
        .instrument { position: relative; background: var(--surface); border: 1px solid var(--line); border-radius: 8px; padding: 14px 16px; overflow: hidden; }
        .instrument-ticks { position: absolute; left: 0; top: 0; bottom: 0; width: 4px; background-image: repeating-linear-gradient(180deg, var(--line) 0 2px, transparent 2px 6px); }
        .instrument-label { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--ink-muted); margin-bottom: 6px; }
        .instrument-value { font-size: 22px; font-weight: 700; }
        .instrument.tone-danger .instrument-value { color: var(--red); }
        .instrument.tone-warn .instrument-value { color: var(--amber); }
        .instrument.tone-teal .instrument-value { color: var(--teal); }
        .instrument-sub { font-size: 11px; color: var(--ink-muted); margin-top: 3px; }

        .panel { background: var(--surface); border: 1px solid var(--line); border-radius: 8px; padding: 16px; margin-bottom: 16px; }
        .panel-title { font-size: 12px; color: var(--ink-muted); margin-bottom: 10px; display: flex; align-items: center; gap: 6px; text-transform: uppercase; letter-spacing: 0.05em; }

        textarea, input, select { font-family: 'IBM Plex Sans'; font-size: 13.5px; background: var(--surface-2); border: 1px solid var(--line); color: var(--ink); border-radius: 6px; padding: 9px 10px; width: 100%; }
        textarea { min-height: 100px; resize: vertical; font-family: 'IBM Plex Mono'; font-size: 12.5px; }
        .notes-area { min-height: 60px; }
        input:focus, textarea:focus, select:focus { outline: 2px solid var(--blue); outline-offset: 1px; background: var(--surface); }
        .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
        .row > * { flex: 1; min-width: 110px; }
        .field-label { font-size: 11px; color: var(--ink-muted); margin-bottom: 4px; display: flex; align-items: center; gap: 4px; }
        .swatches { display: flex; gap: 8px; }
        .swatch { width: 20px; height: 20px; border-radius: 5px; cursor: pointer; border: 2px solid transparent; }
        .swatch.selected { border-color: var(--ink); }
        .notice { font-size: 12.5px; margin-top: 8px; }
        .notice.error { color: var(--red); }
        .notice.info { color: var(--teal); }

        .course-chips { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 20px; }
        .course-chip-btn { display: flex; align-items: center; gap: 7px; padding: 7px 12px; border-radius: 20px; border: 1px solid var(--line); background: var(--surface); cursor: pointer; font-size: 13px; }
        .course-chip-btn.active { background: var(--ink); color: #fff; border-color: var(--ink); }
        .cdot { width: 8px; height: 8px; border-radius: 50%; }

        .group-label { display: flex; align-items: center; gap: 8px; margin: 18px 0 8px; }
        .group-label span { font-size: 11px; color: var(--ink-muted); text-transform: uppercase; letter-spacing: 0.07em; }
        .group-line { flex: 1; height: 1px; background: var(--line); }

        .d-row { background: var(--surface); border: 1px solid var(--line); border-left: 3px solid var(--c); border-radius: 7px; margin-bottom: 7px; }
        .d-main { display: flex; align-items: center; gap: 12px; padding: 11px 12px; }
        .d-check { width: 20px; height: 20px; border-radius: 5px; border: 1.5px solid var(--line); display: flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0; }
        .d-check.on { background: var(--teal); border-color: var(--teal); }
        .d-body { flex: 1; min-width: 0; cursor: pointer; }
        .d-top { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
        .chip { font-family: 'IBM Plex Mono'; font-size: 10px; padding: 1px 6px; border-radius: 4px; color: #fff; font-weight: 600; }
        .d-title { font-size: 14px; font-weight: 500; }
        .d-meta { font-size: 11.5px; color: var(--ink-muted); display: flex; gap: 5px; align-items: center; margin-top: 2px; }
        .d-right { text-align: right; flex-shrink: 0; }
        .d-count { font-weight: 700; font-size: 13px; }
        .d-count.tone-danger { color: var(--red); }
        .d-count.tone-warn { color: var(--amber); }
        .d-count.tone-ok { color: var(--ink-muted); }
        .d-date { font-size: 10.5px; color: var(--ink-muted); }
        .d-expand { padding: 4px 14px 14px 46px; border-top: 1px dashed var(--line); }
        .link-row { display: flex; align-items: center; gap: 8px; margin-top: 6px; }
        .link-pill { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; background: var(--surface-2); padding: 4px 9px; border-radius: 20px; color: var(--blue); text-decoration: none; }

        .empty { text-align: center; padding: 46px 20px; color: var(--ink-muted); }
        .empty-title { font-family: 'Space Grotesk'; font-size: 15px; color: var(--ink); margin-bottom: 5px; font-weight: 600; }
        .empty-sub { font-size: 13px; max-width: 360px; margin: 0 auto; }
        .done-toggle { display: flex; align-items: center; gap: 6px; cursor: pointer; color: var(--ink-muted); font-size: 12.5px; margin-top: 20px; }

        .grade-card { background: var(--surface); border: 1px solid var(--line); border-radius: 8px; padding: 16px; margin-bottom: 14px; }
        .grade-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
        .grade-head-left { display: flex; align-items: center; gap: 8px; }
        .grade-course-name { font-family: 'Space Grotesk'; font-weight: 600; font-size: 15px; }
        .grade-big { font-family: 'IBM Plex Mono'; font-size: 24px; font-weight: 700; }
        .cat-row { border-top: 1px solid var(--line); padding: 10px 0; }
        .cat-head { display: flex; align-items: center; gap: 10px; cursor: pointer; }
        .cat-name { flex: 1; font-size: 13.5px; font-weight: 500; }
        .cat-weight { font-size: 11.5px; color: var(--ink-muted); font-family: 'IBM Plex Mono'; }
        .cat-avg { font-family: 'IBM Plex Mono'; font-size: 13.5px; font-weight: 600; min-width: 52px; text-align: right; }
        .entry-row { display: flex; align-items: center; gap: 10px; padding: 5px 0 5px 22px; font-size: 12.5px; color: var(--ink-muted); }
        .entry-row .et { flex: 1; }
        .entry-row .es { font-family: 'IBM Plex Mono'; }

        .chat-wrap { display: flex; flex-direction: column; height: calc(100vh - 130px); background: var(--surface); border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
        .chat-log { flex: 1; overflow-y: auto; padding: 20px; display: flex; flex-direction: column; gap: 14px; }
        .msg { max-width: 78%; padding: 10px 13px; border-radius: 10px; font-size: 13.5px; line-height: 1.5; white-space: pre-wrap; }
        .msg.user { align-self: flex-end; background: var(--ink); color: #fff; border-bottom-right-radius: 3px; }
        .msg.assistant { align-self: flex-start; background: var(--surface-2); border-bottom-left-radius: 3px; }
        .chat-input-bar { display: flex; gap: 8px; padding: 12px; border-top: 1px solid var(--line); }
        .chat-input-bar textarea { min-height: 42px; max-height: 120px; font-family: 'IBM Plex Sans'; font-size: 13.5px; }
        .chat-empty { margin: auto; text-align: center; color: var(--ink-muted); }

        @media (max-width: 780px) {
          .hub-root { flex-direction: column; }
          .rail { width: 100%; min-height: auto; flex-direction: row; align-items: center; border-right: none; border-bottom: 1px solid var(--line); overflow-x: auto; }
          .brand { border-bottom: none; border-right: 1px solid var(--line); padding: 0 12px 0 0; flex-shrink: 0; }
          .nav { flex-direction: row; }
          .rail-foot { margin-top: 0; border-top: none; padding-top: 0; flex-shrink: 0; flex-direction: row; }
          .main { padding: 20px; }
          .instrument-grid { grid-template-columns: repeat(2, 1fr); }
        }
      `}</style>

      {globalError && <div className="toast">{globalError}</div>}

      <aside className="rail">
        <div className="brand"><GraduationCap size={20} /><span className="brand-title">Hub</span></div>
        <div className="nav">
          {NAV.map((n) => (
            <button key={n.key} className={`nav-item ${view === n.key ? 'active' : ''}`} onClick={() => setView(n.key)}>
              <n.Icon size={16} /> {n.label}
            </button>
          ))}
        </div>
        <div className="rail-foot">
          <button className="btn ghost full" onClick={resetAll}><RotateCcw size={12} /> Clear all data</button>
          <button className="btn ghost full" onClick={logout}><LogOut size={12} /> Log out</button>
        </div>
      </aside>

      <main className="main">
        {loading ? (
          <div className="empty"><Loader2 size={20} /><div style={{ marginTop: 10 }}>Loading…</div></div>
        ) : (
          <>
            {view === 'overview' && (
              <>
                <div className="page-title">Overview</div>
                <div className="page-sub">Where the semester stands right now.</div>
                <div className="instrument-grid">
                  <InstrumentCard label="Next Due" value={nextDeadline ? countdownLabel(daysUntil(nextDeadline.dueDate)).text : '—'} sub={nextDeadline ? nextDeadline.title : 'nothing logged'} tone={nextDeadline ? countdownLabel(daysUntil(nextDeadline.dueDate)).tone : 'ink'} />
                  <InstrumentCard label="Open Items" value={openDeadlines.length} sub="across all courses" />
                  <InstrumentCard label="Overdue" value={overdueCount} sub={overdueCount ? 'needs attention' : 'clear'} tone={overdueCount ? 'danger' : 'teal'} />
                  <InstrumentCard label="Avg Grade" value={avgGrade === null ? '—' : `${avgGrade.toFixed(1)}%`} sub={`${gradedCourses.length}/${courses.length} courses graded`} tone="teal" />
                </div>
                {courses.length === 0 ? (
                  <div className="empty"><div className="empty-title">No courses yet</div><div className="empty-sub">Head to Courses to add your first class and paste in a syllabus.</div></div>
                ) : (
                  <>
                    <div className="group-label"><span>Up Next</span><div className="group-line" /></div>
                    {openDeadlines.length === 0 && <div className="empty"><div className="empty-sub">Nothing open. Add deadlines from a course page.</div></div>}
                    {openDeadlines.slice(0, 6).map((d) => <DeadlineRow key={d.id} d={d} showCourse />)}
                  </>
                )}
              </>
            )}

            {view === 'courses' && (
              <>
                <div className="page-title">Courses</div>
                <div className="page-sub">Syllabi, deadlines, files, and links per class.</div>
                <div className="course-chips">
                  {courses.map((c) => (
                    <button key={c.id} className={`course-chip-btn ${selectedCourseId === c.id ? 'active' : ''}`} onClick={() => setSelectedCourseId(c.id)}>
                      <span className="cdot" style={{ background: c.color }} /> {c.code}
                    </button>
                  ))}
                  <button className="btn ghost" onClick={() => setShowAddCourse((s) => !s)}><Plus size={14} /> Add course</button>
                </div>

                {showAddCourse && (
                  <div className="panel">
                    <div className="row" style={{ marginBottom: 10 }}>
                      <input placeholder="Course name, e.g. Fluid Mechanics" value={nc.name} onChange={(e) => setNc({ ...nc, name: e.target.value })} />
                      <input placeholder="Code, e.g. MFGT 301" value={nc.code} onChange={(e) => setNc({ ...nc, code: e.target.value })} />
                    </div>
                    <div className="swatches" style={{ marginBottom: 12 }}>
                      {PALETTE.map((p) => <div key={p.value} className={`swatch ${nc.color === p.value ? 'selected' : ''}`} style={{ background: p.value }} onClick={() => setNc({ ...nc, color: p.value })} title={p.name} />)}
                    </div>
                    <div className="row"><button className="btn primary" onClick={addCourse}><Check size={14} /> Add course</button><button className="btn ghost" onClick={() => setShowAddCourse(false)}>Cancel</button></div>
                  </div>
                )}

                {!selectedCourse && courses.length > 0 && <div className="empty"><div className="empty-sub">Pick a course above to open its page.</div></div>}
                {courses.length === 0 && !showAddCourse && <div className="empty"><div className="empty-title">No courses yet</div><div className="empty-sub">Add your first class to start pulling in deadlines.</div></div>}

                {selectedCourse && (
                  <>
                    <div className="panel" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span className="cdot" style={{ background: selectedCourse.color, width: 12, height: 12 }} />
                        <span className="grade-course-name">{selectedCourse.code} — {selectedCourse.name}</span>
                      </div>
                      <button className="btn ghost" onClick={() => deleteCourse(selectedCourse.id)}><Trash2 size={13} /> Remove course</button>
                    </div>

                    <div className="panel">
                      <div className="panel-title"><Wand2 size={13} /> Pull deadlines from a syllabus</div>
                      <input type="file" accept="application/pdf" style={{ display: 'none' }} ref={syllabusPdfRef}
                        onChange={(e) => { const f = e.target.files[0]; if (f) parseSyllabusPdf(f); e.target.value = ''; }} />
                      <div className="row" style={{ marginBottom: 10 }}>
                        <button className="btn primary" disabled={parsing} onClick={() => syllabusPdfRef.current?.click()}>
                          {parsing ? <Loader2 size={14} /> : <FileText size={14} />} {parsing ? 'Reading…' : 'Upload a PDF'}
                        </button>
                        <span style={{ fontSize: 11, color: 'var(--ink-muted)', flex: 2 }}>reads the actual PDF, up to 25MB</span>
                      </div>
                      <div className="panel-title" style={{ marginTop: 4 }}>or paste the text</div>
                      <textarea value={syllabusText} onChange={(e) => setSyllabusText(e.target.value)} placeholder="Paste the assignment schedule, exam dates, or the whole syllabus…" />
                      <div className="row" style={{ marginTop: 10 }}>
                        <button className="btn" disabled={!syllabusText.trim() || parsing} onClick={parseSyllabus}>
                          {parsing ? <Loader2 size={14} /> : <Wand2 size={14} />} {parsing ? 'Reading…' : 'Pull deadlines from text'}
                        </button>
                        <button className="btn ghost" onClick={() => setShowManualAdd((s) => !s)}><Plus size={14} /> Add one manually</button>
                      </div>
                      {parseError && <div className="notice error">{parseError}</div>}
                      {parseNotice && <div className="notice info">{parseNotice}</div>}
                      {showManualAdd && (
                        <div style={{ marginTop: 14, borderTop: '1px solid var(--line)', paddingTop: 14 }}>
                          <div className="row" style={{ marginBottom: 8 }}>
                            <input placeholder="Title" value={md.title} onChange={(e) => setMd({ ...md, title: e.target.value })} />
                            <select value={md.type} onChange={(e) => setMd({ ...md, type: e.target.value })}>{Object.entries(TYPE_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
                          </div>
                          <div className="row">
                            <input type="date" value={md.date} onChange={(e) => setMd({ ...md, date: e.target.value })} />
                            <input placeholder="Weight (optional)" value={md.weight} onChange={(e) => setMd({ ...md, weight: e.target.value })} />
                            <button className="btn primary" disabled={!md.title.trim() || !md.date} onClick={addManualDeadline}><Check size={14} /> Add</button>
                          </div>
                        </div>
                      )}
                    </div>

                    {(() => {
                      const open = (selectedCourse.deadlines || []).filter((d) => !d.done).sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1)).map((d) => ({ ...d, courseId: selectedCourse.id }));
                      const done = (selectedCourse.deadlines || []).filter((d) => d.done).map((d) => ({ ...d, courseId: selectedCourse.id }));
                      return (
                        <>
                          {open.length === 0 && done.length === 0 && <div className="empty"><div className="empty-sub">Nothing on this course yet.</div></div>}
                          {open.map((d) => <DeadlineRow key={d.id} d={d} />)}
                          {done.length > 0 && (
                            <>
                              <div className="done-toggle" onClick={() => setShowDone((s) => !s)}>{showDone ? <ChevronDown size={13} /> : <ChevronRight size={13} />} Done ({done.length})</div>
                              {showDone && done.map((d) => <DeadlineRow key={d.id} d={d} />)}
                            </>
                          )}
                        </>
                      );
                    })()}
                  </>
                )}
              </>
            )}

            {view === 'grades' && (
              <>
                <div className="page-title">Grades</div>
                <div className="page-sub">Set weighted categories per course, log scores as they come in.</div>
                {courses.length === 0 && <div className="empty"><div className="empty-title">No courses yet</div><div className="empty-sub">Add courses from the Courses tab first.</div></div>}
                {courses.map((c) => {
                  const grade = courseGrade(c);
                  return (
                    <div className="grade-card" key={c.id}>
                      <div className="grade-head">
                        <div className="grade-head-left"><span className="cdot" style={{ background: c.color, width: 11, height: 11 }} /><span className="grade-course-name">{c.code} — {c.name}</span></div>
                        <div className="grade-big" style={{ color: grade === null ? 'var(--ink-muted)' : 'var(--teal)' }}>{grade === null ? '—' : `${grade.toFixed(1)}%`}</div>
                      </div>
                      {(c.categories || []).map((cat) => {
                        const avg = categoryAvg(cat);
                        const isOpen = expandedCats.has(cat.id);
                        const draft = entryDraft[cat.id] || { title: '', earned: '', possible: '' };
                        return (
                          <div className="cat-row" key={cat.id}>
                            <div className="cat-head" onClick={() => toggleCat(cat.id)}>
                              {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                              <span className="cat-name">{cat.name}</span>
                              <span className="cat-weight">{cat.weight}%</span>
                              <span className="cat-avg">{avg === null ? '—' : `${avg.toFixed(1)}%`}</span>
                              <button className="icon-btn danger" onClick={(e) => { e.stopPropagation(); deleteCategory(cat.id); }}><Trash2 size={13} /></button>
                            </div>
                            {isOpen && (
                              <div>
                                {(cat.entries || []).map((en) => (
                                  <div className="entry-row" key={en.id}>
                                    <span className="et">{en.title}</span>
                                    <span className="es">{en.earned}/{en.possible}</span>
                                    <button className="icon-btn danger" onClick={() => deleteEntry(en.id)}><X size={12} /></button>
                                  </div>
                                ))}
                                <div className="row" style={{ marginLeft: 22, marginTop: 6 }}>
                                  <input placeholder="Item, e.g. Quiz 2" value={draft.title} onChange={(e) => setEntryDraft((p) => ({ ...p, [cat.id]: { ...draft, title: e.target.value } }))} />
                                  <input placeholder="Earned" value={draft.earned} onChange={(e) => setEntryDraft((p) => ({ ...p, [cat.id]: { ...draft, earned: e.target.value } }))} style={{ maxWidth: 80 }} />
                                  <input placeholder="Possible" value={draft.possible} onChange={(e) => setEntryDraft((p) => ({ ...p, [cat.id]: { ...draft, possible: e.target.value } }))} style={{ maxWidth: 80 }} />
                                  <button className="btn ghost" onClick={() => addEntry(cat.id)}><Plus size={13} /></button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                      <div className="row" style={{ marginTop: 12 }}>
                        <input placeholder="Category, e.g. Homework" value={catDraft.name} onChange={(e) => setCatDraft({ ...catDraft, name: e.target.value })} />
                        <input placeholder="Weight %" value={catDraft.weight} onChange={(e) => setCatDraft({ ...catDraft, weight: e.target.value })} style={{ maxWidth: 90 }} />
                        <button className="btn ghost" onClick={() => addCategory(c.id)}><Plus size={13} /> Add category</button>
                      </div>
                    </div>
                  );
                })}
              </>
            )}

            {view === 'assistant' && (
              <>
                <div className="page-title">Assistant</div>
                <div className="page-sub">Knows your courses, deadlines, and grades — and can add, log, or update them directly.</div>
                <div className="chat-wrap">
                  <div className="chat-log">
                    {chat.length === 0 && <div className="chat-empty">Try "add a quiz for Thermo due next Friday" or "log 18/20 on HW1 for Statics" — it can act, not just answer.</div>}
                    {chat.map((m, i) => <div key={i} className={`msg ${m.role}`}>{m.content}</div>)}
                    {chatLoading && <div className="msg assistant"><Loader2 size={14} /></div>}
                    <div ref={chatEndRef} />
                  </div>
                  <div className="chat-input-bar">
                    <textarea value={chatInput} onChange={(e) => setChatInput(e.target.value)} placeholder="Ask something…" onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(); } }} />
                    <button className="btn primary" onClick={sendChat} disabled={!chatInput.trim() || chatLoading}><Send size={15} /></button>
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
