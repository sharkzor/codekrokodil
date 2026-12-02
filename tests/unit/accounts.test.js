import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { scryptSync, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../../server/app.js';
import { mailConfig } from '../../server/mail.js';
import { startMailSink } from '../../server/devmail.js';

const base = join(process.cwd(), 'test-results');
mkdirSync(base, { recursive: true });
const dir = mkdtempSync(join(base, 'acct-'));
const PUBLIC = 'https://kroko.example.test';
const apps = [];
after(async () => {
  for (const a of apps) await new Promise((r) => a.app.server.close(r));
  rmSync(dir, { recursive: true, force: true });
});

async function start(name, opts = {}) {
  const outbox = [];
  const logs = [];
  const app = createApp({
    dbPath: join(dir, `${name}.sqlite`),
    cookieSecure: false,
    trustProxy: true,
    publicUrl: PUBLIC,
    mailer: { send: async (m) => outbox.push(m) },
    log: (...a) => logs.push(a.join(' ')),
    ...opts,
  });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${app.server.address().port}`;
  apps.push({ app });
  let seq = 0;
  const call = async (method, path, body, cookie, extra = {}) => {
    const headers = { 'X-CK': '1', Origin: url, 'X-Forwarded-For': `10.1.1.${(seq++ % 250) + 1}`, ...extra };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (cookie) headers.Cookie = cookie;
    const res = await fetch(url + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.get('set-cookie');
    return { status: res.status, json: await res.json().catch(() => null), cookie: sc ? sc.split(';')[0] : null };
  };
  return { app, url, outbox, logs, call };
}

const tokenOf = (mail) => /#\/(?:bevestigen|herstel|koppelen)\/([A-Za-z0-9_-]+)/.exec(mail.text)[1];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('nieuw account: geen toegang vóór bevestiging, wachtwoord kiest de mailbox-eigenaar', async () => {
  const t = await start('verify');
  const reg = await t.call('POST', '/api/register', { alias: 'mila_k', email: 'Ouder@Example.test' });
  assert.equal(reg.status, 200);
  assert.equal(reg.cookie, null, 'registreren start geen sessie');
  assert.equal(t.outbox.length, 1);
  assert.equal(t.outbox[0].to, 'ouder@example.test');
  assert.ok(t.outbox[0].text.includes(`${PUBLIC}/#/bevestigen/`), 'link gebruikt de vaste publieke URL');
  const token = tokenOf(t.outbox[0]);

  // Voorregistratie met andermans adres geeft de aanvaller geen wachtwoord en geen toegang.
  assert.equal((await t.call('POST', '/api/login', { alias: 'mila_k', password: 'unset' })).status, 401);
  assert.equal((await t.call('POST', '/api/register', { alias: 'mila_k', email: 'aanvaller@example.test' })).status, 409);

  assert.equal((await t.call('POST', '/api/confirm', { purpose: 'verify', token, password: '123' })).status, 400, 'zwak wachtwoord verbrandt de link niet');
  assert.equal((await t.call('POST', '/api/confirm', { purpose: 'reset', token, password: 'geheim123' })).status, 400, 'verkeerd doel');
  assert.equal((await t.call('POST', '/api/confirm', { purpose: 'verify', token, password: 'geheim123' })).status, 200);
  assert.equal((await t.call('POST', '/api/confirm', { purpose: 'verify', token, password: 'ander-wachtwoord' })).status, 400, 'link is eenmalig');
  const login = await t.call('POST', '/api/login', { alias: 'mila_k', password: 'geheim123' });
  assert.equal(login.status, 200);
  assert.equal(login.json.user.needsEmail, false);
  assert.equal(login.json.user.email, 'o***@example.test');

  const stored = JSON.stringify(t.app.db.prepare('SELECT * FROM tokens').all()) + JSON.stringify(t.app.db.prepare('SELECT * FROM users').all());
  assert.ok(!stored.includes(token), 'token staat nooit leesbaar in de database');
  assert.ok(!t.logs.some((l) => l.includes(token)));
});

