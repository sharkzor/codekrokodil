import { h } from './ui.js';

/** Eenvoudige code-editor: textarea + regelnummers. Tab springt in, Escape laat de toets weer los. */
export function createEditor({ value = '', label, readOnly = false, onChange = () => {} }) {
  const gutter = h('div', { class: 'gutter', 'aria-hidden': 'true' });
  const area = h('textarea', {
    class: 'code-input',
    spellcheck: 'false',
    autocapitalize: 'off',
    autocomplete: 'off',
    autocorrect: 'off',
    wrap: 'off',
    'aria-label': label,
    'aria-describedby': 'editor-tip',
  });
  area.value = value;
  area.readOnly = readOnly;
  let tabEscape = false;

  const numbers = () => {
    const n = area.value.split('\n').length;
    if (gutter.childElementCount !== n) gutter.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n');
  };
  const sync = () => {
    numbers();
    gutter.scrollTop = area.scrollTop;
  };
  const changed = () => {
    numbers();
    onChange(area.value);
  };

  area.addEventListener('scroll', () => (gutter.scrollTop = area.scrollTop));
  area.addEventListener('input', changed);
  area.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      tabEscape = true;
      return;
    }
    if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (tabEscape) {
        tabEscape = false;
        return;
      }
      e.preventDefault();
      insert('    ');
      return;
    }
    tabEscape = false;
    if (e.key === 'Tab' && e.shiftKey) {
      e.preventDefault();
      outdent();
      return;
    }
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      const { selectionStart: s, value: v } = area;
      const lineStart = v.lastIndexOf('\n', s - 1) + 1;
      const line = v.slice(lineStart, s);
      let indent = /^ */.exec(line)[0];
      if (/:\s*$/.test(line)) indent += '    ';
      e.preventDefault();
      insert('\n' + indent);
    }
  });
  area.addEventListener('blur', () => (tabEscape = false));

  function insert(text) {
    area.focus();
    if (!document.execCommand('insertText', false, text)) {
      const { selectionStart: s, selectionEnd: en } = area;
      area.setRangeText(text, s, en, 'end');
      changed();
    }
  }
  function outdent() {
    const { selectionStart: s, value: v } = area;
    const lineStart = v.lastIndexOf('\n', s - 1) + 1;
    const spaces = /^ {1,4}/.exec(v.slice(lineStart))?.[0].length ?? 0;
    if (!spaces) return;
    area.setRangeText('', lineStart, lineStart + spaces, 'preserve');
    area.setSelectionRange(Math.max(lineStart, s - spaces), Math.max(lineStart, s - spaces));
    changed();
  }

  const el = h('div', { class: 'editor' }, gutter, area);
  numbers();
  return {
    el,
    area,
    get value() {
      return area.value;
    },
    set value(v) {
      area.value = v;
      sync();
    },
    focus: () => area.focus(),
    setReadOnly(flag) {
      area.readOnly = flag;
      el.classList.toggle('is-readonly', flag);
    },
  };
}
