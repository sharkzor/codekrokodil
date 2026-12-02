// End-to-end test in een echte Chromium. Start zijn eigen server op een vrije poort met een tijdelijke database.
import { chromium } from 'playwright-core';
import { mkdirSync, mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes, scryptSync } from 'node:crypto';
import assert from 'node:assert/strict';
import { createApp } from '../../server/app.js';
import { LESSONS } from '../../public/js/content.js';

const base = join(process.cwd(), 'test-results');
mkdirSync(base, { recursive: true });
const dir = mkdtempSync(join(base, 'e2e-'));
// Lokale testmail: niets gaat naar buiten; de testbrowser opent de link uit de opgevangen mail.
const PUBLIC = 'https://kroko.example.test';
const outbox = [];
const app = createApp({ dbPath: join(dir, 'e2e.sqlite'), cookieSecure: false, publicUrl: PUBLIC, mailer: { send: async (m) => outbox.push(m) } });
await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
const URL_ = `http://127.0.0.1:${app.server.address().port}`;

const browser = await chromium.launch();
const _nc = browser.newContext.bind(browser);
browser.newContext = async (o) => { const c = await _nc(o); c.setDefaultTimeout(10000); return c; };
const problems = [];
const results = [];

function watch(page, label) {
  page.on('pageerror', (e) => problems.push(`${label} pageerror: ${e.message}`));
  page.on('console', (m) => {
    // Bewust foute verzoeken (ongeldige link, fout wachtwoord) geven een 4xx-regel in de console.
    if (m.type() === 'error' && !/status of 40[0-9]/.test(m.text())) problems.push(`${label} console: ${m.text()}`);
  });
}
async function newPage(ctx, label) {
  const page = await ctx.newPage();
  watch(page, label);
  return page;
}
async function step(name, fn) {
  const t = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ✔ ${name} (${Date.now() - t} ms)`);
  } catch (e) {
    results.push({ name, ok: false, error: e });
    console.log(`  ✖ ${name}\n      ${String(e.message).split('\n').slice(0, 4).join('\n      ')}`);
  }
}

const setCode = (page, code) => page.fill('.code-input', code);
const clickTab = (page, id) => page.click(`#tab-${id}`);
async function openLesson(page, id) {
  await page.goto(`${URL_}/#/les/${id}`);
  await page.waitForSelector('#lesson-title');
}
async function runProgram(page) {
  await page.getByRole('button', { name: /Uitvoeren/ }).click();
}
async function check(page) {
  await clickTab(page, 'check');
  await page.getByRole('button', { name: /Controleer mijn code/ }).click();
  await page.waitForFunction(() => !document.querySelector('.feedback.neutral')?.textContent.includes('Even kijken') && document.querySelector('#panel-check .result[data-state]') && document.querySelector('#panel-check .feedback:not(:empty)'), null, { timeout: 60000 });
  return page.$$eval('#panel-check .result', (els) => els.map((e) => ({ id: e.dataset.check, ok: e.dataset.state === 'ok', why: e.querySelector('.why')?.textContent ?? '' })));
}
async function consoleText(page) {
  return page.$eval('.console-out', (e) => e.textContent);
}

/** Bot die met echte toetsen de slang naar appels stuurt. */
async function playApples(page, wanted, { maxMs = 90000 } = {}) {
  const canvas = page.locator('canvas.game-canvas');
  const read = () => canvas.evaluate((c) => ({ ...c.dataset }));
  const num = (s) => s.split(',').map(Number);
  const keyFor = { omhoog: 'ArrowUp', omlaag: 'ArrowDown', links: 'ArrowLeft', rechts: 'ArrowRight' };
  const opposite = { omhoog: 'omlaag', omlaag: 'omhoog', links: 'rechts', rechts: 'links' };
  const t0 = Date.now();
  let eaten = 0;
  let lastKey = '';
  let lastSteps = -1;
  let lastApple = '';
  while (Date.now() - t0 < maxMs) {
    const s = await read();
    if (s.state === 'afgelopen' || s.state === 'leeg') {
      await page.locator('.game-card .btn.primary').first().click();
      await page.waitForFunction(() => document.querySelector('canvas.game-canvas')?.dataset.state === 'bezig');
      eaten = 0;
      lastApple = '';
      continue;
    }
    if (s.state === 'fout') throw new Error('Spel gaf fout: ' + (await page.textContent('.game-msg')));
    const score = Number(s.length);
    if (Number(s.steps) === lastSteps) {
      await page.waitForTimeout(15);
      continue;
    }
    lastSteps = Number(s.steps);
    if (lastApple && s.apple !== lastApple) eaten++;
    lastApple = s.apple;
    if (eaten >= wanted) return eaten;
    const [hx, hy] = num(s.head);
    const [ax, ay] = num(s.apple);
    let want;
    if (hx !== ax && s.direction !== (hx < ax ? 'links' : 'rechts')) want = hx < ax ? 'rechts' : 'links';
    else if (hy !== ay) want = hy < ay ? 'omlaag' : 'omhoog';
    else want = hx < ax ? 'rechts' : 'links';
    if (want === opposite[s.direction]) want = s.direction === 'links' || s.direction === 'rechts' ? (hy < Number(s.rows) - 2 ? 'omlaag' : 'omhoog') : hx < Number(s.cols) - 2 ? 'rechts' : 'links';
    if (want !== s.direction && keyFor[want] !== lastKey) {
      await page.keyboard.press(keyFor[want]);
    }
    lastKey = want !== s.direction ? keyFor[want] : '';
  }
  return eaten;
}

console.log(`E2E tegen ${URL_}`);

// ---------- 1. Gast: eerste indruk, voorspellen, input, limieten ----------
const guestCtx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
await guestCtx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: URL_ }).catch(() => {});
const guest = await newPage(guestCtx, 'gast');

