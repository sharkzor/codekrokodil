import { friendlyError } from './errors.js';

const WORKER_URL = '/runner/worker.js';
export const LIMITS = { chars: 10000, lines: 300, runMs: 8000, checkMs: 4000, callMs: 1500 };

/** Beheert één Python-worker. Na stop of time-out start een volgende run een verse worker. */
export class PythonRunner {
  constructor() {
    this.worker = null;
    this.ready = null;
    this.active = null;
    this.nextId = 1;
  }

  spawn() {
    if (this.worker) return this.ready;
    const worker = new Worker(WORKER_URL);
    this.worker = worker;
    this.ready = new Promise((resolve, reject) => {
      const onMsg = (e) => {
        if (e.data.type === 'ready') {
          worker.removeEventListener('message', onMsg);
          resolve();
        }
      };
      worker.addEventListener('message', onMsg);
      worker.addEventListener('error', () => reject(new Error('Python kon niet starten')), { once: true });
    });
    this.ready.catch(() => this.kill());
    return this.ready;
  }

  kill() {
    if (this.worker) this.worker.terminate();
    this.worker = null;
    this.ready = null;
  }

  /** Stopt een lopend programma (hard, via terminate). */
  stop() {
    if (this.active) this.active.finish({ ok: false, stopped: true, error: { name: 'Stopped', message: '' } });
    else this.kill();
  }

  /** Voert code uit. inputs=null → interactief (onInput wordt gevraagd), anders een lijst antwoorden. */
  async run({ code, inputs = null, calls = [], globals = [], timeoutMs = LIMITS.runMs, onOutput = () => {}, onInput = null }) {
    if (this.active) this.stop();
    try {
      await this.spawn();
    } catch (err) {
      return { ok: false, output: '', error: { name: 'Startfout', message: String(err.message) }, friendly: 'Python kon niet starten. Herlaad de pagina.', calls: [], globals: {}, inputsUsed: 0 };
    }
    const worker = this.worker;
    const id = this.nextId++;
    let output = '';
    let lines = 0;
    let timer = null;

    return new Promise((resolve) => {
      const state = { done: false };
      const finish = (res) => {
        if (state.done) return;
        state.done = true;
        clearTimeout(timer);
        worker.removeEventListener('message', onMsg);
        worker.removeEventListener('error', onErr);
        this.active = null;
        if (!res.ok && (res.timedOut || res.stopped || res.outputLimit || res.crashed)) this.kill();
        const result = { output, calls: [], globals: {}, inputsUsed: 0, ...res };
        if (!result.ok && !result.stopped) result.friendly = friendlyError(result);
        resolve(result);
      };
      this.active = { finish };
      const arm = () => {
        clearTimeout(timer);
        timer = setTimeout(() => finish({ ok: false, timedOut: true, error: { name: 'TimeLimit', message: '' } }), timeoutMs);
      };
      const onErr = () => finish({ ok: false, crashed: true, error: { name: 'Crash', message: '' } });
      const onMsg = (e) => {
        const m = e.data;
        if (m.id !== id) return;
        if (m.type === 'out') {
          output += m.text;
          lines += (m.text.match(/\n/g) || []).length;
          if (output.length > LIMITS.chars || lines > LIMITS.lines) {
            output = output.slice(0, LIMITS.chars);
            return finish({ ok: false, outputLimit: true, error: { name: 'OutputLimit', message: '' } });
          }
          onOutput(m.text);
        } else if (m.type === 'input') {
          clearTimeout(timer); // wachten op een mens telt niet mee
          Promise.resolve(onInput ? onInput(m.prompt) : '').then((text) => {
            if (state.done) return;
            if (text === null) return finish({ ok: false, stopped: true, error: { name: 'Stopped', message: '' } });
            arm();
            worker.postMessage({ type: 'answer', text });
          });
        } else if (m.type === 'done') {
          finish({ ok: m.ok, error: m.error, calls: m.calls, globals: m.globals, inputsUsed: m.inputsUsed });
        }
      };
      worker.addEventListener('message', onMsg);
      worker.addEventListener('error', onErr);
      arm();
      worker.postMessage({ type: 'run', id, code, inputs, calls, globals });
    });
  }

  /** Roept een functie aan uit de laatst geladen code, met een time-out tegen oneindige lussen. */
  call(fn, args = [], timeoutMs = LIMITS.callMs) {
    if (!this.worker) return Promise.resolve({ ok: false, error: { name: 'Error', message: 'Geen code geladen' } });
    const worker = this.worker;
    const id = this.nextId++;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        worker.removeEventListener('message', onMsg);
        this.kill();
        resolve({ ok: false, timedOut: true, error: { name: 'TimeLimit', message: '' } });
      }, timeoutMs);
      const onMsg = (e) => {
        if (e.data.type === 'result' && e.data.id === id) {
          clearTimeout(timer);
          worker.removeEventListener('message', onMsg);
          resolve(e.data);
        }
      };
      worker.addEventListener('message', onMsg);
      worker.postMessage({ type: 'call', id, fn, args });
    });
  }

  get(names, timeoutMs = LIMITS.callMs) {
    if (!this.worker) return Promise.resolve({});
    const worker = this.worker;
    const id = this.nextId++;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        worker.removeEventListener('message', onMsg);
        resolve({});
      }, timeoutMs);
      const onMsg = (e) => {
        if (e.data.type === 'result' && e.data.id === id) {
          clearTimeout(timer);
          worker.removeEventListener('message', onMsg);
          resolve(e.data.globals || {});
        }
      };
      worker.addEventListener('message', onMsg);
      worker.postMessage({ type: 'get', id, names });
    });
  }
}
