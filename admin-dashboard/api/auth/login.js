import {
  buildSessionCookie,
  createSessionToken,
  isSessionConfigured,
  readRawBody,
  verifyCredentials,
} from '../_lib/auth.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ detail: 'Method not allowed.' });
  }

  if (!isSessionConfigured()) {
    return res.status(503).json({
      detail:
        'Server-side admin auth is not configured. Set DASHBOARD_ADMIN_EMAIL, DASHBOARD_ADMIN_PASSWORD, and ADMIN_SESSION_SECRET in Vercel environment variables.',
    });
  }

  let body;
  try {
    const raw = await readRawBody(req);
    body = raw.length ? JSON.parse(raw.toString('utf8')) : {};
  } catch {
    return res.status(400).json({ detail: 'Invalid JSON request body.' });
  }

  const email = typeof body?.email === 'string' ? body.email : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!email.trim() || !password) {
    return res.status(400).json({ detail: 'Email and password are required.' });
  }

  const check = verifyCredentials(email, password);
  if (!check.valid) {
    return res.status(401).json({ detail: 'Invalid admin email or password.' });
  }

  const normalizedEmail = email.trim();
  const token = createSessionToken(normalizedEmail);
  res.setHeader('Set-Cookie', buildSessionCookie(token));

  return res.status(200).json({
    user: {
      id: 'admin-001',
      email: normalizedEmail,
      name: normalizedEmail
        .split('@')[0]
        .replace(/[._-]+/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase()),
      role: 'admin',
    },
  });
}
