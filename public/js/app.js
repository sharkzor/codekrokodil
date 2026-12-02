import { h, confirmDialog, dialog, announce, crocSvg } from './ui.js';
import * as store from './store.js';
import { MODULES, LESSONS, lessonById, lessonsOf } from './content.js';
import { isDone, lockReason, moduleProgress, resumeLesson, isUnlocked } from './curriculum.js';
import { renderLesson } from './lesson.js';
import { renderParents } from './parents.js';

const main = document.getElementById('main');
const headerNav = document.getElementById('account-nav');
let current = null;

function setTitle(text) {
  document.title = text ? `${text} · CodeKrokodil` : 'CodeKrokodil – leer Python en maak Snake';
}

function renderHeader() {
  const user = store.currentUser();
  headerNav.replaceChildren(
    user
      ? h('a', { class: 'nav-link account', href: '#/account', 'aria-label': `Mijn account: ${user.alias}` }, '🐊 ', user.alias)
      : h('a', { class: 'nav-link account', href: '#/inloggen' }, 'Inloggen'),
  );
}

function page(title, ...children) {
  setTitle(title);
  return h('div', { class: 'page' }, ...children);
}

// ---------- Start ----------
function homePage() {
  const user = store.currentUser();
  const resume = resumeLesson();
  const started = LESSONS.some((l) => store.getLesson(l.id));
  const allDone = LESSONS.every((l) => isDone(l.id));

  const hero = h(
    'section',
    { class: 'hero card', 'aria-labelledby': 'page-title' },
    crocSvg(110),
    h(
      'div',
      {},
      h('h1', { id: 'page-title', tabindex: '-1' }, user ? `Hoi ${user.alias}!` : 'Welkom bij CodeKrokodil!'),
      h('p', { class: 'hero-text' }, 'Leer Python met Kobi de krokodil en maak daarna je eigen Snake-spel. Je schrijft zelf echte code, direct in je browser.'),
      allDone
        ? h('p', { class: 'badge-line' }, '🏆 Alle lessen klaar! Jij bent een echte programmeur. Speel je Snake nog eens en verzin nieuwe regels.')
        : resume
          ? h('a', { class: 'btn primary big', id: 'resume', href: `#/les/${resume.id}` }, started ? `▶ Ga verder: ${resume.title}` : `▶ Start met les 1: ${resume.title}`)
          : null,
    ),
  );

  const guestNote = user
    ? null
    : h(
        'aside',
        { class: 'notice' },
        h('p', {}, h('strong', {}, 'Zonder account'), ' blijft je werk alleen op dit apparaat. Met een account (alleen een bijnaam en een wachtwoord) kun je overal verder waar je gebleven was.'),
        h('p', { class: 'row' }, h('a', { class: 'btn', href: '#/inloggen' }, 'Inloggen of account maken')),
      );

  const cards = MODULES.map((m) => {
    const { done, total } = moduleProgress(m.id);
    return h(
      'section',
      { class: `card module module-${m.id}`, 'aria-labelledby': `mod-${m.id}` },
      h('div', { class: 'module-head' }, h('span', { class: 'module-emoji', 'aria-hidden': 'true' }, m.emoji), h('div', {}, h('h2', { id: `mod-${m.id}` }, m.title), h('p', {}, m.blurb))),
      h('div', { class: 'progress', role: 'img', 'aria-label': `${done} van ${total} lessen klaar` }, h('span', { style: `width:${(done / total) * 100}%` })),
      h('p', { class: 'progress-text' }, `${done} van ${total} lessen klaar`),
      h(
        'ol',
        { class: 'lessons' },
        ...lessonsOf(m.id).map((l) => {
          const lock = lockReason(l);
          const done = isDone(l.id);
          const started = !!store.getLesson(l.id);
          const state = done ? 'klaar' : lock ? 'op slot' : started ? 'bezig' : 'nieuw';
          const body = [h('span', { class: 'l-emoji', 'aria-hidden': 'true' }, done ? '✅' : lock ? '🔒' : l.emoji), h('span', { class: 'l-title' }, l.title), h('span', { class: `l-state ${state.replace(' ', '-')}` }, state)];
          return h('li', {}, lock ? h('span', { class: 'lesson-link locked', title: lock.text }, ...body, h('span', { class: 'sr-only' }, lock.text)) : h('a', { class: 'lesson-link', href: `#/les/${l.id}`, dataset: { lesson: l.id } }, ...body));
        }),
      ),
    );
  });

  return page('', hero, guestNote, h('div', { class: 'modules' }, ...cards), privacyStrip());
}

function privacyStrip() {
  return h(
    'p',
    { class: 'strip' },
    '🔒 Je code draait alleen in jouw browser, nooit op onze server. ',
    h('a', { href: '#/ouders' }, 'Info voor ouders'),
  );
}

