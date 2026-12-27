import { readRawBody, verifySessionFromRequest } from '../_lib/auth.js';

// Disable automatic body parsing so multipart/form-data boundaries pass through intact.
export const config = {
  api: {
    bodyParser: false,
  },
};

const ALLOWED_ROUTES = [
  { method: 'POST', pattern: /^\/api\/v1\/documents\/upload$/ },
  { method: 'POST', pattern: /^\/api\/v1\/documents\/bulk-upload$/ },
  { method: 'PATCH', pattern: /^\/api\/v1\/documents\/[^/]+$/ },
  { method: 'DELETE', pattern: /^\/api\/v1\/documents\/[^/]+$/ },
  { method: 'POST', pattern: /^\/api\/v1\/documents\/[^/]+\/(process|reprocess)$/ },
  { method: 'PATCH', pattern: /^\/api\/v1\/assets\/images\/[^/]+$/ },
  { method: 'POST', pattern: /^\/api\/v1\/admin\/knowledge-base\/reindex$/ },
  { method: 'POST', pattern: /^\/api\/v1\/admin\/knowledge-base\/rebuild-embeddings$/ },
  { method: 'DELETE', pattern: /^\/api\/v1\/admin\/knowledge-base\/documents\/[^/]+\/vectors$/ },
];

function resolveBackendPath(req) {
  const url = new URL(req.url || '/', 'http://localhost');
  const proxyParam = url.searchParams.get('__proxy_path');
  let pathname = '';

  if (proxyParam) {
    pathname = proxyParam.startsWith('/') ? proxyParam : `/${proxyParam}`;
    url.searchParams.delete('__proxy_path');
  } else if (url.pathname.startsWith('/api/admin/') && url.pathname !== '/api/admin/proxy') {
    pathname = url.pathname.replace(/^\/api\/admin/, '') || '/';
  } else {
    return null;
  }

  // Decode-check against path traversal and disallow backslash/double-dot sequences.
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (!pathname.startsWith('/') || decoded.includes('..') || decoded.includes('\\')) {
    return null;
  }

  const remainingSearch = url.searchParams.toString();
  return { pathname, search: remainingSearch ? `?${remainingSearch}` : '' };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  const user = verifySessionFromRequest(req);
  if (!user) {
    return res.status(401).json({ detail: 'Admin session required. Please sign in again.' });
  }

  const backendUrl = (process.env.RAG_API_BASE_URL || '').trim().replace(/\/+$/, '');
  const adminApiKey = (process.env.ADMIN_API_KEY || '').trim();
  if (!backendUrl || !adminApiKey) {
    return res.status(503).json({
      detail:
        'Server-side proxy is not configured. Set RAG_API_BASE_URL and ADMIN_API_KEY in Vercel environment variables.',
    });
  }

  const target = resolveBackendPath(req);
  if (!target) {
    return res.status(400).json({ detail: 'Invalid target path.' });
  }

  const allowed = ALLOWED_ROUTES.some(
    (rule) => rule.method === req.method && rule.pattern.test(target.pathname),
  );
  if (!allowed) {
    return res.status(403).json({ detail: 'Endpoint is not permitted via the admin proxy.' });
  }

  try {
    const headers = new Headers();
    headers.set('X-API-Key', adminApiKey);
    headers.set('Accept', req.headers?.accept || 'application/json');
    if (req.headers?.['content-type']) {
      headers.set('Content-Type', req.headers['content-type']);
    }

    const init = {
      method: req.method,
      headers,
    };

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const rawBody = await readRawBody(req);
      if (rawBody.length > 4.4 * 1024 * 1024) {
        return res.status(413).json({
          detail:
            'File exceeds Vercel Serverless Function payload limit (~4.5 MB on Hobby plan). Upload files under 4 MB here or upload larger PDFs directly via the EC2 backend.',
        });
      }
      if (rawBody.length > 0) {
        init.body = rawBody;
      }
    }

    const upstream = await fetch(`${backendUrl}${target.pathname}${target.search}`, init);
    const contentType = upstream.headers.get('content-type') || 'application/json';
    const responseBuffer = Buffer.from(await upstream.arrayBuffer());

    res.status(upstream.status);
    res.setHeader('Content-Type', contentType);
    return res.send(responseBuffer);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Upstream request failed.';
    return res.status(502).json({ detail: `Failed to reach RAG backend: ${message}` });
  }
}
