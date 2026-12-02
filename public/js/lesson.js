import { h, announce, copyText, download, confirmDialog, crocSvg } from './ui.js';
import { createEditor } from './editor.js';
import { createConsole } from './console.js';
import { PythonRunner } from './runner.js';
import { createChecker, runChecks } from './checks.js';
import { SnakeGame } from './game.js';
import { thonnySnake } from './snakecode.js';
import { getLesson, saveLesson, setLast, onSyncStatus, syncStatus, currentUser } from './store.js';
import { nextLesson } from './curriculum.js';
import { lessonsOf } from './content.js';

const PHASES = [
  { id: 'voorspel', label: 'Voorspel', icon: '🔮' },
  { id: 'run', label: 'Run', icon: '▶️' },
  { id: 'wijzig', label: 'Wijzig', icon: '✏️' },
  { id: 'check', label: 'Check', icon: '✅' },
];

const SYNC_TEXT = {
  lokaal: () => (currentUser() ? 'Bewaard op dit apparaat' : 'Bewaard op dit apparaat (je bent niet ingelogd)'),
  bezig: () => 'Opslaan…',
  opgeslagen: () => 'Opgeslagen ✓ op dit apparaat en in je account',
  offline: () => 'Geen verbinding: bewaard op dit apparaat, wordt later opgeslagen',
};

function initialCode(lesson) {
  const saved = getLesson(lesson.id);
  if (saved?.code) return saved.code;
  if (lesson.kind === 'snake') {
    const list = lessonsOf('snake');
    const prev = list[list.indexOf(lesson) - 1];
    const prevCode = prev && getLesson(prev.id)?.code;
    if (prevCode) return prevCode;
  }
  return lesson.starter;
}

