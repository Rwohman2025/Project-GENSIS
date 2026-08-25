import crypto from 'crypto';

const COOKIE_NAME = 'hub_session';
const MAX_AGE_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error('SESSION_SECRET is not set');
  return s;
}

function sign(value) {
  const h = crypto.createHmac('sha256', secret()).update(value).digest('hex');
  return `${value}.${h}`;
}

function verify(token) {
  if (!token || !token.includes('.')) return false;
  const [value, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', secret()).update(value).digest('hex');
  if (sig.length !== expected.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  const expiresAt = Number(value);
  return Number.isFinite(expiresAt) && expiresAt > Date.now();
}

export function login(req, res) {
  const { password } = req.body || {};
  const expected = process.env.APP_PASSWORD;
  if (!expected) {
    return res.status(500).json({ error: 'Server is not configured with APP_PASSWORD.' });
  }
  const given = Buffer.from(String(password || ''));
  const want = Buffer.from(expected);
  const ok = given.length === want.length && crypto.timingSafeEqual(given, want);
  if (!ok) return res.status(401).json({ error: 'Wrong password.' });

  const token = sign(String(Date.now() + MAX_AGE_MS));
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: MAX_AGE_MS,
  });
  res.json({ ok: true });
}

export function logout(req, res) {
  res.clearCookie(COOKIE_NAME);
  res.json({ ok: true });
}

export function requireAuth(req, res, next) {
  const token = req.cookies ? req.cookies[COOKIE_NAME] : null;
  if (!verify(token)) return res.status(401).json({ error: 'Not logged in.' });
  next();
}

export function checkSession(req, res) {
  const token = req.cookies ? req.cookies[COOKIE_NAME] : null;
  res.json({ loggedIn: verify(token) });
}
