/** Kleine DOM-hulpjes. Gebruikerstekst gaat altijd via textContent, nooit via innerHTML. */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v; // alleen voor eigen, vaste lesteksten
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'style') el.style.cssText = v; // CSSOM mag onder de strikte CSP, een style-attribuut niet
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function announce(text) {
  const live = document.getElementById('live');
  if (!live) return;
  live.textContent = '';
  setTimeout(() => (live.textContent = text), 30);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = h('textarea', { 'aria-hidden': 'true', style: 'position:fixed;left:-9999px' });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

export function download(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/x-python;charset=utf-8' }));
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Toegankelijke dialoog (native <dialog>: focus-trap en Escape zitten erin). */
export function dialog({ title, body, actions }) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'dialog', 'aria-labelledby': 'dlg-title' });
    const close = (value) => {
      dlg.close();
      dlg.remove();
      resolve(value);
    };
    dlg.append(
      h('h2', { id: 'dlg-title' }, title),
      h('div', { class: 'dialog-body' }, body),
      h(
        'div',
        { class: 'dialog-actions' },
        actions.map((a) => h('button', { type: 'button', class: `btn ${a.kind ?? ''}`, onclick: () => close(a.value) }, a.label)),
      ),
    );
    dlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      close(actions.find((a) => a.cancel)?.value ?? null);
    });
    document.body.append(dlg);
    dlg.showModal();
  });
}

export const confirmDialog = (title, text, okLabel = 'Ja', cancelLabel = 'Annuleer') =>
  dialog({
    title,
    body: h('p', {}, text),
    actions: [
      { label: cancelLabel, value: false, cancel: true },
      { label: okLabel, value: true, kind: 'primary' },
    ],
  });

export const crocSvg = (size = 64) =>
  h('span', {
    'aria-hidden': 'true',
    class: 'croc',
    html: `<svg width="${size}" height="${size}" viewBox="0 0 64 64" focusable="false"><path d="M6 40c0-12 8-22 22-22h10c10 0 14 4 20 4 3 0 5 2 5 5v3c0 2-2 3-4 3H48c-2 6-8 11-16 11H14c-5 0-8-1-8-4z" fill="#51cf66"/><path d="M6 40c0 3 3 4 8 4h18c8 0 14-5 16-11H34c-4 0-6 3-12 3-6 0-10-2-16 4z" fill="#b2f2bb"/><circle cx="26" cy="18" r="8" fill="#fff"/><circle cx="27" cy="18" r="3.4" fill="#212529"/><path d="M40 33l3 4 3-4 3 4 3-4" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>`,
  });