export function renderLesson(lesson) {
  const saved = getLesson(lesson.id) ?? {};
  const st = {
    code: initialCode(lesson),
    predicted: !!saved.predicted,
    predictChoice: saved.predictChoice ?? null,
    ran: !!saved.ran,
    passed: saved.passed ?? [],
    done: !!saved.done,
    flags: saved.flags ?? {},
    hints: saved.hints ?? 0,
  };
  const isSnake = lesson.kind === 'snake';
  const list = lessonsOf(lesson.module);
  const number = list.indexOf(lesson) + 1;
  const disposers = [];
  let backup = null;
  let codeChanged = () => {};

  const persist = () =>
    saveLesson(lesson.id, {
      code: st.code,
      predicted: st.predicted,
      predictChoice: st.predictChoice,
      ran: st.ran,
      passed: st.passed,
      done: st.done,
      flags: st.flags,
      hints: st.hints,
    });
  // Een lesopening telt als "bezig", zodat je morgen hier verder kunt.
  setLast(lesson.id);
  if (!getLesson(lesson.id)) persist();

  const runner = new PythonRunner();
  const checker = createChecker();
  disposers.push(() => runner.kill(), () => checker.dispose());

  // ---- editor ----
  const editor = createEditor({
    value: st.code,
    label: 'Python-code',
    onChange: (v) => {
      st.code = v;
      codeChanged();
      persist();
    },
  });
  const tip = h('p', { id: 'editor-tip', class: 'tip' }, 'Tip: met Tab spring je 4 spaties in. Wil je met Tab de editor verlaten? Druk eerst op Escape.');
  const syncEl = h('p', { class: 'sync', role: 'status' });
  const updateSync = () => (syncEl.textContent = SYNC_TEXT[syncStatus()]?.() ?? '');
  updateSync();
  disposers.push(onSyncStatus(updateSync));

  const copyBtn = h('button', { type: 'button', class: 'btn', onclick: async () => {
    announce((await copyText(st.code)) ? 'Code gekopieerd.' : 'Kopiëren is niet gelukt. Selecteer de code en druk op Ctrl+C.');
    flash(copyBtn, 'Gekopieerd ✓');
  } }, '📋 Kopieer code');
  const downloadBtn = h('button', { type: 'button', class: 'btn', onclick: () => download(isSnake ? 'snake-regels.py' : `kobi-${lesson.id}.py`, st.code) }, '⬇️ Download .py');
  const resetBtn = h('button', { type: 'button', class: 'btn ghost', onclick: async () => {
    if (await confirmDialog('Opnieuw beginnen?', 'Je eigen code wordt vervangen door de beginversie van deze les.', 'Ja, opnieuw beginnen')) {
      backup = st.code;
      setCode(lesson.starter);
      announce('De beginversie is teruggezet.');
      restoreBtn.hidden = false;
    }
  } }, '↺ Opnieuw beginnen');
  const restoreBtn = h('button', { type: 'button', class: 'btn ghost', hidden: true, onclick: () => {
    if (backup !== null) setCode(backup);
    restoreBtn.hidden = true;
  } }, '↩ Zet mijn code terug');

  function setCode(value) {
    editor.value = value;
    st.code = value;
    codeChanged();
    persist();
  }
  function flash(btn, text) {
    const old = btn.textContent;
    btn.textContent = text;
    setTimeout(() => (btn.textContent = old), 1500);
  }

  const localHelp = h(
    'details',
    { class: 'local' },
    h('summary', {}, '💻 Op je eigen computer draaien (Thonny)'),
    h(
      'div',
      { class: 'local-body' },
      isSnake
        ? h('p', {}, 'Download het volledige spel als één bestand, open het in Thonny en druk op Run. Het spel gebruikt jouw regels van hierboven en werkt zonder internet.')
        : h('p', {}, 'Kopieer je code of download het bestand en open het in Thonny. Druk op de groene Run-knop: je invoer typ je daar in het Shell-venster.'),
      h('div', { class: 'row' }, ...(isSnake
        ? [
            h('button', { type: 'button', class: 'btn primary', onclick: () => download('snake.py', thonnySnake(st.code)) }, '⬇️ Download snake.py voor Thonny'),
            h('button', { type: 'button', class: 'btn', onclick: async (e) => {
              announce((await copyText(thonnySnake(st.code))) ? 'Volledig spel gekopieerd.' : 'Kopiëren niet gelukt.');
              flash(e.currentTarget, 'Gekopieerd ✓');
            } }, '📋 Kopieer volledig spel'),
          ]
        : [])),
      h('p', {}, h('a', { href: '#/ouders' }, 'Uitleg voor ouders: Thonny installeren en gebruiken')),
    ),
  );

  // ---- uitvoer (Python) of spel (Snake) ----
  const term = createConsole();
  let running = false;
  const runBtn = h('button', { type: 'button', class: 'btn primary', onclick: runProgram }, '▶ Uitvoeren');
  const stopBtn = h('button', { type: 'button', class: 'btn danger', disabled: true, onclick: stopProgram }, '■ Stop');

  async function runProgram() {
    if (running) return;
    running = true;
    runBtn.disabled = true;
    stopBtn.disabled = false;
    term.clear();
    term.setStatus('Je programma draait…', 'info');
    const res = await runner.run({
      code: st.code,
      inputs: null,
      onOutput: (t) => term.write(t),
      onInput: (prompt) => term.ask(prompt),
    });
    running = false;
    runBtn.disabled = false;
    stopBtn.disabled = true;
    term.cancelInput();
    if (res.stopped) term.setStatus('Gestopt.', 'info');
    else if (!res.ok) {
      term.setStatus(res.friendly, 'error');
      announce(res.friendly);
    } else {
      term.setStatus('Klaar! Je programma is afgelopen.', 'ok');
      announce('Het programma is klaar.');
    }
    if (!st.ran) {
      st.ran = true;
      persist();
    }
    if (activePhase === 'run' && res.ok) show('wijzig');
  }
  function stopProgram() {
    term.cancelInput();
    runner.stop();
  }

  // Snake
  let game = null;
  let gameCard = null;
  let loadedCode = null;
  if (isSnake) {
    const canvas = h('canvas', { class: 'game-canvas', tabindex: '0', role: 'img', 'aria-label': 'Snake-speelveld. Gebruik de pijltjestoetsen of W, A, S, D om te sturen.', 'aria-describedby': 'game-help' });
    const scoreEl = h('output', { class: 'stat' }, '0');
    const lenEl = h('output', { class: 'stat' }, '0');
    const msgEl = h('p', { class: 'game-msg', role: 'status' });
    const startBtn = h('button', { type: 'button', class: 'btn primary', onclick: onStart }, '▶ Start');
    const pauseBtn = h('button', { type: 'button', class: 'btn', onclick: () => game.togglePause(), disabled: true }, '⏸ Pauze');
    const dpad = h(
      'div',
      { class: 'dpad', role: 'group', 'aria-label': 'Richtingknoppen' },
      ...[['omhoog', '▲', 'up'], ['links', '◀', 'left'], ['omlaag', '▼', 'down'], ['rechts', '▶', 'right']].map(([dir, sym, cls]) =>
        h('button', { type: 'button', class: `dpad-btn ${cls}`, 'aria-label': dir, 'data-dir': dir, onclick: () => game.press(dir) }, sym),
      ),
    );
    game = new SnakeGame(canvas, runner, {
      onChange: (s) => {
        scoreEl.textContent = String(s.score);
        lenEl.textContent = String(s.length);
        msgEl.textContent = s.message;
        msgEl.className = `game-msg ${s.state === 'fout' ? 'error' : s.state === 'afgelopen' ? 'over' : ''}`;
        pauseBtn.disabled = !(s.state === 'bezig' || s.state === 'pauze');
        pauseBtn.textContent = s.state === 'pauze' ? '▶ Verder' : '⏸ Pauze';
        refreshStart(s.state);
        if (s.message) announce(s.message);
      },
      onApple: (n) => {
        if ((st.flags.apples ?? 0) < n) {
          st.flags = { ...st.flags, apples: n };
          persist();
        }
      },
    });
    const refreshStart = (state = game.state) => {
      const dirty = loadedCode !== null && loadedCode !== st.code;
      startBtn.textContent = state === 'pauze' && !dirty ? '▶ Verder' : dirty && (state === 'bezig' || state === 'pauze') ? '↻ Opnieuw met nieuwe code' : state === 'afgelopen' || state === 'fout' ? '↻ Opnieuw spelen' : '▶ Start';
      startBtn.classList.toggle('attention', dirty);
    };
    codeChanged = () => refreshStart();
    async function onStart() {
      if (game.state === 'pauze' && loadedCode === st.code) {
        game.togglePause();
        canvas.focus();
        return;
      }
      startBtn.disabled = true;
      const err = await game.load(st.code);
      startBtn.disabled = false;
      loadedCode = err ? null : st.code;
      if (err) {
        msgEl.textContent = err;
        msgEl.className = 'game-msg error';
        announce(err);
        refreshStart('leeg');
        return;
      }
      game.start();
      canvas.focus();
    }
    gameCard = h(
      'section',
      { class: 'card game-card', 'aria-labelledby': 'game-title' },
      h('h2', { id: 'game-title' }, '🎮 Het spel'),
      h('div', { class: 'game-wrap' }, canvas),
      h('div', { class: 'stats' }, h('span', {}, 'Score ', scoreEl), h('span', {}, 'Lengte ', lenEl)),
      msgEl,
      h('div', { class: 'row' }, startBtn, pauseBtn),
      dpad,
      h('p', { id: 'game-help', class: 'tip' }, 'Sturen: pijltjestoetsen of W A S D. Spatie = pauze. Je code wordt gebruikt zodra je op Start drukt.'),
    );
    gameCard.addEventListener('keydown', (e) => {
      if (e.target === canvas || e.target.closest?.('.dpad')) {
        if (e.key === ' ' && e.target !== canvas) return;
        game.keydown(e);
      }
    });
    disposers.push(() => game.stop());
    // Laat het veld alvast zien met de huidige code.
    game.load(st.code).then((err) => {
      loadedCode = err ? null : st.code;
      if (err) {
        msgEl.textContent = err;
        msgEl.className = 'game-msg error';
      }
      refreshStart();
    });
  }
  // ---- lespaneel ----
  let activePhase = 'voorspel';
  const panels = {};
  const tabs = {};

  function show(id, focus = false) {
    activePhase = id;
    for (const p of PHASES) {
      panels[p.id].hidden = p.id !== id;
      tabs[p.id].setAttribute('aria-selected', String(p.id === id));
      tabs[p.id].tabIndex = p.id === id ? 0 : -1;
    }
    if (focus) panels[id].focus();
  }

  // Voorspel
  const predictCode = h('pre', { class: 'code-sample', tabindex: '0', 'aria-label': 'Voorbeeldcode' }, lesson.predictCode ?? lesson.starter);
  const feedback = h('div', { class: 'feedback', role: 'status', 'aria-live': 'polite' });
  const radios = lesson.predict.options.map((opt, i) =>
    h('label', { class: 'option' }, h('input', { type: 'radio', name: 'voorspel', value: String(i), checked: st.predictChoice === i }), h('span', {}, opt)),
  );
  const toRun = h('button', { type: 'button', class: 'btn primary', hidden: !st.predicted, onclick: () => show('run', true) }, 'Door naar Run →');
  const predictBtn = h('button', { type: 'button', class: 'btn primary', onclick: () => {
    const chosen = radios.findIndex((r) => r.querySelector('input').checked);
    if (chosen < 0) {
      showFeedback(false, 'Kies eerst een antwoord. Gokken mag!', true);
      return;
    }
    st.predicted = true;
    st.predictChoice = chosen;
    persist();
    renderPrediction();
  } }, 'Controleer mijn voorspelling');

  function showFeedback(ok, text, neutral = false) {
    feedback.className = `feedback ${neutral ? 'neutral' : ok ? 'ok' : 'try'}`;
    feedback.textContent = text;
  }
  function renderPrediction() {
    if (!st.predicted) return;
    const ok = st.predictChoice === lesson.predict.answer;
    const correct = lesson.predict.options[lesson.predict.answer];
    showFeedback(ok, ok ? `Goed gedacht! ${lesson.predict.why}` : `Bijna! Het juiste antwoord was: “${correct}”. ${lesson.predict.why}`);
    toRun.hidden = false;
  }

  panels.voorspel = h(
    'div',
    { class: 'panel', tabindex: '-1', role: 'tabpanel', id: 'panel-voorspel', 'aria-labelledby': 'tab-voorspel' },
    h('p', { class: 'lead' }, 'Lees de code en bedenk eerst wat er gebeurt, voordat je iets uitvoert.'),
    predictCode,
    h('fieldset', { class: 'question' }, h('legend', {}, lesson.predict.question), ...radios),
    h('div', { class: 'row' }, predictBtn, toRun),
    feedback,
  );
  renderPrediction();

  // Run
  panels.run = h(
    'div',
    { class: 'panel', tabindex: '-1', role: 'tabpanel', id: 'panel-run', 'aria-labelledby': 'tab-run' },
    h('p', { class: 'lead' }, isSnake ? 'Klik op ▶ Start bij het spel. Klopte je voorspelling? Speel een paar keer om te onderzoeken wat de code doet.' : 'Klik op ▶ Uitvoeren naast de code. Klopte je voorspelling? Zoek het verschil als het anders ging.'),
    isSnake
      ? h('p', {}, 'Wil je de code onderzoeken? Lees de functies en verander niets of juist wel: kijk wat er dan in het spel gebeurt.')
      : h('p', {}, 'Bij input() wacht het programma op jou: typ je antwoord in het zwarte venster en druk op Enter.'),
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn primary', onclick: () => show('wijzig', true) }, 'Ik heb het gezien → Wijzig')),
  );

  // Wijzig
  const hintList = h('ol', { class: 'hint-list' });
  const hintBtn = h('button', { type: 'button', class: 'btn', onclick: () => {
    if (st.hints < lesson.hints.length) {
      st.hints += 1;
      persist();
      renderHints();
      announce(`Hint ${st.hints}: ${lesson.hints[st.hints - 1]}`);
    }
  } }, '💡 Geef me een hint');
  const solutionBtn = h('button', { type: 'button', class: 'btn ghost', hidden: true, onclick: async () => {
    if (await confirmDialog('Voorbeeldoplossing laten zien?', 'Je eigen code wordt vervangen. Je kunt hem daarna terugzetten met “Zet mijn code terug”. Probeer eerst de hints!', 'Toon oplossing')) {
      backup = st.code;
      setCode(lesson.solution);
      restoreBtn.hidden = false;
      announce('De voorbeeldoplossing staat in de editor.');
    }
  } }, '🧭 Toon voorbeeldoplossing');
  function renderHints() {
    hintList.replaceChildren(...lesson.hints.slice(0, st.hints).map((t) => h('li', {}, t)));
    hintBtn.disabled = st.hints >= lesson.hints.length;
    hintBtn.textContent = st.hints === 0 ? '💡 Geef me een hint' : st.hints >= lesson.hints.length ? 'Geen hints meer' : '💡 Nog een hint';
    solutionBtn.hidden = st.hints < lesson.hints.length;
  }
  renderHints();
  panels.wijzig = h(
    'div',
    { class: 'panel', tabindex: '-1', role: 'tabpanel', id: 'panel-wijzig', 'aria-labelledby': 'tab-wijzig' },
    h('p', { class: 'lead' }, 'Nu ben jij aan de beurt. Pas de code aan en probeer het uit.'),
    h('ol', { class: 'tasks' }, ...lesson.tasks.map((t) => h('li', {}, t))),
    h('div', { class: 'row' }, hintBtn, solutionBtn),
    hintList,
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn primary', onclick: () => show('check', true) }, 'Klaar? Naar de check →')),
  );

  // Check
  const resultList = h('ul', { class: 'results' });
  const summary = h('div', { class: 'feedback', role: 'status', 'aria-live': 'polite' });
  const celebrate = h('div', { class: 'celebrate', hidden: true });
  const checkBtn = h('button', { type: 'button', class: 'btn primary', onclick: doCheck }, '✅ Controleer mijn code');

  function renderResults(results) {
    resultList.replaceChildren(
      ...lesson.checks.map((c) => {
        const r = results?.find((x) => x.id === c.id);
        const ok = r ? r.ok : st.passed.includes(c.id);
        const state = r || st.passed.length || st.done ? (ok ? 'ok' : 'nee') : 'open';
        return h(
          'li',
          { class: `result ${state}`, dataset: { check: c.id, state } },
          h('span', { class: 'mark', 'aria-hidden': 'true' }, state === 'ok' ? '✅' : state === 'nee' ? '❌' : '⬜'),
          h('div', {}, h('strong', {}, c.label), h('span', { class: 'sr-only' }, state === 'ok' ? ' – gelukt' : state === 'nee' ? ' – nog niet' : ' – nog niet gecontroleerd'), r && !ok ? h('p', { class: 'why' }, '💡 ', r.message) : null),
        );
      }),
    );
  }
  async function doCheck() {
    checkBtn.disabled = true;
    summary.className = 'feedback neutral';
    summary.textContent = 'Even kijken…';
    const results = await runChecks(lesson, checker, st.code, st.flags);
    checkBtn.disabled = false;
    st.passed = results.filter((r) => r.ok).map((r) => r.id);
    const all = results.every((r) => r.ok);
    if (all) st.done = true;
    persist();
    renderResults(results);
    if (all) {
      summary.className = 'feedback ok';
      summary.textContent = 'Alles klopt! Goed gedaan! 🎉';
      announce('Alle checks zijn gelukt. Goed gedaan!');
      renderCelebrate();
    } else {
      const n = results.filter((r) => !r.ok).length;
      summary.className = 'feedback try';
      summary.textContent = n === results.length ? 'Nog niet helemaal. Lees de tips hieronder en probeer het opnieuw.' : `Bijna! ${n === 1 ? 'Nog 1 ding' : `Nog ${n} dingen`} te doen.`;
      announce(`${summary.textContent} ${results.filter((r) => !r.ok).map((r) => r.message).join(' ')}`);
    }
  }
  function renderCelebrate() {
    const next = nextLesson(lesson);
    celebrate.hidden = false;
    celebrate.replaceChildren(
      crocSvg(72),
      h('div', {},
        h('h3', {}, 'Les gehaald!'),
        h('p', {}, lesson.learned),
        h('div', { class: 'row' },
          next ? h('a', { class: 'btn primary', href: `#/les/${next.id}` }, `Volgende les: ${next.title} →`) : h('a', { class: 'btn primary', href: '#/' }, lesson.module === 'snake' ? '🏁 Klaar! Terug naar start' : 'Naar de Snake-module →'),
        ),
      ),
    );
  }
  panels.check = h(
    'div',
    { class: 'panel', tabindex: '-1', role: 'tabpanel', id: 'panel-check', 'aria-labelledby': 'tab-check' },
    h('p', { class: 'lead' }, 'Ik probeer je code uit met verschillende invoer en kijk of hij doet wat de opdracht vraagt.'),
    resultList,
    h('div', { class: 'row' }, checkBtn),
    summary,
    celebrate,
  );
  renderResults(null);
  if (st.done) renderCelebrate();

  const tablist = h(
    'div',
    { class: 'phases', role: 'tablist', 'aria-label': 'Stappen van deze les' },
    ...PHASES.map((p, i) => {
      const tab = h('button', { type: 'button', role: 'tab', class: 'phase', id: `tab-${p.id}`, 'aria-controls': `panel-${p.id}`, onclick: () => show(p.id) }, h('span', { 'aria-hidden': 'true' }, p.icon), h('span', {}, ` ${i + 1}. ${p.label}`));
      tab.addEventListener('keydown', (e) => {
        const idx = PHASES.findIndex((x) => x.id === activePhase);
        const move = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (move) {
          e.preventDefault();
          const nextTab = PHASES[(idx + move + PHASES.length) % PHASES.length];
          show(nextTab.id);
          tabs[nextTab.id].focus();
        }
      });
      tabs[p.id] = tab;
      return tab;
    }),
  );

  const guide = h(
    'section',
    { class: 'card guide', 'aria-labelledby': 'lesson-title' },
    h('p', { class: 'eyebrow' }, `${lesson.module === 'snake' ? 'Snake' : 'Python'} · les ${number} van ${list.length}`),
    h('h1', { id: 'lesson-title', tabindex: '-1' }, `${lesson.emoji} ${lesson.title}`),
    h('p', { class: 'goal' }, lesson.goal),
    h('div', { html: lesson.story }),
    tablist,
    panels.voorspel,
    panels.run,
    panels.wijzig,
    panels.check,
  );

  const editorCard = h(
    'section',
    { class: 'card editor-card', 'aria-labelledby': 'editor-title' },
    h('h2', { id: 'editor-title' }, isSnake ? '🧠 Jouw Python-regels' : '🧑‍💻 Jouw code'),
    h('div', { class: 'toolbar' }, ...(isSnake ? [] : [runBtn, stopBtn]), copyBtn, downloadBtn, resetBtn, restoreBtn),
    editor.el,
    tip,
    syncEl,
    ...(isSnake ? [] : [h('h3', { class: 'console-title' }, 'Uitvoer'), term.el]),
    localHelp,
  );

  const back = h('a', { class: 'back', href: '#/' }, '← Terug naar start');
  const layout = h('div', { class: `lesson-layout ${isSnake ? 'is-snake' : 'is-python'}` }, ...(isSnake ? [h('div', { class: 'col' }, guide, editorCard), h('div', { class: 'col sticky' }, gameCard)] : [guide, editorCard]));

  const startPhase = st.done || st.passed.length ? 'check' : st.ran ? 'wijzig' : st.predicted ? 'run' : 'voorspel';
  show(startPhase);

  // Ctrl/Cmd+Enter voert uit
  editor.area.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (isSnake) gameCard.querySelector('.btn.primary')?.click();
      else runProgram();
    }
  });

  return {
    el: h('div', { class: 'lesson-page' }, back, layout),
    focusTitle: () => guide.querySelector('#lesson-title').focus(),
    dispose: () => disposers.forEach((fn) => fn()),
    getCode: () => st.code,
  };
}