// ---------- Inloggen ----------
function authPage(initialMode = 'login') {
  let mode = initialMode;
  const err = h('p', { class: 'form-error', role: 'alert' });
  const alias = h('input', { id: 'alias', name: 'alias', class: 'input', autocomplete: 'username', autocapitalize: 'off', spellcheck: 'false', required: true, maxlength: '20' });
  const pw = h('input', { id: 'pw', name: 'password', class: 'input', type: 'password', autocomplete: 'current-password', required: true, minlength: '6' });
  const show = h('input', { type: 'checkbox', id: 'showpw', onchange: () => (pw.type = show.checked ? 'text' : 'password') });
  const shared = h('input', { type: 'checkbox', id: 'shared', checked: true });
  const submit = h('button', { type: 'submit', class: 'btn primary big' });
  const heading = h('h1', { id: 'page-title', tabindex: '-1' });
  const hint = h('p', { class: 'field-hint', id: 'alias-hint' });
  const tabs = ['login', 'register'].map((m) =>
    h('button', { type: 'button', class: 'tab', role: 'tab', 'aria-selected': String(m === mode), id: `tab-${m}`, onclick: () => setMode(m) }, m === 'login' ? 'Inloggen' : 'Account maken'),
  );

  function setMode(m) {
    mode = m;
    tabs.forEach((t, i) => t.setAttribute('aria-selected', String(['login', 'register'][i] === m)));
    heading.textContent = m === 'login' ? 'Inloggen' : 'Maak een account';
    submit.textContent = m === 'login' ? 'Inloggen' : 'Account maken';
    pw.autocomplete = m === 'login' ? 'current-password' : 'new-password';
    hint.textContent = m === 'register' ? 'Kies een bijnaam (geen echte naam!) van 3 tot 20 tekens: letters, cijfers, - of _. Een wachtwoord heeft minstens 6 tekens.' : '';
    err.textContent = '';
  }

  const form = h(
    'form',
    { class: 'card form', novalidate: true, 'aria-labelledby': 'page-title' },
    h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Kies' }, ...tabs),
    heading,
    h('div', { class: 'field' }, h('label', { for: 'alias' }, 'Bijnaam'), alias, hint),
    h('div', { class: 'field' }, h('label', { for: 'pw' }, 'Wachtwoord'), pw, h('label', { class: 'check', for: 'showpw' }, show, ' Laat wachtwoord zien')),
    h('div', { class: 'field' }, h('label', { class: 'check', for: 'shared' }, shared, ' Dit is een gedeelde computer'), h('p', { class: 'field-hint' }, 'Aangevinkt: na sluiten van de browser moet je opnieuw inloggen en blijft je code niet achter op dit apparaat. Haal het vinkje weg als alleen jij deze computer gebruikt.')),
    err,
    submit,
    h('p', {}, h('a', { href: '#/' }, 'Liever zonder account verder')),
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    submit.disabled = true;
    try {
      await store.authenticate(mode, { alias: alias.value.trim(), password: pw.value, shared: shared.checked });
      renderHeader();
      if (store.hasGuestProgress()) {
        const add = await dialog({
          title: 'Voortgang van dit apparaat gevonden',
          body: h('p', {}, 'Er staat werk op dit apparaat dat je deed zonder account. Wil je dit toevoegen aan jouw account? Kies “Nee, wissen” als dit niet van jou is.'),
          actions: [{ label: 'Nee, wissen', value: false, cancel: true }, { label: 'Ja, toevoegen', value: true, kind: 'primary' }],
        });
        if (add) store.mergeGuestIntoAccount();
        else store.clearGuest();
      }
      location.hash = '#/';
      route();
    } catch (ex) {
      err.textContent = ex.message;
      alias.focus();
    } finally {
      submit.disabled = false;
    }
  });
  setMode(mode);
  return page(mode === 'login' ? 'Inloggen' : 'Account maken', form);
}

