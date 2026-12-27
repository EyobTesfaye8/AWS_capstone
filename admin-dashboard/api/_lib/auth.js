import crypto from 'node:crypto';

export const SESSION_COOKIE_NAME = 'farmprint_admin_session';
const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyCredentials(email, password) {
  const expectedEmail = (process.env.DASHBOARD_ADMIN_EMAIL || '').trim().toLowerCase();
  const expectedPassword = process.env.DASHBOARD_ADMIN_PASSWORD || '';
  if (!expectedEmail || !expectedPassword) {
    return { configured: false, valid: false };
  }
  const emailOk = safeEqual(String(email || '').trim().toLowerCase(), expectedEmail);
  const passwordOk = safeEqual(String(password || ''), expectedPassword);
  return { configured: true, valid: emailOk && passwordOk };
}

function getSessionSecret() {
  return (process.env.ADMIN_SESSION_SECRET || '').trim();
}

export function isSessionConfigured() {
  return Boolean(
    getSessionSecret() &&
      (process.env.DASHBOARD_ADMIN_EMAIL || '').trim() &&
      process.env.DASHBOARD_ADMIN_PASSWORD,
  );
}

function signPayload(payloadB64, secret) {
  return crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
}

export function createSessionToken(email) {
  const secret = getSessionSecret();
  if (!secret) throw new Error('ADMIN_SESSION_SECRET is not configured.');
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = {
    sub: email,
    role: 'admin',
    exp,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signPayload(payloadB64, secret);
  return `${payloadB64}.${sig}`;
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    out[key] = decodeURIComponent(value);
  }
  return out;
}

export function verifySessionFromRequest(req) {
  const secret = getSessionSecret();
  if (!secret) return null;
  const cookies = parseCookies(req.headers?.cookie);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token || !token.includes('.')) return null;

  const [payloadB64, sig] = token.split('.', 2);
  if (!payloadB64 || !sig) return null;

  const expectedSig = signPayload(payloadB64, secret);
  if (!safeEqual(sig, expectedSig)) return null;

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!payload?.sub || typeof payload.exp !== 'number') return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return {
      id: 'admin-001',
      email: payload.sub,
      name: String(payload.sub)
        .split('@')[0]
        .replace(/[._-]+/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase()),
      role: 'admin',
    };
  } catch {
    return null;
  }
}

export function buildSessionCookie(token) {
  const secure = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
}

export function buildClearSessionCookie() {
  const secure = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
}

export async function readRawBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (Buffer.isBuffer(req.body)) return req.body;
    if (typeof req.body === 'string') return Buffer.from(req.body, 'utf8');
    return Buffer.from(JSON.stringify(req.body), 'utf8');
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}