await step('startpagina: Nederlandse titel, twee modules, Snake op slot', async () => {
  await guest.goto(URL_);
  await guest.waitForSelector('.module');
  assert.equal(await guest.locator('html').getAttribute('lang'), 'nl');
  assert.equal(await guest.locator('.module').count(), 2);
  assert.ok(await guest.locator('.module-snake .lesson-link.locked').count() >= 1);
  assert.match(await guest.title(), /CodeKrokodil/);
});

await step('slotpagina: Snake-les via URL is niet te openen', async () => {
  await guest.goto(`${URL_}/#/les/s2-start`);
  await guest.waitForSelector('main h1');
  assert.equal(await guest.locator('canvas.game-canvas').count(), 0);
  assert.match(await guest.textContent('main'), /Maak eerst|Rond eerst/);
});

await step('voorspellen: kies een antwoord, krijg uitleg, Door naar Run', async () => {
  await openLesson(guest, 'm1-print');
  await guest.getByRole('button', { name: 'Controleer mijn voorspelling' }).click();
  assert.match(await guest.textContent('#panel-voorspel .feedback'), /Kies eerst/);
  await guest.locator('input[name=voorspel]').first().check();
  await guest.getByRole('button', { name: 'Controleer mijn voorspelling' }).click();
  assert.match(await guest.textContent('#panel-voorspel .feedback'), /Goed gedacht|Bijna/);
  await guest.getByRole('button', { name: /Door naar Run/ }).click();
  await guest.getByRole('button', { name: /Uitvoeren/ }).click();
  await guest.waitForFunction(() => document.querySelector('.console-out')?.textContent.includes('Kobi'));
});

await step('check geeft concrete feedback bij onvolledige code (geen exacte match nodig)', async () => {
  const r = await check(guest);
  assert.ok(r.some((x) => !x.ok && x.why.length > 10), 'minstens één concrete hint: ' + JSON.stringify(r));
  const txt = await guest.textContent('#panel-check .feedback');
  assert.match(txt, /Nog niet|Bijna|Nog/);
});

await step('print: ander gedrag dan voorbeeld wordt geaccepteerd', async () => {
  await setCode(guest, 'print("Yo yo")\nprint("Ik ben Kobi")\nprint("Ik eet vis")\n');
  const r = await check(guest);
  assert.ok(r.every((x) => x.ok), JSON.stringify(r));
  await guest.waitForSelector('.celebrate:not([hidden])');
});