test('verlopen en onbekende tokens werken niet; niet-bevestigde accounts verdwijnen', async () => {
  const t = await start('expiry');
  await t.call('POST', '/api/register', { alias: 'oud_acc', email: 'a@example.test' });
  const token = tokenOf(t.outbox[0]);
  t.app.db.prepare('UPDATE tokens SET expires_at = ?').run(Date.now() - 1000);
  assert.equal((await t.call('POST', '/api/confirm', { purpose: 'verify', token, password: 'geheim123' })).status, 400);
  assert.equal((await t.call('POST', '/api/confirm', { purpose: 'verify', token: 'verzonnen', password: 'geheim123' })).status, 400);
  // Zodra geen link meer geldig is, komt de bijnaam weer vrij voor de echte eigenaar.
  assert.equal((await t.call('POST', '/api/register', { alias: 'oud_acc', email: 'b@example.test' })).status, 200);
  assert.equal(t.app.db.prepare("SELECT email FROM users WHERE alias='oud_acc'").get().email, 'b@example.test');
});

test('bevestiging opnieuw aanvragen is generiek en vervangt de oude link', async () => {
  const t = await start('resend');
  await t.call('POST', '/api/register', { alias: 'her_stuur', email: 'ouder@example.test' });
  const first = tokenOf(t.outbox[0]);
  const unknown = await t.call('POST', '/api/resend', { alias: 'bestaat_niet', email: 'x@example.test' });
  const wrongMail = await t.call('POST', '/api/resend', { alias: 'her_stuur', email: 'x@example.test' });
  const right = await t.call('POST', '/api/resend', { alias: 'her_stuur', email: 'ouder@example.test' });
  assert.deepEqual([unknown.status, wrongMail.status, right.status], [200, 200, 200]);
  assert.deepEqual(unknown.json, right.json);
  await wait(50);
  assert.equal(t.outbox.length, 2, 'alleen het juiste adres krijgt een mail');
  assert.equal(t.outbox[1].to, 'ouder@example.test');
  assert.equal((await t.call('POST', '/api/confirm', { purpose: 'verify', token: first, password: 'geheim123' })).status, 400, 'oude link ingetrokken');
  assert.equal((await t.call('POST', '/api/confirm', { purpose: 'verify', token: tokenOf(t.outbox[1]), password: 'geheim123' })).status, 200);
});

test('wachtwoordherstel: generiek, eenmalig, trekt sessies in', async () => {
  const t = await start('reset');
  await t.call('POST', '/api/register', { alias: 'vergeet_ik', email: 'ouder@example.test' });
  await t.call('POST', '/api/confirm', { purpose: 'verify', token: tokenOf(t.outbox[0]), password: 'oud-wachtwoord' });
  const s1 = await t.call('POST', '/api/login', { alias: 'vergeet_ik', password: 'oud-wachtwoord' });
  const s2 = await t.call('POST', '/api/login', { alias: 'vergeet_ik', password: 'oud-wachtwoord' });

  const a = await t.call('POST', '/api/forgot', { alias: 'vergeet_ik', email: 'ander@example.test' });
  const b = await t.call('POST', '/api/forgot', { alias: 'niemand', email: 'ouder@example.test' });
  await wait(50);
  assert.equal(t.outbox.length, 1, 'verkeerd adres of onbekende bijnaam: geen mail');
  const c = await t.call('POST', '/api/forgot', { alias: 'vergeet_ik', email: 'ouder@example.test' });
  assert.deepEqual([a.status, b.status, c.status], [200, 200, 200]);
  assert.deepEqual(a.json, c.json);
  await wait(50);
  assert.equal(t.outbox.length, 2);
  assert.ok(t.outbox[1].text.includes(`${PUBLIC}/#/herstel/`));
  const token = tokenOf(t.outbox[1]);

  assert.equal((await t.call('POST', '/api/confirm', { purpose: 'verify', token, password: 'nieuw-wachtwoord' })).status, 400);
  assert.equal((await t.call('POST', '/api/confirm', { purpose: 'reset', token, password: 'nieuw-wachtwoord' })).status, 200);
  assert.equal((await t.call('POST', '/api/confirm', { purpose: 'reset', token, password: 'weer-nieuw' })).status, 400, 'eenmalig');
  assert.equal((await t.call('GET', '/api/me', undefined, s1.cookie)).json.user, null, 'sessie 1 ingetrokken');
  assert.equal((await t.call('GET', '/api/me', undefined, s2.cookie)).json.user, null, 'sessie 2 ingetrokken');
  assert.equal((await t.call('POST', '/api/login', { alias: 'vergeet_ik', password: 'oud-wachtwoord' })).status, 401);
  assert.equal((await t.call('POST', '/api/login', { alias: 'vergeet_ik', password: 'nieuw-wachtwoord' })).status, 200);
  assert.ok(!t.logs.some((l) => l.includes(token)));
});

