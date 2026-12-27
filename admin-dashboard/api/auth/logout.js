import { buildClearSessionCookie } from '../_lib/auth.js';

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ detail: 'Method not allowed.' });
  }
  res.setHeader('Set-Cookie', buildClearSessionCookie());
  return res.status(200).json({ logged_out: true });
}