await step('echte interactieve input(): console vraagt, kind typt, programma antwoordt', async () => {
  await openLesson(guest, 'm1-variabelen');
  // Les-volgorde: eerst m1-variabelen afmaken om m1-input te ontgrendelen wordt in de lessenronde gedaan; hier testen we met een eigen programma.
  await setCode(guest, 'naam = input("Hoe heet jij? ")\nprint("Hoi " + naam + "!")\n');
  await runProgram(guest);
  const field = guest.locator('.console-input');
  await field.waitFor();
  assert.match(await guest.textContent('.console'), /Hoe heet jij\?/);
  await field.fill('Sam');
  await field.press('Enter');
  await guest.waitForFunction(() => document.querySelector('.console-out')?.textContent.includes('Hoi Sam!'));
  assert.match(await consoleText(guest), /Hoe heet jij\? Sam/);
});

await step('oneindige lus wordt gestopt (Stop-knop) en daarna kan alles weer draaien', async () => {
  await setCode(guest, 'import time\nwhile True:\n    pass\n');
  await runProgram(guest);
  await guest.waitForTimeout(600);
  const stop = guest.getByRole('button', { name: /Stop/ });
  assert.equal(await stop.isDisabled(), false);
  await stop.click();
  await guest.waitForFunction(() => /gestopt|stop/i.test(document.querySelector('.console-status')?.textContent ?? ''), null, { timeout: 8000 });
  await setCode(guest, 'print("weer ok")\n');
  await runProgram(guest);
  await guest.waitForFunction(() => document.querySelector('.console-out')?.textContent.includes('weer ok'));
});

await step('oneindige lus zonder Stop: automatische time-out', async () => {
  await setCode(guest, 'while True:\n    x = 1\n');
  await runProgram(guest);
  await guest.waitForFunction(() => /te lang|time|stopt|gestopt|lus/i.test(document.querySelector('.console-status')?.textContent ?? ''), null, { timeout: 15000 });
  assert.equal(await guest.getByRole('button', { name: /Stop/ }).isDisabled(), true);
});

await step('output-cap: eindeloos printen wordt afgekapt', async () => {
  await setCode(guest, 'while True:\n    print("blabla blabla blabla")\n');
  await runProgram(guest);
  await guest.waitForFunction(() => /veel|limiet|afgekapt|te lang/i.test(document.querySelector('.console-status')?.textContent ?? ''), null, { timeout: 15000 });
  const len = (await consoleText(guest)).length;
  assert.ok(len <= 12000, `uitvoer is begrensd (${len})`);
});

await step('vriendelijke foutmelding in het Nederlands met regelnummer', async () => {
  await setCode(guest, 'print("hoi")\nprint(naam)\n');
  await runProgram(guest);
  await guest.waitForFunction(() => document.querySelector('.console-status.error'));
  const t = await guest.textContent('.console-status');
  assert.match(t, /naam/);
  assert.match(t, /regel 2/i);
});

await step('programma kan geen netwerk of browser-API gebruiken', async () => {
  await setCode(guest, 'import urllib.request\nprint(urllib.request.urlopen("http://example.com").read())\n');
  await runProgram(guest);
  await guest.waitForFunction(() => document.querySelector('.console-status.error'));
  assert.doesNotMatch(await consoleText(guest), /Example Domain/);
});

await step('kopiëren en downloaden van de code', async () => {
  await setCode(guest, 'print("kopieer mij")\n');
  await guest.getByRole('button', { name: /Kopieer/ }).click();
  const clip = await guest.evaluate(() => navigator.clipboard.readText()).catch(() => null);
  if (clip !== null) assert.equal(clip, 'print("kopieer mij")\n');
  const [dl] = await Promise.all([guest.waitForEvent('download'), guest.getByRole('button', { name: /Download/ }).click()]);
  assert.match(dl.suggestedFilename(), /\.py$/);
  assert.equal(readFileSync(await dl.path(), 'utf8'), 'print("kopieer mij")\n');
});

await step('Reset en Terugzetten', async () => {
  await guest.getByRole('button', { name: /Opnieuw beginnen/ }).first().click();
  const dlg = guest.locator('dialog[open]');
  if (await dlg.count()) await dlg.getByRole('button').last().click();
  await guest.waitForFunction(() => document.querySelector('.code-input').value.includes('Kobi'));
});

await step('ouderpagina met Thonny-uitleg', async () => {
  await guest.goto(`${URL_}/#/ouders/thonny`);
  await guest.waitForSelector('#thonny');
  assert.match(await guest.textContent('#thonny'), /Thonny/);
  assert.match(await guest.textContent('#thonny'), /snake\.py/);
});

