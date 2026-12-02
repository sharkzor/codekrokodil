import { api, ApiError } from './api.js';

/*
 * Voortgang en code worden altijd eerst op dit apparaat bewaard en, als je bent ingelogd, ook op de server.
 * - Privé-apparaat: localStorage (blijft staan).
 * - Gedeeld apparaat: sessionStorage (weg zodra het tabblad sluit of je uitlogt).
 * Per account een eigen sleutel, zodat kinderen op één computer elkaars werk niet zien.
 */

const PREFIX = 'ck1:';
const PUSH_DELAY = 1200;

const state = {
  user: null, // { alias, sharedDevice }
  data: { progress: {}, last: null },
  dirty: new Set(),
  timer: null,
  status: 'lokaal', // lokaal | opgeslagen | bezig | offline
  listeners: new Set(),
};

const owner = () => (state.user ? `u:${state.user.alias.toLowerCase()}` : 'gast');
const storageFor = () => (state.user?.sharedDevice ? sessionStorage : localStorage);
const keyFor = (o = owner()) => PREFIX + o;

function readRaw(storage, key) {
  try {
    const parsed = JSON.parse(storage.getItem(key) || 'null');
    if (parsed && typeof parsed === 'object' && parsed.progress) return parsed;
  } catch {
    /* kapotte opslag negeren */
  }
  return { progress: {}, last: null };
}

function persist() {
  try {
    storageFor().setItem(keyFor(), JSON.stringify(state.data));
  } catch {
    /* opslag vol of geblokkeerd: we werken door in het geheugen */
  }
}

function emit() {
  for (const fn of state.listeners) fn(state.status);
}

export const onSyncStatus = (fn) => {
  state.listeners.add(fn);
  return () => state.listeners.delete(fn);
};
export const syncStatus = () => state.status;
export const currentUser = () => state.user;

function setStatus(s) {
  state.status = s;
  emit();
}

function loadLocal() {
  state.data = readRaw(storageFor(), keyFor());
}

function mergeRemote(remote) {
  for (const [id, rec] of Object.entries(remote.progress || {})) {
    const local = state.data.progress[id];
    if (!local || (rec.updatedAt ?? 0) > (local.updatedAt ?? 0)) state.data.progress[id] = rec;
    else if ((local.updatedAt ?? 0) > (rec.updatedAt ?? 0)) state.dirty.add(id);
  }
  for (const id of Object.keys(state.data.progress)) {
    if (!(id in (remote.progress || {}))) state.dirty.add(id);
  }
  if (remote.lastLesson) state.data.last = remote.lastLesson;
  persist();
}

/** Bij het opstarten: wie is er ingelogd (cookie) en wat staat er op de server? */
export async function init() {
  try {
    const me = await api('GET', '/api/me');
    if (me.user) {
      state.user = me.user;
      loadLocal();
      mergeRemote(me);
      setStatus('opgeslagen');
      schedulePush(0);
    } else {
      state.user = null;
      loadLocal();
      setStatus('lokaal');
    }
  } catch {
    // Geen verbinding: we kennen de gebruiker niet; werk lokaal als gast.
    state.user = null;
    loadLocal();
    setStatus('lokaal');
  }
  return state.user;
}

export function guestData() {
  return readRaw(localStorage, keyFor('gast'));
}
export const hasGuestProgress = () => Object.keys(guestData().progress).length > 0;

export function clearGuest() {
  localStorage.removeItem(keyFor('gast'));
}

export async function authenticate(kind, { alias, password, shared }) {
  const res = await api('POST', kind === 'register' ? '/api/register' : '/api/login', { alias, password, shared });
  state.user = res.user;
  loadLocal();
  mergeRemote(res);
  setStatus('opgeslagen');
  schedulePush(0);
  return res.user;
}

export function mergeGuestIntoAccount() {
  const guest = guestData();
  for (const [id, rec] of Object.entries(guest.progress)) {
    const mine = state.data.progress[id];
    if (!mine || (rec.updatedAt ?? 0) > (mine.updatedAt ?? 0)) {
      state.data.progress[id] = rec;
      state.dirty.add(id);
    }
  }
  persist();
  clearGuest();
  schedulePush(0);
}

export async function logout({ wipeDevice = false } = {}) {
  await flush();
  try {
    await api('POST', '/api/logout', {});
  } catch {
    /* de cookie verloopt vanzelf */
  }
  if (wipeDevice || state.user?.sharedDevice) storageFor().removeItem(keyFor());
  state.user = null;
  loadLocal();
  setStatus('lokaal');
}

export function wipeDevice() {
  for (const storage of [localStorage, sessionStorage]) {
    for (const k of Object.keys(storage)) if (k.startsWith(PREFIX)) storage.removeItem(k);
  }
  if (!state.user) state.data = { progress: {}, last: null };
}

export async function deleteAccount(password) {
  await api('POST', '/api/account/delete', { password });
  storageFor().removeItem(keyFor());
  state.user = null;
  loadLocal();
  setStatus('lokaal');
}

export const getLesson = (id) => state.data.progress[id] ?? null;
export const allProgress = () => state.data.progress;
export const lastLesson = () => state.data.last;

export function saveLesson(id, patch) {
  const prev = state.data.progress[id] ?? { code: '', passed: [], flags: {}, done: false };
  state.data.progress[id] = { ...prev, ...patch, updatedAt: Date.now() };
  persist();
  if (state.user) {
    state.dirty.add(id);
    schedulePush();
  }
}

export function setLast(id) {
  if (state.data.last === id) return;
  state.data.last = id;
  persist();
  if (state.user) api('PUT', '/api/last', { lessonId: id }).catch(() => {});
}

function schedulePush(delay = PUSH_DELAY) {
  clearTimeout(state.timer);
  if (!state.user || !state.dirty.size) return;
  setStatus('bezig');
  state.timer = setTimeout(() => flush(), delay);
}

export async function flush({ keepalive = false } = {}) {
  clearTimeout(state.timer);
  if (!state.user) return;
  const ids = [...state.dirty];
  let failed = false;
  for (const id of ids) {
    const rec = state.data.progress[id];
    if (!rec) {
      state.dirty.delete(id);
      continue;
    }
    try {
      const res = await api('PUT', `/api/progress/${id}`, rec, { keepalive });
      state.dirty.delete(id);
      if (!res.stored) {
        // De server heeft nieuwere voortgang (bijv. op een ander apparaat): die wint.
        const me = await api('GET', '/api/me');
        if (me.user) mergeRemote(me);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        state.user = null;
        setStatus('lokaal');
        return;
      }
      failed = true;
    }
  }
  setStatus(failed ? 'offline' : 'opgeslagen');
  if (failed) state.timer = setTimeout(() => flush(), 8000);
}

window.addEventListener('online', () => schedulePush(0));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && state.dirty.size) flush({ keepalive: true });
});
