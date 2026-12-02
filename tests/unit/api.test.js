import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from '../../server/app.js';

const base = join(process.cwd(), 'test-results');
mkdirSync(base, { recursive: true });
const dir = mkdtempSync(join(base, 'api-'));
const PUBLIC = 'https://kroko.example.test';
const outbox = [];
const mailer = { send: async (m) => outbox.push(m) };
let app;
let url;
let ipSeq = 0;
const logs = [];

before(async () => {
  app = createApp({ dbPath: join(dir, 'test.sqlite'), cookieSecure: false, trustProxy: true, publicUrl: PUBLIC, mailer, log: (...a) => logs.push(a.join(' ')) });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${app.server.address().port}`;
});
after(async () => {
  await new Promise((r) => app.server.close(r));
  rmSync(dir, { recursive: true, force: true });
});

async function call(method, path, body, cookie, extra = {}) {
  const headers = { 'X-CK': '1', Origin: url, 'X-Forwarded-For': `10.0.${Math.floor(ipSeq / 250)}.${ipSeq++ % 250}`, ...extra };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(url + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  const setCookie = res.headers.get('set-cookie');
  let json = null;
  try {
    json = await res.json();
  } catch {}
  return { status: res.status, json, cookie: setCookie ? setCookie.split(';')[0] : null, raw: setCookie, headers: res.headers };
}

const lastMail = () => outbox[outbox.length - 1];
const tokenOf = (mail) => /#\/(?:bevestigen|herstel|koppelen)\/([A-Za-z0-9_-]+)/.exec(mail.text)[1];
const emailFor = (alias) => `ouder-${alias}@example.test`;

/** Maakt een bevestigd account via de volledige mailroute en geeft een ingelogde sessie terug. */
async function signup(alias, password = 'geheim123', shared) {
  const reg = await call('POST', '/api/register', { alias, email: emailFor(alias) });
  assert.equal(reg.status, 200);
  const conf = await call('POST', '/api/confirm', { purpose: 'verify', token: tokenOf(lastMail()), password });
  assert.equal(conf.status, 200);
  return call('POST', '/api/login', { alias, password, shared });
}

test('registreren, /api/me, uitloggen en weer inloggen', async () => {
  const reg = await signup('kobi_fan', 'geheim123', false);
  assert.equal(reg.status, 200);
  assert.ok(reg.cookie?.startsWith('ck_sid='));
  assert.match(reg.raw, /HttpOnly/i);
  assert.match(reg.raw, /SameSite=Lax/i);
  assert.match(reg.raw, /Max-Age/i, 'privé apparaat krijgt een blijvende cookie');

  const me = await call('GET', '/api/me', undefined, reg.cookie);
  assert.equal(me.json.user.alias, 'kobi_fan');

  assert.equal((await call('POST', '/api/register', { alias: 'KOBI_fan', email: 'ander@example.test' })).status, 409, 'alias is hoofdletterongevoelig uniek');

  await call('POST', '/api/logout', {}, reg.cookie);
  assert.equal((await call('GET', '/api/me', undefined, reg.cookie)).json.user, null, 'sessie is ongeldig na uitloggen');

  const login = await call('POST', '/api/login', { alias: 'Kobi_Fan', password: 'geheim123' });
  assert.equal(login.status, 200);
});

test('gedeeld apparaat geeft een sessiecookie zonder Max-Age', async () => {
  const reg = await signup('gedeeld1', 'geheim123', true);
  assert.doesNotMatch(reg.raw, /Max-Age|Expires/i);
});

test('ongeldige invoer wordt netjes geweigerd', async () => {
  assert.equal((await call('POST', '/api/register', { alias: 'a b', email: 'o@example.test' })).status, 400);
  for (const email of ['geen-adres', 'a@b', 'a b@example.test', 'a@example.test,b@example.test', 'x\r\nBcc: z@example.test@example.test', 42]) {
    assert.equal((await call('POST', '/api/register', { alias: 'goedeNaam', email })).status, 400, String(email));
  }
  assert.equal(app.db.prepare("SELECT COUNT(*) c FROM users WHERE alias = 'goedeNaam'").get().c, 0);
});

test('CSRF: zonder X-CK-header of met vreemde Origin geen schrijfacties', async () => {
  const r1 = await fetch(url + '/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify({ alias: 'csrf1', email: 'c@example.test' }) });
  assert.ok([400, 403].includes(r1.status));
  const r2 = await call('POST', '/api/register', { alias: 'csrf2', email: 'c@example.test' }, null, { Origin: 'https://kwaad.example' });
  assert.equal(r2.status, 403);
});

test('login-throttle na herhaaldelijk fout wachtwoord', async () => {
  await signup('throttle');
  let last;
  for (let i = 0; i < 6; i++) last = await call('POST', '/api/login', { alias: 'throttle', password: 'fout-fout' }, undefined, { 'X-Forwarded-For': '10.8.8.8' });
  assert.equal(last.status, 429);
  const ok = await call('POST', '/api/login', { alias: 'throttle', password: 'geheim123' }, undefined, { 'X-Forwarded-For': '10.8.8.8' });
  assert.equal(ok.status, 429, 'ook het juiste wachtwoord wacht even');
});

test('voortgang: per gebruiker, nieuwste updatedAt wint, grenzen op code', async () => {
  const a = await signup('ann_a');
  const b = await signup('ben_b');
  const put = (cookie, id, body) => call('PUT', `/api/progress/${id}`, body, cookie);

  assert.equal((await put(a.cookie, 'm1-print', { code: 'print("a")', passed: ['draait'], done: false, updatedAt: 2000 })).status, 200);
  await put(a.cookie, 'm1-print', { code: 'print("oud")', passed: [], done: false, updatedAt: 1000 });
  const me = await call('GET', '/api/me', undefined, a.cookie);
  assert.equal(me.json.progress['m1-print'].code, 'print("a")', 'oudere update overschrijft niet');
  assert.deepEqual(me.json.progress['m1-print'].passed, ['draait']);

  const other = await call('GET', '/api/me', undefined, b.cookie);
  assert.deepEqual(other.json.progress, {}, 'andere gebruiker ziet niets');

  assert.equal((await put(a.cookie, 'm1-print', { code: 'x'.repeat(20001), passed: [], updatedAt: 3000 })).status, 400);
  assert.equal((await put(a.cookie, 'Pad%2F..%2Fx', { code: '', passed: [], updatedAt: 3000 })).status >= 400, true);
  assert.equal((await put(null, 'm1-print', { code: '', passed: [], updatedAt: 3000 })).status, 401);

  const last = await call('PUT', '/api/last', { lessonId: 'm1-print' }, a.cookie);
  assert.equal(last.status, 200);
  assert.equal((await call('GET', '/api/me', undefined, a.cookie)).json.lastLesson, 'm1-print');
});

test('wachtwoord wijzigen en account verwijderen', async () => {
  const r = await signup('wissen1');
  assert.equal((await call('POST', '/api/password', { password: 'fout-fout', newPassword: 'nieuw1234' }, r.cookie)).status, 401);
  assert.equal((await call('POST', '/api/password', { password: 'geheim123', newPassword: 'nieuw1234' }, r.cookie)).status, 200);
  assert.equal((await call('POST', '/api/login', { alias: 'wissen1', password: 'nieuw1234' })).status, 200);
  assert.equal((await call('POST', '/api/account/delete', { password: 'nieuw1234' }, r.cookie)).status, 200);
  assert.equal((await call('POST', '/api/login', { alias: 'wissen1', password: 'nieuw1234' })).status, 401);
  const count = app.db.prepare("SELECT COUNT(*) c FROM users WHERE alias = 'wissen1'").get().c;
  assert.equal(count, 0);
});

test('wachtwoord staat nooit leesbaar in de database', () => {
  const rows = app.db.prepare("SELECT password_hash FROM users WHERE password_hash != 'unset'").all();
  assert.ok(rows.length > 0);
  for (const r of rows) assert.match(r.password_hash, /^scrypt\$/);
});

test('statische bestanden: path traversal en vendor-whitelist', async () => {
  for (const p of ['/../package.json', '/%2e%2e/package.json', '/js/..%2f..%2fpackage.json', '/vendor/skulpt/../../package.json', '/vendor/skulpt/package.json']) {
    const res = await fetch(url + p);
    assert.notEqual(res.status, 200, p);
    const text = await res.text();
    assert.doesNotMatch(text, /"playwright-core"/, p);
  }
  assert.equal((await fetch(url + '/vendor/skulpt/skulpt.min.js')).status, 200);
  assert.equal((await fetch(url + '/vendor/skulpt/skulpt-stdlib.js')).status, 200);
});

test('runner heeft CSP zonder netwerk, app-pagina heeft strikte CSP', async () => {
  const w = await fetch(url + '/runner/worker.js');
  assert.equal(w.status, 200);
  assert.match(w.headers.get('content-security-policy'), /connect-src 'none'/);
  const idx = await fetch(url + '/');
  assert.match(idx.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal(idx.headers.get('x-content-type-options'), 'nosniff');
});

test('healthz', async () => {
  const r = await fetch(url + '/healthz');
  assert.equal(r.status, 200);
});
