import { PythonRunner } from './runner.js';
import { friendlyError } from './errors.js';

/** Haalt commentaar en tekstinhoud weg zodat we veilig op code-structuur (if, def, ...) kunnen zoeken. */
export function stripCode(code) {
  let out = '';
  let quote = null;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) {
        quote = null;
        out += c;
      } else if (c === '\n') {
        quote = null;
        out += c;
      }
    } else if (c === '#') {
      while (i < code.length && code[i] !== '\n') i++;
      out += '\n';
    } else if (c === '"' || c === "'") {
      quote = c;
      out += c;
    } else out += c;
  }
  return out;
}

const describeArgs = (args) => args.map((a) => JSON.stringify(a)).join(', ');

export function createChecker() {
  const runner = new PythonRunner();
  return {
    runner,
    dispose: () => runner.kill(),
    context(code, flags = {}) {
      const ctx = {
        code,
        stripped: stripCode(code),
        flags,
        run: ({ inputs = [], calls = [], globals = [] } = {}) =>
          runner.run({ code, inputs, calls, globals, timeoutMs: 4000 }),
        why(r) {
          if (r.error?.eof) return 'Je programma vroeg om meer invoer dan er nodig zou zijn. Controleer of je niet te veel vragen stelt.';
          return `Je code geeft een foutmelding: ${r.friendly ?? friendlyError(r)}`;
        },
        async calls(list) {
          const r = await ctx.run({ calls: list.map(([fn, args]) => ({ fn, args })) });
          if (!r.ok) return { ok: false, why: ctx.why(r) };
          for (let i = 0; i < list.length; i++) {
            const c = r.calls[i];
            const [fn, args] = list[i];
            if (c?.missing) return { ok: false, why: `Er is geen functie met de naam ${fn}. Heb je de naam of de regel def ${fn}(...): per ongeluk veranderd?` };
            if (!c?.ok) return { ok: false, why: `Er zit een fout in ${fn}(${describeArgs(args)}): ${friendlyError({ error: c.error, ...c })}` };
          }
          return { ok: true, values: r.calls.map((c) => c.value) };
        },
      };
      return ctx;
    },
  };
}

/** Voert alle checks uit. Geeft per check { id, ok, message }. */
export async function runChecks(lesson, checker, code, flags, onProgress = () => {}) {
  const results = [];
  for (const check of lesson.checks) {
    const ctx = checker.context(code, flags);
    let outcome;
    try {
      outcome = await check.test(ctx);
    } catch (err) {
      outcome = `Er ging iets mis bij het controleren (${err.message}).`;
    }
    const ok = outcome === true;
    const message = ok ? '' : typeof outcome === 'string' ? outcome : check.hint;
    const res = { id: check.id, ok, message };
    results.push(res);
    onProgress(res);
  }
  return results;
}