// ---------- Account ----------
function accountPage() {
  const user = store.currentUser();
  if (!user) return authPage('login');
  const msg = h('p', { class: 'form-success', role: 'status' });
  const err = h('p', { class: 'form-error', role: 'alert' });

  const logoutWipe = h('input', { type: 'checkbox', id: 'wipe', checked: user.sharedDevice });
  const logoutBtn = h('button', { type: 'button', class: 'btn primary', id: 'logout', onclick: async () => {
    await store.logout({ wipeDevice: logoutWipe.checked });
    renderHeader();
    location.hash = '#/';
    route();
    announce('Je bent uitgelogd.');
  } }, 'Uitloggen');

  const oldPw = h('input', { class: 'input', type: 'password', id: 'oldpw', autocomplete: 'current-password' });
  const newPw = h('input', { class: 'input', type: 'password', id: 'newpw', autocomplete: 'new-password', minlength: '6' });
  const pwForm = h('form', { class: 'form-inline', novalidate: true },
    h('div', { class: 'field' }, h('label', { for: 'oldpw' }, 'Huidig wachtwoord'), oldPw),
    h('div', { class: 'field' }, h('label', { for: 'newpw' }, 'Nieuw wachtwoord (minstens 6 tekens)'), newPw),
    h('button', { type: 'submit', class: 'btn' }, 'Wachtwoord wijzigen'),
  );
  pwForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    msg.textContent = err.textContent = '';
    try {
      const { api } = await import('./api.js');
      await api('POST', '/api/password', { password: oldPw.value, newPassword: newPw.value });
      msg.textContent = 'Je wachtwoord is gewijzigd. Op andere apparaten ben je uitgelogd.';
      oldPw.value = newPw.value = '';
    } catch (ex) {
      err.textContent = ex.message;
    }
  });

  const wipeBtn = h('button', { type: 'button', class: 'btn', onclick: async () => {
    if (await confirmDialog('Alles van dit apparaat wissen?', 'Je code en voortgang worden van dit apparaat gewist. Wat in je account staat, blijft bewaard en komt terug als je weer inlogt.', 'Wis dit apparaat')) {
      await store.logout({ wipeDevice: true });
      store.wipeDevice();
      renderHeader();
      location.hash = '#/';
      route();
    }
  } }, '🧹 Wis alles van dit apparaat en log uit');

  const delPw = h('input', { class: 'input', type: 'password', id: 'delpw', autocomplete: 'current-password' });
  const delBtn = h('button', { type: 'button', class: 'btn danger', onclick: async () => {
    err.textContent = '';
    if (!(await confirmDialog('Account verwijderen?', 'Je account, code en voortgang worden voorgoed verwijderd. Dit kan niet ongedaan gemaakt worden.', 'Ja, verwijder alles'))) return;
    try {
      await store.deleteAccount(delPw.value);
      renderHeader();
      location.hash = '#/';
      route();
    } catch (ex) {
      err.textContent = ex.message;
    }
  } }, 'Account verwijderen');

  return page(
    'Mijn account',
    h('section', { class: 'card', 'aria-labelledby': 'page-title' },
      h('h1', { id: 'page-title', tabindex: '-1' }, `🐊 ${user.alias}`),
      h('p', {}, user.sharedDevice ? 'Je bent ingelogd op een gedeelde computer. Je code wordt bij uitloggen van dit apparaat gewist.' : 'Je bent ingelogd op een eigen computer. Je code blijft ook op dit apparaat bewaard.'),
      h('p', { class: 'row' }, h('label', { class: 'check', for: 'wipe' }, logoutWipe, ' Wis mijn code van dit apparaat bij uitloggen')),
      logoutBtn,
    ),
    h('section', { class: 'card', 'aria-labelledby': 'h-pw' }, h('h2', { id: 'h-pw' }, 'Wachtwoord'), pwForm, msg, err),
    h('section', { class: 'card', 'aria-labelledby': 'h-priv' },
      h('h2', { id: 'h-priv' }, 'Privacy en opruimen'),
      h('p', {}, 'Wil je dat er niets meer van jou op deze computer staat? Wis dan het apparaat.'),
      wipeBtn,
    ),
    h('section', { class: 'card danger-zone', 'aria-labelledby': 'h-del' },
      h('h2', { id: 'h-del' }, 'Account verwijderen'),
      h('div', { class: 'field' }, h('label', { for: 'delpw' }, 'Wachtwoord ter bevestiging'), delPw),
      delBtn,
    ),
  );
}

// ---------- Les ----------
function lessonPage(id) {
  const lesson = lessonById(id);
  if (!lesson) return notFound();
  const lock = lockReason(lesson);
  if (lock) {
    return page(
      'Les op slot',
      h('section', { class: 'card', 'aria-labelledby': 'page-title' },
        h('h1', { id: 'page-title', tabindex: '-1' }, `🔒 ${lesson.title}`),
        h('p', {}, lock.text),
        h('a', { class: 'btn primary', href: `#/les/${lock.lesson.id}` }, `Ga naar “${lock.lesson.title}”`),
      ),
    );
  }
  setTitle(lesson.title);
  const view = renderLesson(lesson);
  current = view;
  return { el: view.el, view };
}

function notFound() {
  return page('Niet gevonden', h('section', { class: 'card' }, h('h1', { id: 'page-title', tabindex: '-1' }, 'Deze pagina bestaat niet'), h('a', { class: 'btn primary', href: '#/' }, 'Terug naar start')));
}

// ---------- Router ----------
function route() {
  if (current) {
    current.dispose();
    current = null;
  }
  const hash = location.hash || '#/';
  const [path, ...rest] = hash.slice(1).split('/').filter(Boolean);
  let result;
  if (!path) result = homePage();
  else if (path === 'inloggen') result = authPage('login');
  else if (path === 'account') result = accountPage();
  else if (path === 'ouders') result = renderParents(setTitle);
  else if (path === 'les' && rest[0]) result = lessonPage(rest[0]);
  else result = notFound();
  const el = result.el ?? result;
  main.replaceChildren(el);
  window.scrollTo(0, 0);
  const heading = main.querySelector('#page-title, #lesson-title');
  heading?.focus({ preventScroll: true });
  if (path === 'ouders' && rest[0]) document.getElementById(rest[0])?.scrollIntoView();
  document.body.dataset.route = path || 'start';
}

window.addEventListener('hashchange', route);
window.addEventListener('pagehide', () => current?.dispose());

await store.init();
renderHeader();
route();
document.body.classList.add('ready');
void isUnlocked;
