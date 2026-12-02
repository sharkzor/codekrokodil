import { LESSONS, MODULES, lessonsOf } from './content.js';
import { getLesson, lastLesson } from './store.js';

export const isDone = (id) => !!getLesson(id)?.done;

/** Lessen gaan op volgorde; Snake begint pas als alle Python-lessen klaar zijn. */
export function lockReason(lesson) {
  const list = lessonsOf(lesson.module);
  const i = list.indexOf(lesson);
  if (i > 0) {
    const prev = list[i - 1];
    return isDone(prev.id) ? null : { lesson: prev, text: `Maak eerst “${prev.title}” af.` };
  }
  if (lesson.module === 'snake') {
    const open = lessonsOf('python').find((l) => !isDone(l.id));
    if (open) return { lesson: open, text: `Rond eerst de Python-lessen af (nog te doen: “${open.title}”).` };
  }
  return null;
}

export const isUnlocked = (lesson) => lockReason(lesson) === null;

export function nextLesson(lesson) {
  const list = lessonsOf(lesson.module);
  return list[list.indexOf(lesson) + 1] ?? null;
}

export function moduleProgress(moduleId) {
  const list = lessonsOf(moduleId);
  const done = list.filter((l) => isDone(l.id)).length;
  return { done, total: list.length };
}

/** De les waar het kind verder mag: de laatst geopende (als die nog niet af is), anders de volgende open les. */
export function resumeLesson() {
  const last = LESSONS.find((l) => l.id === lastLesson());
  if (last && isUnlocked(last)) {
    if (!isDone(last.id)) return last;
    const next = nextLesson(last);
    if (next && isUnlocked(next)) return next;
  }
  return LESSONS.find((l) => isUnlocked(l) && !isDone(l.id)) ?? last ?? null;
}

export { MODULES };
