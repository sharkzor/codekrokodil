import { h } from './ui.js';

/** Console met echte invoer: het programma wacht terwijl jij typt. */
export function createConsole() {
  const out = h('pre', { class: 'console-out', role: 'log', 'aria-live': 'polite', 'aria-label': 'Uitvoer van je programma', tabindex: '0' });
  const status = h('p', { class: 'console-status', role: 'status' });
  const wrap = h('div', { class: 'console' }, out);
  let pending = null;

  const scroll = () => (out.scrollTop = out.scrollHeight);

  return {
    el: h('div', {}, wrap, status),
    clear() {
      out.textContent = '';
      status.textContent = '';
      status.className = 'console-status';
      this.cancelInput();
    },
    write(text) {
      const last = out.lastChild;
      if (last && last.nodeType === 3) last.nodeValue += text;
      else out.append(document.createTextNode(text));
      scroll();
    },
    setStatus(text, kind = 'info') {
      status.textContent = text;
      status.className = `console-status ${kind}`;
    },
    /** Toont de vraag en een invoerveld; geeft het antwoord (of null bij annuleren). */
    ask(prompt) {
      return new Promise((resolve) => {
        const input = h('input', { type: 'text', class: 'console-input', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': prompt || 'Typ je antwoord' });
        const form = h(
          'form',
          { class: 'console-line' },
          h('span', { class: 'console-prompt' }, prompt),
          input,
          h('button', { type: 'submit', class: 'btn small' }, 'Enter ↵'),
        );
        const finish = (value) => {
          pending = null;
          if (value !== null) {
            this.write(`${prompt}`);
            const echo = h('span', { class: 'typed' }, value);
            out.append(echo, document.createTextNode('\n'));
          }
          form.remove();
          resolve(value);
        };
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          finish(input.value);
        });
        pending = () => finish(null);
        wrap.append(form);
        input.focus();
        scroll();
      });
    },
    cancelInput() {
      if (pending) pending();
    },
    get text() {
      return out.textContent;
    },
  };
}
