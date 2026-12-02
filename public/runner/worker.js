/* Python-runner: draait in een Web Worker. De pagina kan de worker met terminate() hard stoppen. */
importScripts('/vendor/skulpt/skulpt.min.js', '/vendor/skulpt/skulpt-stdlib.js');

// Modules die toegang tot DOM, netwerk of navigatie zouden geven, bestaan hier niet.
for (const name of ['document', 'webbrowser', 'urllib/__init__', 'urllib/request/__init__', 'processing', 'turtle', 'image']) {
  delete Sk.builtinFiles.files[`src/lib/${name}.js`];
}

let current = null; // laatst uitgevoerde module (voor aanroepen van functies)
let pendingAnswer = null;

const post = (msg) => self.postMessage(msg);

function describeError(err) {
  if (err && err.tp$name !== undefined) {
    let line = null;
    try {
      line = err.traceback && err.traceback.length ? err.traceback[0].lineno : null;
    } catch (e) { /* geen regelnummer */ }
    let message = '';
    try {
      message = err.args && err.args.v && err.args.v.length ? Sk.ffi.remapToJs(err.args.v[0]) : '';
    } catch (e) { /* leeg */ }
    return { name: err.tp$name, message: String(message), line };
  }
  return { name: 'Error', message: String((err && err.message) || err), line: null };
}

function toJs(value) {
  try {
    if (value instanceof Sk.builtin.tuple) return value.v.map(toJs);
    if (value instanceof Sk.builtin.list) return value.v.map(toJs);
    if (value === Sk.builtin.none.none$) return null;
    if (value instanceof Sk.builtin.bool) return value.v !== 0 && value.v !== false;
    if (value instanceof Sk.builtin.func || value instanceof Sk.builtin.method) return '<functie>';
    return Sk.ffi.remapToJs(value);
  } catch (e) {
    return '<onbekend>';
  }
}

function configure(opts) {
  Sk.configure({
    output: (text) => post({ type: 'out', id: opts.id, text }),
    read: (x) => {
      if (Sk.builtinFiles === undefined || Sk.builtinFiles.files[x] === undefined) throw new Error(`Module niet gevonden: ${x}`);
      return Sk.builtinFiles.files[x];
    },
    inputfunTakesPrompt: true,
    inputfun: (prompt) => {
      opts.inputsUsed += 1;
      if (opts.inputs) {
        if (opts.inputs.length === 0) {
          const e = new Error('Het programma vroeg om meer invoer dan er was.');
          e.eof = true;
          return Promise.reject(e);
        }
        return Promise.resolve(String(opts.inputs.shift()));
      }
      post({ type: 'input', id: opts.id, prompt: String(prompt ?? '') });
      return new Promise((resolve) => {
        pendingAnswer = resolve;
      });
    },
    __future__: Sk.python3,
    yieldLimit: 200,
  });
}

async function handleRun(msg) {
  const opts = { id: msg.id, inputs: msg.inputs ? [...msg.inputs] : null, inputsUsed: 0 };
  const result = { type: 'done', id: msg.id, ok: true, error: null, inputsUsed: 0, calls: [], globals: {} };
  current = null;
  configure(opts);
  try {
    current = await Sk.misceval.asyncToPromise(() => Sk.importMainWithBody('<stdin>', false, msg.code, true));
  } catch (err) {
    result.ok = false;
    result.error = describeError(err);
    if (err && err.eof) result.error = { name: 'EOFError', message: err.message, line: null, eof: true };
  }
  result.inputsUsed = opts.inputsUsed;
  if (current) {
    for (const name of msg.globals || []) {
      const v = current.$d[name];
      if (v !== undefined) result.globals[name] = toJs(v);
    }
    for (const call of msg.calls || []) result.calls.push(await callFunction(call.fn, call.args));
  }
  post(result);
}

async function callFunction(name, args) {
  if (!current) return { ok: false, error: { name: 'Error', message: 'Er is nog geen code geladen.' } };
  const fn = current.$d[name];
  if (fn === undefined) return { ok: false, missing: true, error: { name: 'NameError', message: `de functie ${name} bestaat niet` } };
  if (!(fn instanceof Sk.builtin.func)) return { ok: false, missing: true, error: { name: 'TypeError', message: `${name} is geen functie` } };
  try {
    const pyArgs = (args || []).map((a) => Sk.ffi.remapToPy(a));
    const value = await Sk.misceval.asyncToPromise(() => Sk.misceval.callsimOrSuspendArray(fn, pyArgs));
    return { ok: true, value: toJs(value) };
  } catch (err) {
    return { ok: false, error: describeError(err) };
  }
}

self.onmessage = async (event) => {
  const msg = event.data;
  if (msg.type === 'run') await handleRun(msg);
  else if (msg.type === 'answer') {
    if (pendingAnswer) {
      const resolve = pendingAnswer;
      pendingAnswer = null;
      resolve(msg.text);
    }
  } else if (msg.type === 'call') {
    const r = await callFunction(msg.fn, msg.args);
    post({ type: 'result', id: msg.id, ...r });
  } else if (msg.type === 'get') {
    const globals = {};
    if (current) for (const name of msg.names) if (current.$d[name] !== undefined) globals[name] = toJs(current.$d[name]);
    post({ type: 'result', id: msg.id, ok: true, globals });
  }
};

post({ type: 'ready' });
