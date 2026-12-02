import { createServer } from 'node:http';
import { stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { join, extname, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
};

const APP_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

// De Python-worker mag rekenen, maar niets versturen of ophalen.
const RUNNER_CSP = ["default-src 'none'", "script-src 'self' 'unsafe-eval'", "connect-src 'none'", "base-uri 'none'"].join('; ');

const ALIAS_RE = /^[A-Za-z0-9_-]{3,20}$/;
const LESSON_RE = /^[a-z0-9-]{1,40}$/;
const MAX_BODY = 64 * 1024;
const MAX_CODE = 20000;
const SESSION_MS = 30 * 24 * 3600 * 1000;
const SHARED_IDLE_MS = 2 * 3600 * 1000;
const COOKIE = 'ck_sid';

const scryptAsync = (pw, salt) =>
  new Promise((res, rej) => scrypt(pw, salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? rej(e) : res(k))));

async function hashPassword(pw) {
  const salt = randomBytes(16);
  const key = await scryptAsync(pw.normalize('NFKC'), salt);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

async function verifyPassword(pw, stored) {
  const [kind, saltB64, keyB64] = String(stored).split('$');
  if (kind !== 'scrypt') return false;
  const key = await scryptAsync(pw.normalize('NFKC'), Buffer.from(saltB64, 'base64'));
  const want = Buffer.from(keyB64, 'base64');
  return key.length === want.length && timingSafeEqual(key, want);
}

const sha = (s) => createHash('sha256').update(s).digest('hex');
const DUMMY_HASH = `scrypt$AAAAAAAAAAAAAAAAAAAAAA==$${Buffer.alloc(64).toString('base64')}`;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function createApp(options = {}) {
  const here = (p) => fileURLToPath(new URL(p, import.meta.url));
  const cfg = {
    dbPath: options.dbPath ?? process.env.CK_DB_PATH ?? './data/codekrokodil.sqlite',
    publicDir: resolve(options.publicDir ?? here('../public')),
    skulptDir: resolve(options.skulptDir ?? here('../node_modules/skulpt/dist')),
    cookieSecure: options.cookieSecure ?? process.env.CK_COOKIE_SECURE !== 'false',
    trustProxy: options.trustProxy ?? process.env.CK_TRUST_PROXY === 'true',
    log: options.log ?? (() => {}),
  };
  const db = openDb(cfg.dbPath);
  const q = {
    userByAlias: db.prepare('SELECT * FROM users WHERE alias = ?'),
    insertUser: db.prepare('INSERT INTO users (alias, password_hash, created_at) VALUES (?, ?, ?)'),
    insertSession: db.prepare(
      'INSERT INTO sessions (token_hash, user_id, shared_device, created_at, last_seen, expires_at) VALUES (?,?,?,?,?,?)',
    ),
    session: db.prepare(
      `SELECT s.token_hash, s.shared_device, s.last_seen, s.expires_at, u.id AS user_id, u.alias, u.last_lesson
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
    ),
    touchSession: db.prepare('UPDATE sessions SET last_seen = ? WHERE token_hash = ?'),
    deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    purgeSessions: db.prepare('DELETE FROM sessions WHERE expires_at < ?'),
    progressAll: db.prepare('SELECT lesson_id, data, updated_at FROM progress WHERE user_id = ?'),
    progressOne: db.prepare('SELECT updated_at FROM progress WHERE user_id = ? AND lesson_id = ?'),
    upsertProgress: db.prepare(
      `INSERT INTO progress (user_id, lesson_id, data, updated_at) VALUES (?,?,?,?)
       ON CONFLICT(user_id, lesson_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
    ),
    setLast: db.prepare('UPDATE users SET last_lesson = ? WHERE id = ?'),
    deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),
    setPassword: db.prepare('UPDATE users SET password_hash = ? WHERE id = ?'),
    deleteOtherSessions: db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?'),
  };

  // Eenvoudige rem op gokken: per alias + IP.
  const failures = new Map();
  const failKey = (alias, ip) => `${alias.toLowerCase()}|${ip}`;
  function checkThrottle(alias, ip) {
    const f = failures.get(failKey(alias, ip));
    if (f && f.count >= 5 && Date.now() < f.until) {
      throw new HttpError(429, 'Te vaak geprobeerd. Wacht een minuutje en probeer het dan opnieuw.');
    }
  }
  function recordFailure(alias, ip) {
    const k = failKey(alias, ip);
    const f = failures.get(k) ?? { count: 0, until: 0 };
    f.count += 1;
    f.until = Date.now() + 60_000;
    failures.set(k, f);
    if (failures.size > 5000) failures.clear();
  }

  const clientIp = (req) => {
    if (cfg.trustProxy) {
      const xff = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      if (xff.length) return xff[xff.length - 1];
    }
    return req.socket.remoteAddress ?? 'onbekend';
  };

  function parseCookies(req) {
    const out = {};
    for (const part of String(req.headers.cookie ?? '').split(';')) {
      const i = part.indexOf('=');
      if (i > 0) {
        try {
          out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
        } catch {
          /* ongeldige cookie negeren */
        }
      }
    }
    return out;
  }

  function sessionCookie(token, shared) {
    const parts = [`${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
    if (cfg.cookieSecure) parts.push('Secure');
    if (!shared) parts.push(`Max-Age=${Math.floor(SESSION_MS / 1000)}`);
    return parts.join('; ');
  }
  const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${cfg.cookieSecure ? '; Secure' : ''}`;

  function currentSession(req) {
    const token = parseCookies(req)[COOKIE];
    if (!token || token.length > 100) return null;
    const row = q.session.get(sha(token));
    if (!row) return null;
    const now = Date.now();
    if (row.expires_at < now || (row.shared_device && now - row.last_seen > SHARED_IDLE_MS)) {
      q.deleteSession.run(row.token_hash);
      return null;
    }
    if (now - row.last_seen > 60_000) q.touchSession.run(now, row.token_hash);
    return row;
  }

  function startSession(userId, shared) {
    const token = randomBytes(32).toString('base64url');
    const now = Date.now();
    q.insertSession.run(sha(token), userId, shared ? 1 : 0, now, now, now + SESSION_MS);
    return sessionCookie(token, shared);
  }

  async function readJson(req) {
    if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) throw new HttpError(415, 'JSON verwacht');
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY) throw new HttpError(413, 'Te groot');
      chunks.push(chunk);
    }
    try {
      const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      if (v === null || typeof v !== 'object' || Array.isArray(v)) throw new Error();
      return v;
    } catch {
      throw new HttpError(400, 'Ongeldige JSON');
    }
  }

  function checkCsrf(req) {
    if (req.headers['x-ck'] !== '1') throw new HttpError(403, 'Verzoek geweigerd');
    const origin = req.headers.origin;
    if (origin) {
      let host;
      try {
        host = new URL(origin).host;
      } catch {
        throw new HttpError(403, 'Verzoek geweigerd');
      }
      const own = cfg.trustProxy && req.headers['x-forwarded-host'] ? req.headers['x-forwarded-host'] : req.headers.host;
      if (host !== own) throw new HttpError(403, 'Verzoek geweigerd');
    }
  }

  function validateCredentials(alias, password) {
    if (typeof alias !== 'string' || !ALIAS_RE.test(alias)) {
      throw new HttpError(400, 'Kies een bijnaam van 3 tot 20 tekens: letters, cijfers, - of _ (geen spaties).');
    }
    validatePassword(password);
  }
  function validatePassword(password) {
    if (typeof password !== 'string' || password.length < 6 || password.length > 200) {
      throw new HttpError(400, 'Kies een wachtwoord van minstens 6 tekens.');
    }
  }

  function validProgress(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
    if (typeof data.code !== 'string' || data.code.length > MAX_CODE) return false;
    if (!Array.isArray(data.passed) || data.passed.length > 30 || data.passed.some((x) => typeof x !== 'string' || x.length > 40)) return false;
    return true;
  }

  function snapshot(userId, lastLesson) {
    const progress = {};
    for (const row of q.progressAll.all(userId)) {
      try {
        progress[row.lesson_id] = { ...JSON.parse(row.data), updatedAt: row.updated_at };
      } catch {
        /* beschadigde rij overslaan */
      }
    }
    return { progress, lastLesson };
  }

  function requireSession(ctx) {
    if (!ctx.session) throw new HttpError(401, 'Je bent niet ingelogd.');
    return ctx.session;
  }

  const userOut = (alias, shared) => ({ alias, sharedDevice: !!shared });

  const api = {
    async 'POST /api/register'(req, res) {
      const { alias, password, shared } = await readJson(req);
      validateCredentials(alias, password);
      if (q.userByAlias.get(alias)) throw new HttpError(409, 'Deze bijnaam bestaat al. Kies een andere.');
      const hash = await hashPassword(password);
      let id;
      try {
        id = Number(q.insertUser.run(alias, hash, Date.now()).lastInsertRowid);
      } catch {
        throw new HttpError(409, 'Deze bijnaam bestaat al. Kies een andere.');
      }
      res.setHeader('Set-Cookie', startSession(id, shared !== false));
      return { user: userOut(alias, shared !== false), progress: {}, lastLesson: null };
    },
    async 'POST /api/login'(req, res) {
      const { alias, password, shared } = await readJson(req);
      if (typeof alias !== 'string' || typeof password !== 'string' || alias.length > 40 || password.length > 200) {
        throw new HttpError(400, 'Vul je bijnaam en wachtwoord in.');
      }
      const ip = clientIp(req);
      checkThrottle(alias, ip);
      const user = q.userByAlias.get(alias);
      const ok = await verifyPassword(password, user ? user.password_hash : DUMMY_HASH);
      if (!user || !ok) {
        recordFailure(alias, ip);
        throw new HttpError(401, 'Bijnaam of wachtwoord klopt niet.');
      }
      failures.delete(failKey(alias, ip));
      res.setHeader('Set-Cookie', startSession(user.id, shared !== false));
      return { user: userOut(user.alias, shared !== false), ...snapshot(user.id, user.last_lesson) };
    },
    'POST /api/logout'(req, res) {
      const token = parseCookies(req)[COOKIE];
      if (token) q.deleteSession.run(sha(token));
      res.setHeader('Set-Cookie', clearCookie());
      return { ok: true };
    },
    'GET /api/me'(req, res, ctx) {
      const s = ctx.session;
      if (!s) return { user: null };
      return { user: userOut(s.alias, s.shared_device), ...snapshot(s.user_id, s.last_lesson) };
    },
    async 'PUT /api/last'(req, res, ctx) {
      const s = requireSession(ctx);
      const { lessonId } = await readJson(req);
      if (typeof lessonId !== 'string' || !LESSON_RE.test(lessonId)) throw new HttpError(400, 'Ongeldige les');
      q.setLast.run(lessonId, s.user_id);
      return { ok: true };
    },
    async 'POST /api/password'(req, res, ctx) {
      const s = requireSession(ctx);
      const { password, newPassword } = await readJson(req);
      const user = q.userByAlias.get(s.alias);
      if (typeof password !== 'string' || !(await verifyPassword(password, user.password_hash))) {
        throw new HttpError(401, 'Je huidige wachtwoord klopt niet.');
      }
      validatePassword(newPassword);
      q.setPassword.run(await hashPassword(newPassword), s.user_id);
      q.deleteOtherSessions.run(s.user_id, s.token_hash);
      return { ok: true };
    },
    async 'POST /api/account/delete'(req, res, ctx) {
      const s = requireSession(ctx);
      const { password } = await readJson(req);
      const user = q.userByAlias.get(s.alias);
      if (typeof password !== 'string' || !(await verifyPassword(password, user.password_hash))) {
        throw new HttpError(401, 'Wachtwoord klopt niet.');
      }
      q.deleteUser.run(s.user_id);
      res.setHeader('Set-Cookie', clearCookie());
      return { ok: true };
    },
  };

  async function putProgress(req, ctx, lessonId) {
    const s = requireSession(ctx);
    if (!LESSON_RE.test(lessonId)) throw new HttpError(400, 'Ongeldige les');
    const body = await readJson(req);
    if (!validProgress(body)) throw new HttpError(400, 'Ongeldige voortgang');
    const clientTime = Number(body.updatedAt);
    const updatedAt = Number.isFinite(clientTime) && clientTime > 0 ? Math.min(clientTime, Date.now() + 60_000) : Date.now();
    const existing = q.progressOne.get(s.user_id, lessonId);
    if (existing && existing.updated_at > updatedAt) return { stored: false, updatedAt: existing.updated_at };
    const data = { ...body };
    delete data.updatedAt;
    q.upsertProgress.run(s.user_id, lessonId, JSON.stringify(data), updatedAt);
    return { stored: true, updatedAt };
  }

  function send(res, status, body, headers = {}) {
    const isText = typeof body === 'string';
    res.writeHead(status, {
      'Content-Type': isText ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    });
    res.end(isText ? body : JSON.stringify(body));
  }

  async function serveFile(req, res, file, extra = {}) {
    let st;
    try {
      st = await stat(file);
    } catch {
      return false;
    }
    if (!st.isFile()) return false;
    res.writeHead(200, {
      'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': extra.cache ?? 'no-cache',
      ...extra.headers,
    });
    if (req.method === 'HEAD') res.end();
    else createReadStream(file).pipe(res);
    return true;
  }

  function safeJoin(root, urlPath) {
    let decoded;
    try {
      decoded = decodeURIComponent(urlPath);
    } catch {
      return null;
    }
    if (decoded.includes('\0')) return null;
    const full = resolve(join(root, normalize(decoded).replace(/^([/\\])+/, '')));
    return full === root || full.startsWith(root + sep) ? full : null;
  }

  const SEC_HEADERS = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
  };

  async function handler(req, res) {
    for (const [k, v] of Object.entries(SEC_HEADERS)) res.setHeader(k, v);
    const path = new URL(req.url, 'http://x').pathname;
    try {
      if (path === '/healthz') {
        db.prepare('SELECT 1').get();
        return send(res, 200, 'ok');
      }
      if (path.startsWith('/api/')) {
        const ctx = { path, session: currentSession(req) };
        if (req.method !== 'GET' && req.method !== 'HEAD') checkCsrf(req);
        const progressMatch = /^\/api\/progress\/([^/]+)$/.exec(path);
        if (progressMatch && req.method === 'PUT') return send(res, 200, await putProgress(req, ctx, progressMatch[1]));
        const fn = api[`${req.method} ${path}`];
        if (!fn) throw new HttpError(404, 'Niet gevonden');
        return send(res, 200, await fn(req, res, ctx));
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Niet toegestaan');

      if (path.startsWith('/vendor/skulpt/')) {
        const name = path.slice('/vendor/skulpt/'.length);
        if (['skulpt.min.js', 'skulpt-stdlib.js'].includes(name) && (await serveFile(req, res, join(cfg.skulptDir, name), { cache: 'public, max-age=86400' }))) return;
        return send(res, 404, 'Niet gevonden');
      }
      const target = path === '/' ? '/index.html' : path;
      const file = safeJoin(cfg.publicDir, target);
      if (file) {
        const headers = target.startsWith('/runner/') ? { 'Content-Security-Policy': RUNNER_CSP } : target.endsWith('.html') ? { 'Content-Security-Policy': APP_CSP } : {};
        if (await serveFile(req, res, file, { headers })) return;
      }
      return send(res, 404, 'Niet gevonden');
    } catch (err) {
      if (err instanceof HttpError) return send(res, err.status, { error: err.message });
      cfg.log('fout', err);
      return send(res, 500, { error: 'Er ging iets mis aan onze kant.' });
    }
  }

  const server = createServer(handler);
  const purge = setInterval(() => q.purgeSessions.run(Date.now()), 3600_000);
  purge.unref();
  server.on('close', () => {
    clearInterval(purge);
    db.close();
  });
  return { server, db };
}
