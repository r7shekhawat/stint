import { INDEX_HTML } from './index_html.js';

const JWKS_TTL_MS = 8 * 60 * 1000;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const jwksCache = { keys: null, fetchedAt: 0 };

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extra,
    },
  });
}

function html(body, status = 200) {
  return new Response(body, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function teamOrigin(env) {
  return String(env.ACCESS_TEAM_DOMAIN || '').replace(/\/$/, '');
}

function b64urlToBytes(s) {
  const pad = s.length % 4 === 2 ? '==' : s.length % 4 === 3 ? '=' : '';
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function fetchJwks(env, force) {
  const now = Date.now();
  if (!force && jwksCache.keys && now - jwksCache.fetchedAt < JWKS_TTL_MS) {
    return jwksCache.keys;
  }
  const res = await fetch(`${teamOrigin(env)}/cdn-cgi/access/certs`, {
    cf: { cacheTtl: 300, cacheEverything: true },
  });
  if (!res.ok) throw new Error('jwks_fetch_failed');
  const data = await res.json();
  const keys = data.keys || [];
  if (!keys.length) throw new Error('jwks_empty');
  jwksCache.keys = keys;
  jwksCache.fetchedAt = now;
  return keys;
}

async function keyFromJwk(jwk) {
  return crypto.subtle.importKey(
    'jwk',
    { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );
}

async function verifySignature(tokenParts, keys, kid) {
  const jwk = keys.find((k) => k.kid === kid);
  if (!jwk) return 'unknown_kid';
  const key = await keyFromJwk(jwk);
  const ok = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    b64urlToBytes(tokenParts[2]),
    new TextEncoder().encode(`${tokenParts[0]}.${tokenParts[1]}`)
  );
  return ok ? 'ok' : 'bad_sig';
}

async function verifyAccessJwt(request, env) {
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) throw new Error('missing_jwt');
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('malformed_jwt');

  let header;
  let payload;
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1])));
  } catch {
    throw new Error('malformed_jwt');
  }
  if (header.alg !== 'RS256' || !header.kid) throw new Error('unsupported_jwt');

  let keys = await fetchJwks(env, false);
  let result = await verifySignature(parts, keys, header.kid);
  if (result === 'unknown_kid') {
    keys = await fetchJwks(env, true);
    result = await verifySignature(parts, keys, header.kid);
  }
  if (result !== 'ok') throw new Error('invalid_sig');

  const now = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp <= now) throw new Error('expired');
  if (payload.iss !== teamOrigin(env)) throw new Error('iss');
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!env.ACCESS_AUD || !aud.includes(env.ACCESS_AUD)) throw new Error('aud');

  const email = String(payload.email || '').trim().toLowerCase();
  if (!email || !email.includes('@')) throw new Error('email');
  return { email };
}

async function requireUser(request, env, kind) {
  try {
    return await verifyAccessJwt(request, env);
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'unauthorized';
    console.log(JSON.stringify({ message: 'access_denied', reason, kind }));
    if (kind === 'api') {
      return { error: json({ ok: false, error: 'Unauthorized' }, 401) };
    }
    return {
      error: html(
        '<!doctype html><meta charset="utf-8"><title>Sign in</title><body style="font:15px system-ui;padding:2rem"><h1>Sign in required</h1><p>Open this app through Cloudflare Access to continue.</p></body>',
        401
      ),
    };
  }
}

function validateState(obj) {
  return !!(
    obj &&
    typeof obj === 'object' &&
    !Array.isArray(obj) &&
    obj.v === 1 &&
    Array.isArray(obj.tasks) &&
    Array.isArray(obj.sessions)
  );
}

async function getState(env, email) {
  const row = await env.DB.prepare(
    'SELECT state_json, updated_at FROM user_state WHERE user_email = ?'
  )
    .bind(email)
    .first();
  if (!row) return { state: null, updatedAt: null };
  let state = null;
  try {
    state = JSON.parse(row.state_json);
  } catch {
    state = null;
  }
  return { state, updatedAt: row.updated_at || null };
}

async function putState(env, email, state) {
  const updatedAt = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO user_state (user_email, state_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(user_email) DO UPDATE SET
       state_json = excluded.state_json,
       updated_at = excluded.updated_at`
  )
    .bind(email, JSON.stringify(state), updatedAt)
    .run();
  return updatedAt;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/api/state' && (request.method === 'GET' || request.method === 'PUT')) {
      const auth = await requireUser(request, env, 'api');
      if (auth.error) return auth.error;
      const email = auth.email;

      if (request.method === 'GET') {
        const { state, updatedAt } = await getState(env, email);
        return json({ ok: true, email, state, updatedAt });
      }

      const length = Number(request.headers.get('content-length') || 0);
      if (length > MAX_BODY_BYTES) {
        return json({ ok: false, error: 'Payload too large' }, 413);
      }
      let raw;
      try {
        raw = await request.arrayBuffer();
      } catch {
        return json({ ok: false, error: 'Invalid body' }, 400);
      }
      if (raw.byteLength > MAX_BODY_BYTES) {
        return json({ ok: false, error: 'Payload too large' }, 413);
      }
      let body;
      try {
        body = JSON.parse(new TextDecoder().decode(raw));
      } catch {
        return json({ ok: false, error: 'Invalid JSON' }, 400);
      }
      if (!validateState(body)) {
        return json({ ok: false, error: 'Invalid state' }, 400);
      }
      const updatedAt = await putState(env, email, body);
      return json({ ok: true, email, updatedAt });
    }

    if (path === '/api/state' || path.startsWith('/api/')) {
      const auth = await requireUser(request, env, 'api');
      if (auth.error) return auth.error;
      return json({ ok: false, error: 'Not found' }, 404);
    }

    if (request.method === 'GET' && (path === '/' || path === '/index.html')) {
      const auth = await requireUser(request, env, 'html');
      if (auth.error) return auth.error;
      return html(INDEX_HTML);
    }

    if (request.method === 'GET' && path === '/favicon.ico') {
      return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
    }

    return json({ ok: false, error: 'Not found' }, 404);
  },
};