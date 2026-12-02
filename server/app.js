import { createServer } from 'node:http';
import { stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { join, extname, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { mailConfig, createMailer, mails, normalizeEmail, maskEmail } from './mail.js';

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
const HOUR = 3600 * 1000;
const TOKEN_TTL = { verify: 24 * HOUR, link: 24 * HOUR, reset: HOUR };
const TOKEN_ROUTE = { verify: 'bevestigen', link: 'koppelen', reset: 'herstel' };
const MAIL_DOWN = 'We kunnen nu geen e-mail versturen. Probeer het later opnieuw.';
const MAIL_SENT = { ok: true };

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
  const mailCfg = mailConfig(options.env ?? process.env);
  cfg.publicUrl = options.publicUrl ?? mailCfg.publicUrl;
  cfg.mailer = options.mailer ?? createMailer(mailCfg);
  const mailReady = !!(cfg.mailer && cfg.publicUrl);
  const db = openDb(cfg.dbPath);
  const q = {
    userByAlias: db.prepare('SELECT * FROM users WHERE alias = ?'),
    insertPending: db.prepare("INSERT INTO users (alias, password_hash, email, created_at) VALUES (?, 'unset', ?, ?)"),
    insertToken: db.prepare('INSERT INTO tokens (token_hash, user_id, purpose, email, expires_at, created_at) VALUES (?,?,?,?,?,?)'),
    deleteTokens: db.prepare('DELETE FROM tokens WHERE user_id = ? AND purpose = ?'),
    deleteUserTokens: db.prepare('DELETE FROM tokens WHERE user_id = ?'),
    consumeToken: db.prepare('DELETE FROM tokens WHERE token_hash = ? AND purpose = ? AND expires_at > ? RETURNING user_id, email'),
    purgeTokens: db.prepare('DELETE FROM tokens WHERE expires_at < ?'),
    // Een niet-bevestigd account heeft nooit data of sessies; het verdwijnt zodra geen enkele link meer geldig is.
    purgePending: db.prepare(
      `DELETE FROM users WHERE email IS NOT NULL AND email_verified_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM tokens t WHERE t.user_id = users.id AND t.expires_at > ?)`,
    ),
    userById: db.prepare('SELECT * FROM users WHERE id = ?'),
    verifyUser: db.prepare('UPDATE users SET password_hash = ?, email_verified_at = ? WHERE id = ?'),
    resetUser: db.prepare('UPDATE users SET password_hash = ? WHERE id = ?'),
    linkEmail: db.prepare('UPDATE users SET email = ?, email_verified_at = ? WHERE id = ?'),
    deleteAllSessions: db.prepare('DELETE FROM sessions WHERE user_id = ?'),
    insertSession: db.prepare(
      'INSERT INTO sessions (token_hash, user_id, shared_device, created_at, last_seen, expires_at) VALUES (?,?,?,?,?,?)',
    ),
    session: db.prepare(
      `SELECT s.token_hash, s.shared_device, s.last_seen, s.expires_at, u.id AS user_id, u.alias, u.last_lesson, u.email, u.email_verified_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND (u.email IS NULL OR u.email_verified_at IS NOT NULL)`,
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

  // Glijdend venster per sleutel, voor mails en bevestigingen. Werkt in het geheugen; een herstart reset de tellers.
  const hits = new Map();
  function allow(key, limit, windowMs) {
    const now = Date.now();
    const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= limit) {
      hits.set(key, recent);
      return false;
    }
    recent.push(now);
    hits.set(key, recent);
    if (hits.size > 10_000) hits.clear();
    return true;
  }
  function gateIp(req, scope, limit, windowMs) {
    if (!allow(`${scope}|${clientIp(req)}`, limit, windowMs)) throw new HttpError(429, 'Te vaak geprobeerd. Wacht even en probeer het later opnieuw.');
  }
  // Per ontvanger en per account: bij overschrijding gebeurt er stil niets, zodat de reactie niets verklapt.
  const mayMail = (email, alias) => allow(`mail|${email}`, 3, HOUR) && allow(`mail|${alias.toLowerCase()}`, 3, HOUR);

  function requireMail() {
    if (!mailReady) throw new HttpError(503, MAIL_DOWN);
  }

  /** Maakt een eenmalige token (alleen de hash wordt bewaard) en mailt de link naar de vaste publieke URL. */
  async function sendTokenMail(user, purpose, email) {
    const token = randomBytes(32).toString('base64url');
    const now = Date.now();
    q.deleteTokens.run(user.id, purpose);
    q.insertToken.run(sha(token), user.id, purpose, email, now + TOKEN_TTL[purpose], now);
    const url = `${cfg.publicUrl}/#/${TOKEN_ROUTE[purpose]}/${token}`;
    try {
      await cfg.mailer.send({ to: email, ...mails[purpose]({ alias: user.alias, url }) });
    } catch (err) {
      q.deleteTokens.run(user.id, purpose);
      cfg.log('mail versturen mislukt', err?.code ?? err?.responseCode ?? 'onbekend');
      throw new HttpError(503, MAIL_DOWN);
    }
  }
  const sendInBackground = (user, purpose, email) => sendTokenMail(user, purpose, email).catch(() => {});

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

  const userOut = (row, shared) => ({
    alias: row.alias,
    sharedDevice: !!shared,
    email: row.email && row.email_verified_at ? maskEmail(row.email) : null,
    needsEmail: !row.email_verified_at,
  });

  function purgeExpired() {
    const now = Date.now();
    q.purgeTokens.run(now);
    q.purgePending.run(now);
  }

  const api = {
    async 'POST /api/register'(req) {
      const { alias, email: rawEmail } = await readJson(req);
      if (typeof alias !== 'string' || !ALIAS_RE.test(alias)) {
        throw new HttpError(400, 'Kies een bijnaam van 3 tot 20 tekens: letters, cijfers, - of _ (geen spaties).');
      }
      const email = normalizeEmail(rawEmail);
      if (!email) throw new HttpError(400, 'Vul een geldig e-mailadres van een ouder of verzorger in.');
      requireMail();
      gateIp(req, 'register', 10, HOUR);
      purgeExpired();
      const existing = q.userByAlias.get(alias);
      if (existing) {
        // Zelfde bijnaam en adres, nog niet bevestigd: dit is een nieuwe aanvraag van dezelfde bevestigingsmail.
        if (existing.email !== email || existing.email_verified_at) throw new HttpError(409, 'Deze bijnaam bestaat al. Kies een andere.');
        if (mayMail(email, alias)) await sendTokenMail(existing, 'verify', email);
        return MAIL_SENT;
      }
      if (!mayMail(email, alias)) return MAIL_SENT;
      let user;
      try {
        const id = Number(q.insertPending.run(alias, email, Date.now()).lastInsertRowid);
        user = { id, alias };
      } catch {
        throw new HttpError(409, 'Deze bijnaam bestaat al. Kies een andere.');
      }
      try {
        await sendTokenMail(user, 'verify', email);
      } catch (err) {
        q.deleteUser.run(user.id);
        throw err;
      }
      return MAIL_SENT;
    },
    async 'POST /api/resend'(req) {
      const { alias, email: rawEmail } = await readJson(req);
      const email = normalizeEmail(rawEmail);
      if (typeof alias !== 'string' || alias.length > 40 || !email) throw new HttpError(400, 'Vul je bijnaam en het e-mailadres in.');
      requireMail();
      gateIp(req, 'resend', 10, HOUR);
      const user = q.userByAlias.get(alias);
      if (user && user.email === email && !user.email_verified_at && mayMail(email, user.alias)) sendInBackground(user, 'verify', email);
      return MAIL_SENT;
    },
    async 'POST /api/forgot'(req) {
      const { alias, email: rawEmail } = await readJson(req);
      const email = normalizeEmail(rawEmail);
      if (typeof alias !== 'string' || alias.length > 40 || !email) throw new HttpError(400, 'Vul je bijnaam en het e-mailadres van de ouder in.');
      requireMail();
      gateIp(req, 'forgot', 10, HOUR);
      const user = q.userByAlias.get(alias);
      if (user && user.email === email && user.email_verified_at && mayMail(email, user.alias)) sendInBackground(user, 'reset', email);
      return MAIL_SENT;
    },
    async 'POST /api/confirm'(req) {
      const { purpose, token, password } = await readJson(req);
      if (!TOKEN_TTL[purpose] || typeof token !== 'string' || token.length > 100) throw new HttpError(400, 'Deze link werkt niet.');
      gateIp(req, 'confirm', 30, 15 * 60_000);
      if (purpose !== 'link') validatePassword(password);
      const bad = new HttpError(400, 'Deze link werkt niet (meer). Vraag een nieuwe aan.');
      const row = q.consumeToken.get(sha(token), purpose, Date.now());
      if (!row) throw bad;
      const user = q.userById.get(row.user_id);
      if (!user) throw bad;
      const now = Date.now();
      if (purpose === 'verify') {
        if (user.email !== row.email || user.email_verified_at) throw bad;
        q.verifyUser.run(await hashPassword(password), now, user.id);
      } else if (purpose === 'reset') {
        if (user.email !== row.email || !user.email_verified_at) throw bad;
        q.resetUser.run(await hashPassword(password), user.id);
        q.deleteAllSessions.run(user.id);
        q.deleteUserTokens.run(user.id);
        for (const k of failures.keys()) if (k.startsWith(`${user.alias.toLowerCase()}|`)) failures.delete(k);
      } else {
        if (user.email_verified_at) throw bad;
        q.linkEmail.run(row.email, now, user.id);
      }
      return { ok: true, purpose };
    },
    async 'POST /api/email'(req, res, ctx) {
      const s = requireSession(ctx);
      const { email: rawEmail, password } = await readJson(req);
      const email = normalizeEmail(rawEmail);
      if (!email) throw new HttpError(400, 'Vul een geldig e-mailadres van een ouder of verzorger in.');
      const user = q.userById.get(s.user_id);
      if (user.email_verified_at) throw new HttpError(409, 'Er is al een e-mailadres gekoppeld.');
      requireMail();
      const ip = clientIp(req);
      checkThrottle(user.alias, ip);
      if (typeof password !== 'string' || !(await verifyPassword(password, user.password_hash))) {
        recordFailure(user.alias, ip);
        throw new HttpError(401, 'Je wachtwoord klopt niet.');
      }
      gateIp(req, 'link', 10, HOUR);
      if (mayMail(email, user.alias)) await sendTokenMail(user, 'link', email);
      return MAIL_SENT;
    },
    async 'POST /api/login'(req, res) {
      const { alias, password, shared } = await readJson(req);
      if (typeof alias !== 'string' || typeof password !== 'string' || alias.length > 40 || password.length > 200) {
        throw new HttpError(400, 'Vul je bijnaam en wachtwoord in.');
      }
      const ip = clientIp(req);
      checkThrottle(alias, ip);
      const user = q.userByAlias.get(alias);
      // Een nog niet bevestigd account heeft geen bruikbaar wachtwoord en komt er nooit in.
      const usable = !!user && (user.email === null || !!user.email_verified_at) && user.password_hash.startsWith('scrypt$');
      const ok = await verifyPassword(password, usable ? user.password_hash : DUMMY_HASH);
      if (!usable || !ok) {
        recordFailure(alias, ip);
        throw new HttpError(401, 'Bijnaam of wachtwoord klopt niet.');
      }
      failures.delete(failKey(alias, ip));
      res.setHeader('Set-Cookie', startSession(user.id, shared !== false));
      return { user: userOut(user, shared !== false), ...snapshot(user.id, user.last_lesson) };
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
      return { user: userOut(s, s.shared_device), ...snapshot(s.user_id, s.last_lesson) };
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
  const purge = setInterval(() => {
    q.purgeSessions.run(Date.now());
    purgeExpired();
  }, 3600_000);
  purge.unref();
  server.on('close', () => {
    clearInterval(purge);
    db.close();
  });
  return { server, db, mailReady };
}