await guestCtx.close();

// ---------- 2. Account: alle lessen, Snake besturing, hervatten, privacy ----------
const ctxA = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
const pageA = await newPage(ctxA, 'account');

const mailLink = (mail) => mail.text.match(/https:\/\/kroko\.example\.test\/(#\/[^\s]+)/)[1];
async function signupOnly(page, alias, pw) {
  await page.goto(`${URL_}/#/inloggen`);
  await page.click('#tab-register');
  await page.fill('#alias', alias);
  await page.fill('#email', `ouder-${alias}@example.test`);
  await page.fill('#email2', `ouder-${alias}@example.test`);
  await page.getByRole('button', { name: 'Account maken', exact: true }).last().click();
  await page.waitForSelector('#mail-sent');
  const mail = outbox.at(-1);
  assert.equal(mail.to, `ouder-${alias}@example.test`);
  await page.goto(`${URL_}/${mailLink(mail)}`);
  await page.fill('#newpw', pw);
  await page.getByRole('button', { name: 'Wachtwoord opslaan' }).click();
  await page.waitForSelector('#confirm-done');
}
async function register(page, alias, pw, shared) {
  await signupOnly(page, alias, pw);
  await login(page, alias, pw, shared);
}
async function login(page, alias, pw, shared) {
  await page.goto(`${URL_}/#/inloggen`);
  await page.fill('#alias', alias);
  await page.fill('#pw', pw);
  const box = page.locator('#shared');
  if ((await box.isChecked()) !== shared) await box.click();
  await page.locator('form button[type=submit]').click();
  await page.waitForSelector('#account-nav a[href="#/account"]');
}
const syncSaved = (page) => page.waitForFunction(() => /Opgeslagen/.test(document.querySelector('.sync')?.textContent ?? ''), null, { timeout: 15000 });

await step('account maken met bijnaam + wachtwoord (privé apparaat)', async () => {
  await register(pageA, 'kobi_test', 'geheim123', false);
  assert.match(await pageA.textContent('#account-nav'), /kobi_test/);
  assert.match(await pageA.textContent('body'), /kobi_test/);
});

const python = LESSONS.filter((l) => l.module === 'python');
const snake = LESSONS.filter((l) => l.module === 'snake');

for (const l of python) {
  await step(`les ${l.id}: starter faalt ≥1 check, oplossing haalt alle checks`, async () => {
    await openLesson(pageA, l.id);
    await setCode(pageA, l.starter);
    const r1 = await check(pageA);
    assert.ok(r1.some((x) => !x.ok), `starter hoort niet alles te halen: ${JSON.stringify(r1)}`);
    await setCode(pageA, l.solution);
    const r2 = await check(pageA);
    assert.ok(r2.every((x) => x.ok), `oplossing faalt: ${JSON.stringify(r2.filter((x) => !x.ok))}`);
    await pageA.waitForSelector('.celebrate:not([hidden])');
  });
}

await step('Snake blijft op slot tot Python klaar is, daarna open', async () => {
  await pageA.goto(URL_);
  await pageA.waitForSelector('.module');
  assert.equal(await pageA.locator('.module-snake .lesson-link.locked').count(), snake.length - 1);
  assert.equal(await pageA.locator('.module-python .lesson-link .l-state.klaar').count(), python.length);
});

await step('Snake: echte toetsen sturen de slang, pauze, d-pad en spel-einde', async () => {
  await openLesson(pageA, 's2-start');
  await setCode(pageA, snake[0].solution);
  const canvas = pageA.locator('canvas.game-canvas');
  await pageA.locator('.game-card .btn.primary').first().click();
  await pageA.waitForFunction(() => document.querySelector('canvas.game-canvas').dataset.state === 'bezig');
  const dirNow = () => canvas.evaluate((c) => c.dataset.direction);
  const wait = (dir) => pageA.waitForFunction((d) => document.querySelector('canvas.game-canvas').dataset.direction === d, dir, { timeout: 4000 });
  const steps0 = Number(await canvas.evaluate((c) => c.dataset.steps));
  await pageA.keyboard.press('ArrowDown'); await wait('omlaag');
  await pageA.keyboard.press('ArrowLeft'); await wait('links');
  await pageA.keyboard.press('w'); await wait('omhoog');
  await pageA.keyboard.press('d'); await wait('rechts');
  assert.ok(Number(await canvas.evaluate((c) => c.dataset.steps)) > steps0 + 3, 'slang beweegt');
  // pauze met spatie
  await pageA.keyboard.press('Space');
  await pageA.waitForFunction(() => document.querySelector('canvas.game-canvas').dataset.state === 'pauze');
  const steps = await canvas.evaluate((c) => c.dataset.steps);
  await pageA.waitForTimeout(500);
  assert.equal(await canvas.evaluate((c) => c.dataset.steps), steps, 'pauze staat stil');
  await pageA.keyboard.press('Space');
  await pageA.waitForFunction(() => document.querySelector('canvas.game-canvas').dataset.state === 'bezig');
  // d-pad (aanraking)
  await pageA.click('.dpad-btn.down'); await wait('omlaag');
  // botsing met de rand (level 1: geen tunnel) -> afgelopen
  await pageA.waitForFunction(() => document.querySelector('canvas.game-canvas').dataset.state === 'afgelopen', null, { timeout: 20000 });
  assert.match(await pageA.textContent('.game-msg'), /Au|Botsing|rand|Score|Game/i);
});

await step('Snake: bot eet appels, slang groeit en score stijgt (echte toetsen)', async () => {
  await openLesson(pageA, 's2-start');
  await setCode(pageA, snake[0].solution);
  await pageA.locator('.game-card .btn.primary').first().click();
  await pageA.waitForFunction(() => document.querySelector('canvas.game-canvas').dataset.state === 'bezig');
  const grown = await playApples(pageA, 2);
  assert.ok(grown >= 2, `appels gegeten: ${grown}`);
  assert.ok(Number(await pageA.locator('canvas.game-canvas').evaluate((c) => c.dataset.length)) >= 5, 'slang is gegroeid');
  const score = Number(await pageA.textContent('.stats .stat >> nth=0').catch(() => '0'));
  assert.ok(score >= 0);
});

for (const l of snake) {
  await step(`les ${l.id}: starter faalt ≥1 check, oplossing haalt alle checks (met spelen)`, async () => {
    await openLesson(pageA, l.id);
    await setCode(pageA, l.starter);
    const r1 = await check(pageA);
    assert.ok(r1.some((x) => !x.ok), `starter hoort niet alles te halen: ${JSON.stringify(r1)}`);
    await setCode(pageA, l.solution);
    const needsPlay = /apples/.test(l.checks.map((c) => c.test.toString()).join(''));
    if (needsPlay) {
      await pageA.locator('.game-card .btn.primary').first().click();
      await pageA.waitForFunction(() => document.querySelector('canvas.game-canvas').dataset.state === 'bezig', null, { timeout: 15000 });
      await playApples(pageA, 3);
    }
    const r2 = await check(pageA);
    assert.ok(r2.every((x) => x.ok), `oplossing faalt: ${JSON.stringify(r2.filter((x) => !x.ok))}`);
  });
}

await step('Snake (richting-les): 180 graden omkeren wordt genegeerd', async () => {
  await openLesson(pageA, 's2-richting');
  await setCode(pageA, snake[1].solution);
  await pageA.locator('.game-card .btn.primary').first().click();
  await pageA.waitForFunction(() => document.querySelector('canvas.game-canvas').dataset.state === 'bezig');
  await pageA.keyboard.press('ArrowDown');
  await pageA.waitForFunction(() => document.querySelector('canvas.game-canvas').dataset.direction === 'omlaag');
  await pageA.keyboard.press('ArrowUp');
  await pageA.waitForTimeout(500);
  const state = await pageA.locator('canvas.game-canvas').evaluate((c) => ({ ...c.dataset }));
  assert.equal(state.direction, 'omlaag');
});

await step('Snake: kapotte code geeft een Nederlandse foutmelding en crasht niet', async () => {
  await openLesson(pageA, 's2-start');
  await setCode(pageA, 'def nieuwe_richting(richting, toets):\n    return richting +\n');
  await pageA.locator('.game-card .btn.primary').first().click();
  await pageA.waitForFunction(() => /\S/.test(document.querySelector('.game-msg.error')?.textContent ?? ''), null, { timeout: 10000 });
  assert.equal(await pageA.locator('canvas.game-canvas').count(), 1);
});

await step('Snake: Thonny-bestand downloaden bevat kindcode en spelmotor', async () => {
  await openLesson(pageA, 's2-start');
  await setCode(pageA, snake[0].solution.replace('# ', '# mijn-eigen-regel '));
  await pageA.locator('details.local').evaluate((d) => (d.open = true));
  const [dl] = await Promise.all([pageA.waitForEvent('download'), pageA.getByRole('button', { name: /Download snake\.py/ }).click()]);
  assert.equal(dl.suggestedFilename(), 'snake.py');
  const txt = readFileSync(await dl.path(), 'utf8');
  assert.match(txt, /class Spel/);
  assert.match(txt, /def nieuwe_richting/);
  assert.match(txt, /tkinter/);
});

// ---------- 3. Hervatten ----------
let wip = 'print("werk in uitvoering 123")\n';
await step('hervatten: code blijft na herladen en staat op de server', async () => {
  await openLesson(pageA, 'm1-print');
  await setCode(pageA, wip);
  await syncSaved(pageA);
  await pageA.reload();
  await pageA.waitForSelector('.code-input');
  assert.equal(await pageA.inputValue('.code-input'), wip);
});

await step('hervatten: andere browser (schone context) na inloggen — startpagina wijst naar laatste les', async () => {
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const pageB = await newPage(ctxB, 'apparaat-2');
  await login(pageB, 'kobi_test', 'geheim123', false);
  await pageB.goto(URL_);
  await pageB.waitForSelector('.module');
  assert.match(await pageB.textContent('.hero'), /Alle lessen klaar/);
  assert.equal(await pageB.locator('.lesson-link .l-state.klaar').count(), LESSONS.length, 'alle voortgang komt van de server');
  await openLesson(pageB, 'm1-print');
  assert.equal(await pageB.inputValue('.code-input'), wip, 'code komt van de server');
  await pageB.goto(`${URL_}/#/les/s2-start`);
  await pageB.waitForSelector('canvas.game-canvas');
  assert.equal(await pageB.locator('canvas.game-canvas').count(), 1, 'voortgang (Python klaar) is op de server bewaard');
  await ctxB.close();
});

await step('hervatten: uitloggen (met wissen van het apparaat) en weer inloggen haalt voortgang van de server', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await newPage(ctx, 'hervat');
  await register(p, 'resume_kid', 'geheim123', false);
  await openLesson(p, 'm1-print');
  await setCode(p, 'print("halverwege")\n');
  await syncSaved(p);
  await p.goto(`${URL_}/#/account`);
  await p.locator('#wipe').check();
  await p.locator('#logout').click();
  await p.waitForSelector('a[href="#/inloggen"]');
  assert.doesNotMatch(await p.evaluate(() => JSON.stringify({ ...localStorage })), /halverwege/, 'apparaat is gewist');
  await login(p, 'resume_kid', 'geheim123', false);
  await p.goto(URL_);
  await p.waitForSelector('#resume');
  assert.match(await p.locator('#resume').getAttribute('href'), /#\/les\/m1-print$/);
  await p.locator('#resume').click();
  await p.waitForSelector('.code-input');
  assert.match(await p.inputValue('.code-input'), /halverwege/);
  await ctx.close();
});

// ---------- 3b. E-mail: verificatie, herstel, koppelen ----------
await step('nieuw account: zonder bevestiging geen toegang, verkeerde e-mailherhaling wordt geweigerd', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await newPage(ctx, 'verificatie');
  await p.goto(`${URL_}/#/inloggen`);
  await p.click('#tab-register');
  await p.fill('#alias', 'wacht_kind');
  await p.fill('#email', 'ouder@example.test');
  await p.fill('#email2', 'andere@example.test');
  await p.getByRole('button', { name: 'Account maken', exact: true }).last().click();
  await p.waitForFunction(() => /niet hetzelfde/.test(document.querySelector('.form-error')?.textContent ?? ''));
  await p.fill('#email2', 'ouder@example.test');
  await p.getByRole('button', { name: 'Account maken', exact: true }).last().click();
  await p.waitForSelector('#mail-sent');
  await p.getByRole('link', { name: 'Naar inloggen' }).click();
  await p.fill('#alias', 'wacht_kind');
  await p.fill('#pw', 'geheim123');
  await p.locator('form button[type=submit]').click();
  await p.waitForFunction(() => /klopt niet/.test(document.querySelector('.form-error')?.textContent ?? ''));
  assert.equal(await p.locator('#account-nav a[href="#/account"]').count(), 0);
  await p.goto(`${URL_}/#/bevestigen/verzonnen`);
  await p.fill('#newpw', 'geheim123');
  await p.getByRole('button', { name: 'Wachtwoord opslaan' }).click();
  await p.waitForFunction(() => /werkt niet/.test(document.querySelector('.form-error')?.textContent ?? ''));
  const stored = JSON.stringify(app.db.prepare('SELECT * FROM tokens').all());
  assert.ok(!stored.includes(mailLink(outbox.at(-1)).split('/').pop()), 'token staat gehasht in de database');
  await ctx.close();
});

await step('opnieuw aanvragen: oude bevestigingslink vervalt, nieuwe werkt', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await newPage(ctx, 'opnieuw');
  const first = mailLink(outbox.at(-1));
  await p.goto(`${URL_}/#/opnieuw`);
  await p.fill('#alias', 'wacht_kind');
  await p.fill('#email', 'ouder@example.test');
  await p.getByRole('button', { name: /opnieuw sturen/ }).click();
  await p.waitForSelector('#mail-sent');
  await p.waitForFunction(() => true);
  for (let i = 0; i < 50 && mailLink(outbox.at(-1)) === first; i++) await new Promise((r) => setTimeout(r, 50));
  assert.notEqual(mailLink(outbox.at(-1)), first);
  await p.goto(`${URL_}/${first}`);
  await p.fill('#newpw', 'geheim123');
  await p.getByRole('button', { name: 'Wachtwoord opslaan' }).click();
  await p.waitForFunction(() => /werkt niet/.test(document.querySelector('.form-error')?.textContent ?? ''));
  await p.goto(`${URL_}/${mailLink(outbox.at(-1))}`);
  await p.fill('#newpw', 'geheim123');
  await p.getByRole('button', { name: 'Wachtwoord opslaan' }).click();
  await p.waitForSelector('#confirm-done');
  await login(p, 'wacht_kind', 'geheim123', false);
  await ctx.close();
});