test('mails: limiet per ontvanger (stil) en per IP (429), en 503 zonder mail', async () => {
  const t = await start('limits');
  for (let i = 0; i < 5; i++) await t.call('POST', '/api/register', { alias: `spam_${i}`, email: 'slachtoffer@example.test' });
  assert.equal(t.outbox.length, 3, 'maximaal 3 mails per uur naar hetzelfde adres');

  let last;
  for (let i = 0; i < 12; i++) last = await t.call('POST', '/api/forgot', { alias: 'x', email: `a${i}@example.test` }, undefined, { 'X-Forwarded-For': '10.9.9.9' });
  assert.equal(last.status, 429);

  const off = await start('nomail', { mailer: null, publicUrl: null, env: {} });
  const res = await off.call('POST', '/api/register', { alias: 'zonder_mail', email: 'a@example.test' });
  assert.equal(res.status, 503);
  assert.equal(off.app.db.prepare('SELECT COUNT(*) c FROM users').get().c, 0);
});

test('mislukte verzending geeft 503 zonder account en zonder token in de log', async () => {
  const t = await start('fail', { mailer: { send: async () => Promise.reject(Object.assign(new Error('geheim wachtwoord in tekst'), { code: 'ECONNREFUSED' })) } });
  const res = await t.call('POST', '/api/register', { alias: 'mail_stuk', email: 'a@example.test' });
  assert.equal(res.status, 503);
  assert.equal(t.app.db.prepare('SELECT COUNT(*) c FROM users').get().c, 0);
  assert.equal(t.app.db.prepare('SELECT COUNT(*) c FROM tokens').get().c, 0);
  assert.ok(t.logs.some((l) => l.includes('ECONNREFUSED')));
  assert.ok(!t.logs.some((l) => l.includes('geheim')));
});

