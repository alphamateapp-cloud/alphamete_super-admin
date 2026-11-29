import { getApp, getApps, initializeApp, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

function firebaseAdminApp() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not configured on this Railway service.');
  const serviceAccount = JSON.parse(raw);
  if (!serviceAccount.project_id || !serviceAccount.client_email || !serviceAccount.private_key) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is incomplete.');
  }
  return getApps().length ? getApp() : initializeApp({ credential: cert(serviceAccount) });
}

export function json(data, status = 200) {
  return { __adminJson: true, data, status };
}

export const secrets = {
  async readSecret(name) {
    const value = process.env[name];
    if (!value) throw new Error(`Required Railway secret ${name} is missing.`);
    return value;
  }
};

export function requireAuth() {
  return async (ctx, next) => {
    const header = ctx.req.headers.authorization || '';
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match) return json({ ok: false, error: 'unauthorized', message: 'A Firebase sign-in token is required.' }, 401);
    try {
      const decoded = await getAuth(firebaseAdminApp()).verifyIdToken(match[1], true);
      ctx.user = {
        uid: decoded.uid, email: decoded.email || '',
        email_verified: decoded.email_verified === true,
        name: decoded.name || '', picture: decoded.picture || ''
      };
      if (!ctx.user.email_verified) return json({ ok: false, error: 'email_not_verified' }, 403);
      return next();
    } catch {
      return json({ ok: false, error: 'invalid_auth_token', message: 'Firebase token verification failed.' }, 401);
    }
  };
}

export function requireAdminEmailAllowlist(emails = []) {
  const allowed = new Set(emails.map(value => String(value).trim().toLowerCase()));
  return async (ctx, next) => {
    const email = String(ctx.user?.email || '').trim().toLowerCase();
    if (!email || !allowed.has(email)) {
      return json({ ok: false, error: 'admin_forbidden', message: 'This account is not authorized for Alpha Mate Admin.' }, 403);
    }
    return next();
  };
}

function compileRoute(route) {
  const names = [];
  const pattern = route.split('/').map(part => {
    if (part.startsWith(':')) {
      names.push(part.slice(1));
      return '([^/]+)';
    }
    return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('/');
  return { regex: new RegExp(`^${pattern}/?$`), names };
}

export function router(routes) {
  const compiled = Object.entries(routes).map(([key, chain]) => {
    const split = key.indexOf(' ');
    const method = key.slice(0, split).toUpperCase();
    const route = key.slice(split + 1);
    return { method, route, chain: Array.isArray(chain) ? chain : [chain], ...compileRoute(route) };
  });

  return async function adminApiHandler(req, res) {
    const url = new URL(req.url || '/', 'http://localhost');
    let pathname = url.pathname;
    if (pathname === '/api/admin/status') pathname = '/api/admin/firebase-status';
    const method = (req.method || 'GET').toUpperCase();
    let selected = null;
    let params = {};
    for (const candidate of compiled) {
      if (candidate.method !== method) continue;
      const match = candidate.regex.exec(pathname);
      if (!match) continue;
      selected = candidate;
      params = Object.fromEntries(candidate.names.map((name, index) => [name, decodeURIComponent(match[index + 1])]));
      break;
    }
    if (!selected) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ success: false, error: 'API endpoint not found.' }));
      return;
    }

    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const raw = chunks.length ? Buffer.concat(chunks).toString('utf8') : '';
      let body = {};
      if (raw) {
        try { body = JSON.parse(raw); }
        catch {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'invalid_json_body' }));
          return;
        }
      }
      const ctx = { req, params, body, query: Object.fromEntries(url.searchParams.entries()), user: undefined };
      let index = -1;
      const dispatch = async () => {
        index++;
        if (index >= selected.chain.length) return undefined;
        const fn = selected.chain[index];
        if (typeof fn !== 'function') return dispatch();
        if (fn.length >= 2) return fn(ctx, dispatch);
        return fn(ctx);
      };
      const result = await dispatch();
      const payload = result?.__adminJson ? result.data : (result === undefined ? { ok: true } : result);
      const status = result?.__adminJson ? result.status : 200;
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(payload));
    } catch (error) {
      console.error('Admin API handler error:', error);
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: false, error: 'admin_api_internal_error' }));
    }
  };
}