await step('wachtwoord vergeten: mail, nieuw wachtwoord, andere sessie ingetrokken, link eenmalig', async () => {
  const ctxOld = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const old = await newPage(ctxOld, 'oude-sessie');
  await register(old, 'vergeet_kind', 'oud-wachtwoord', false);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await newPage(ctx, 'herstel');
  const before = outbox.length;
  await p.goto(`${URL_}/#/inloggen`);
  await p.getByRole('link', { name: 'Wachtwoord vergeten?' }).click();
  await p.getByRole('heading', { name: 'Wachtwoord vergeten' }).waitFor();
  await p.fill('#alias', 'vergeet_kind');
  await p.fill('#email', 'ouder-vergeet_kind@example.test');
  await p.getByRole('button', { name: /herstellink/ }).click();
  await p.waitForSelector('#mail-sent');
  for (let i = 0; i < 50 && outbox.length === before; i++) await new Promise((r) => setTimeout(r, 50));
  const link = mailLink(outbox.at(-1));
  assert.match(link, /^#\/herstel\//, JSON.stringify(outbox.slice(-2).map((m) => [m.to, m.subject])));
  await p.goto(`${URL_}/${link}`);
  await p.fill('#newpw', 'nieuw-wachtwoord');
  await p.getByRole('button', { name: 'Wachtwoord opslaan' }).click();
  await p.waitForSelector('#confirm-done');
  await old.reload();
  await old.waitForSelector('a[href="#/inloggen"]');
  await p.reload();
  await p.fill('#newpw', 'nog-eentje');
  await p.getByRole('button', { name: 'Wachtwoord opslaan' }).click();
  await p.waitForFunction(() => /werkt niet/.test(document.querySelector('.form-error')?.textContent ?? ''));
  await login(p, 'vergeet_kind', 'nieuw-wachtwoord', false);
  await ctxOld.close();
  await ctx.close();
});

await step('bestaand account zonder e-mail: voortgang blijft, koppelen via bevestigingslink', async () => {
  const salt = randomBytes(16);
  const hash = `scrypt$${salt.toString('base64')}$${scryptSync('oud-wachtwoord', salt, 64, { N: 16384, r: 8, p: 1 }).toString('base64')}`;
  const id = Number(app.db.prepare('INSERT INTO users (alias, password_hash, last_lesson, created_at) VALUES (?,?,?,?)').run('oude_kobi', hash, 'm1-print', 1).lastInsertRowid);
  app.db.prepare('INSERT INTO progress VALUES (?,?,?,?)').run(id, 'm1-print', JSON.stringify({ code: 'print("oud werk")', passed: [], done: false }), 5);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await newPage(ctx, 'legacy');
  await login(p, 'oude_kobi', 'oud-wachtwoord', false);
  await p.goto(URL_);
  await p.waitForSelector('#email-notice');
  await openLesson(p, 'm1-print');
  assert.match(await p.inputValue('.code-input'), /oud werk/);
  await p.goto(`${URL_}/#/account`);
  await p.fill('#linkemail', 'ouder-oud@example.test');
  await p.fill('#linkpw', 'oud-wachtwoord');
  await p.getByRole('button', { name: 'Stuur bevestigingsmail' }).click();
  await p.waitForSelector('.form-success:not(:empty)');
  const mail = outbox.at(-1);
  assert.equal(mail.to, 'ouder-oud@example.test');
  await p.goto(`${URL_}/${mailLink(mail)}`);
  await p.getByRole('button', { name: /koppel dit e-mailadres/ }).click();
  await p.waitForSelector('#confirm-done');
  await p.goto(`${URL_}/#/account`);
  assert.match(await p.textContent('#email-linked'), /o\*\*\*@example\.test/);
  await p.goto(URL_);
  await p.waitForSelector('.module');
  assert.equal(await p.locator('#email-notice').count(), 0);
  await ctx.close();
});

// ---------- 4. Privacy op gedeeld apparaat ----------
await step('gedeeld apparaat: niets blijvend lokaal, uitloggen wist alles, tweede kind ziet niets', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await newPage(ctx, 'gedeeld');
  await register(p, 'sam_gedeeld', 'geheim123', true);
  await openLesson(p, 'm1-print');
  await setCode(p, 'print("geheim van Sam")\n');
  await syncSaved(p);
  const ls = await p.evaluate(() => JSON.stringify({ ...localStorage }));
  assert.doesNotMatch(ls, /geheim van Sam/, 'geen code in localStorage');
  const cookies = await ctx.cookies();
  const sid = cookies.find((c) => c.name === 'ck_sid');
  assert.ok(sid && sid.httpOnly, 'sessiecookie is HttpOnly');
  assert.ok(sid.expires === -1, 'sessiecookie verdwijnt bij sluiten browser');
  await p.goto(`${URL_}/#/account`);
  await p.locator('#logout').click();
  await p.waitForSelector('a[href="#/inloggen"]');
  const after = await p.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  assert.doesNotMatch(after, /geheim van Sam/);
  await openLesson(p, 'm1-print');
  assert.doesNotMatch(await p.inputValue('.code-input'), /geheim van Sam/, 'volgende kind ziet de code niet');
  await register(p, 'noor_gedeeld', 'geheim123', true);
  await openLesson(p, 'm1-print');
  assert.doesNotMatch(await p.inputValue('.code-input'), /geheim van Sam/);
  await ctx.close();
});

await step('account verwijderen wist de serverdata', async () => {
  await pageA.goto(`${URL_}/#/account`);
  await pageA.fill('#delpw', 'geheim123');
  await pageA.getByRole('button', { name: /Account verwijderen|Verwijder/ }).last().click();
  await pageA.locator('dialog[open]').getByRole('button', { name: /Ja, verwijder alles/ }).click();
  await pageA.waitForSelector('a[href="#/inloggen"]');
  assert.equal(app.db.prepare("SELECT COUNT(*) c FROM users WHERE alias='kobi_test'").get().c, 0);
});

await step('geen fouten in de browserconsole', async () => {
  assert.deepEqual(problems, []);
});

await browser.close();
await new Promise((r) => app.server.close(r));
rmSync(dir, { recursive: true, force: true });

const failed = results.filter((r) => !r.ok);
console.log(`\nE2E: ${results.length - failed.length} geslaagd, ${failed.length} mislukt`);
process.exit(failed.length ? 1 : 0);
