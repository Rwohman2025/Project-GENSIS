async function handle(res) {
  if (res.status === 401) {
    const err = new Error('unauthenticated');
    err.unauthenticated = true;
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

const json = (method, body) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  credentials: 'include',
  body: body !== undefined ? JSON.stringify(body) : undefined,
});

export const api = {
  session: () => fetch('/api/session', { credentials: 'include' }).then(handle),
  login: (password) => fetch('/api/login', json('POST', { password })).then(handle),
  logout: () => fetch('/api/logout', json('POST')).then(handle),

  getState: () => fetch('/api/state', { credentials: 'include' }).then(handle),

  addCourse: (body) => fetch('/api/courses', json('POST', body)).then(handle),
  deleteCourse: (id) => fetch(`/api/courses/${id}`, json('DELETE')).then(handle),

  addCategory: (courseId, body) => fetch(`/api/courses/${courseId}/categories`, json('POST', body)).then(handle),
  deleteCategory: (id) => fetch(`/api/categories/${id}`, json('DELETE')).then(handle),

  addEntry: (categoryId, body) => fetch(`/api/categories/${categoryId}/entries`, json('POST', body)).then(handle),
  deleteEntry: (id) => fetch(`/api/entries/${id}`, json('DELETE')).then(handle),

  addDeadline: (courseId, body) => fetch(`/api/courses/${courseId}/deadlines`, json('POST', body)).then(handle),
  patchDeadline: (id, body) => fetch(`/api/deadlines/${id}`, json('PATCH', body)).then(handle),
  deleteDeadline: (id) => fetch(`/api/deadlines/${id}`, json('DELETE')).then(handle),

  parseSyllabus: (courseId, text) => fetch(`/api/courses/${courseId}/parse-syllabus`, json('POST', { text })).then(handle),
  parseSyllabusPdf: (courseId, file) => {
    const fd = new FormData();
    fd.append('file', file);
    return fetch(`/api/courses/${courseId}/parse-syllabus-pdf`, { method: 'POST', credentials: 'include', body: fd }).then(handle);
  },

  addLink: (deadlineId, body) => fetch(`/api/deadlines/${deadlineId}/links`, json('POST', body)).then(handle),
  deleteLink: (id) => fetch(`/api/links/${id}`, json('DELETE')).then(handle),

  uploadFile: (deadlineId, file) => {
    const fd = new FormData();
    fd.append('file', file);
    return fetch(`/api/deadlines/${deadlineId}/files`, { method: 'POST', credentials: 'include', body: fd }).then(handle);
  },
  deleteFile: (id) => fetch(`/api/files/${id}`, json('DELETE')).then(handle),
  fileUrl: (id) => `/api/files/${id}`,

  chatHistory: () => fetch('/api/assistant/history', { credentials: 'include' }).then(handle),
  clearChat: () => fetch('/api/assistant/history', json('DELETE')).then(handle),
  sendChat: (message) => fetch('/api/assistant', json('POST', { message })).then(handle),
};
