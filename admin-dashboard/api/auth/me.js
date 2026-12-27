import { verifySessionFromRequest } from '../_lib/auth.js';

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ detail: 'Method not allowed.' });
  }
  const user = verifySessionFromRequest(req);
  if (!user) {
    return res.status(401).json({ detail: 'Not authenticated.' });
  }
  return res.status(200).json({ user });
}