test('bestaand account (migratie): voortgang blijft, inloggen blijft werken, koppelen vanuit bewezen account', async () => {
  const path = join(dir, 'legacy.sqlite');
  const old = new DatabaseSync(path);
  old.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, alias TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT NOT NULL, last_lesson TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, shared_device INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, last_seen INTEGER NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE progress (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, lesson_id TEXT NOT NULL, data TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (user_id, lesson_id));
    PRAGMA user_version = 1;`);
  const salt = randomBytes(16);
  const hash = `scrypt$${salt.toString('base64')}$${scryptSync('oud-wachtwoord'.normalize('NFKC'), salt, 64, { N: 16384, r: 8, p: 1 }).toString('base64')}`;
  old.prepare('INSERT INTO users (alias, password_hash, last_lesson, created_at) VALUES (?,?,?,?)').run('oude_krokodil', hash, 'm1-print', 1);
  old.prepare("INSERT INTO progress VALUES (1, 'm1-print', ?, 5)").run(JSON.stringify({ code: 'print(1)', passed: ['draait'], done: true }));
  old.close();

  const t = await start('legacy', { dbPath: path });
  const login = await t.call('POST', '/api/login', { alias: 'oude_krokodil', password: 'oud-wachtwoord' });
  assert.equal(login.status, 200);
  assert.equal(login.json.user.needsEmail, true);
  assert.equal(login.json.progress['m1-print'].code, 'print(1)');
  assert.equal(login.json.lastLesson, 'm1-print');

  assert.equal((await t.call('POST', '/api/email', { email: 'ouder@example.test', password: 'fout-fout' }, login.cookie)).status, 401);
  assert.equal((await t.call('POST', '/api/email', { email: 'ouder@example.test', password: 'oud-wachtwoord' })).status, 401, 'zonder sessie niet');
  assert.equal((await t.call('POST', '/api/email', { email: 'ouder@example.test', password: 'oud-wachtwoord' }, login.cookie)).status, 200);
  assert.equal(t.outbox.length, 1);
  assert.ok(t.outbox[0].text.includes(`${PUBLIC}/#/koppelen/`));
  const me1 = await t.call('GET', '/api/me', undefined, login.cookie);
  assert.equal(me1.json.user.needsEmail, true, 'pas na bevestiging gekoppeld');

  const token = tokenOf(t.outbox[0]);
  assert.equal((await t.call('POST', '/api/confirm', { purpose: 'link', token })).status, 200);
  const me2 = await t.call('GET', '/api/me', undefined, login.cookie);
  assert.equal(me2.json.user.needsEmail, false);
  assert.equal(me2.json.user.email, 'o***@example.test');
  assert.equal(me2.json.progress['m1-print'].done, true);
  assert.equal((await t.call('POST', '/api/email', { email: 'ander@example.test', password: 'oud-wachtwoord' }, login.cookie)).status, 409, 'bestaand gekoppeld adres niet stilletjes vervangen');

  // Na koppelen werkt wachtwoordherstel ook voor dit account.
  await t.call('POST', '/api/forgot', { alias: 'oude_krokodil', email: 'ouder@example.test' });
  await wait(50);
  assert.equal(t.outbox.length, 2);
});

test('echte SMTP-route naar een lokale testserver (geen externe verzending)', async () => {
  const received = [];
  const sink = await startMailSink(0, (raw) => received.push(raw));
  const env = { CK_PUBLIC_URL: PUBLIC, CK_SMTP_HOST: '127.0.0.1', CK_SMTP_PORT: String(sink.address().port), CK_SMTP_SECURITY: 'none', CK_MAIL_FROM: 'CodeKrokodil <noreply@example.test>' };
  const t = await start('smtp', { mailer: undefined, publicUrl: undefined, env });
  assert.equal(t.app.mailReady, true);
  assert.equal((await t.call('POST', '/api/register', { alias: 'via_smtp', email: 'ouder@example.test' })).status, 200);
  sink.close();
  assert.equal(received.length, 1);
  const raw = received[0];
  assert.match(raw, /To: ouder@example\.test/);
  assert.match(raw, new RegExp(`${PUBLIC.replace(/\./g, '\\.')}/#/bevestigen/[A-Za-z0-9_-]{40,}`));
});

test('mailconfiguratie: https-URL en TLS verplicht buiten lokaal testen', () => {
  const ok = { CK_PUBLIC_URL: PUBLIC, CK_SMTP_HOST: 'smtp.example.test', CK_MAIL_FROM: 'noreply@example.test', CK_SMTP_USER: 'u', CK_SMTP_PASSWORD: 'p' };
  assert.equal(mailConfig(ok).ok, true);
  assert.equal(mailConfig(ok).security, 'starttls');
  assert.equal(mailConfig({ ...ok, CK_PUBLIC_URL: 'http://kroko.example.test' }).ok, false);
  assert.equal(mailConfig({ ...ok, CK_PUBLIC_URL: `${PUBLIC}/pad` }).ok, false);
  assert.equal(mailConfig({ ...ok, CK_SMTP_SECURITY: 'none' }).ok, false);
  assert.equal(mailConfig({ ...ok, CK_SMTP_PASSWORD: '' }).ok, false);
  assert.equal(mailConfig({}).ok, false);
  assert.ok(!JSON.stringify(mailConfig({ ...ok, CK_SMTP_SECURITY: 'none' }).problems).includes('p"'));
});
