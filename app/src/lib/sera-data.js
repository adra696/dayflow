// Recap della sera (scelta di Andrea, 6 dic 2026: "B che apre A"): la sera Oggi mostra una card con tre numeri che apre
// la schermata Sera (#/sera). Consapevolezza senza giudizio: si vede cosa è stato fatto, le cose aperte si mandano a
// domani con un tocco (stessa logica delle "Rimaste" di Pianifica, carryIn), una riga di nota finisce in day.note.
//
// ── API ─────────────────────────────────────────────────────────────────────────────────────────────────
// Pure:     toneKey(view) → chiave i18n del tono ('sera.tone.*'), cardVisible(view, { today, hour, focus, from? })
// Lettura:  seraView(ds, today, now?) → { ds, tomorrow, pct, done: [{ kind, key, label }], open: [{ i, testo, moved }],
//             habitsOpen: [nome], doneCount, habitsDone, habitsTotal, openCount, note, any }
// Azioni:   sendToTomorrow(ds, testo) → bool (false se già in domani o domani è pieno), setDayNote(ds, text) → bool
import { S, getDay, offsetDate, bump, refreshSync } from './data.js';
import { scheduleSync } from '@legacy/sync.js';
import { oggiView } from './oggi-data.js';
import { carryIn, taskSlots, isEvening, getEveningHour } from './pianifica-data.js';

const NOTE_MAX = 2000;
const norm = s => String(s ?? '').trim().toLowerCase();

function tomorrowHas(ds, testo) {
  const k = norm(testo);
  return !!k && taskSlots(offsetDate(ds, 1)).some(x => norm(x.testo) === k);
}

function seraView(ds, today, now = new Date()) {
  const v = oggiView(ds, today, now);
  const done = [
    ...v.tasks.filter(x => x.fatto).map(x => ({ kind: 'task', key: 't' + x.i, label: x.testo })),
    ...v.habits.filter(h => h.fatto).map(h => ({ kind: 'habit', key: 'h' + h.id, label: h.nome })),
    ...v.agenda.filter(r => r.kind === 'ric' && r.fatto).map(r => ({ kind: 'ric', key: 'r' + r.id, label: r.titolo })),
    ...(v.workout && v.workout.st === 'done' ? [{ kind: 'workout', key: 'w', label: v.workout.name }] : []),
  ];
  const open = v.tasks.filter(x => !x.fatto).map(x => ({ i: x.i, testo: x.testo, moved: tomorrowHas(ds, x.testo) }));
  const habitsOpen = v.habits.filter(h => !h.fatto && !h.saltato).map(h => h.nome);
  const day = S.days[ds];
  return {
    ds, tomorrow: offsetDate(ds, 1), pct: v.pct, done, open, habitsOpen,
    doneCount: done.length, habitsDone: v.habitsDone, habitsTotal: v.habitsTotal, openCount: open.length,
    note: day ? day.note || '' : '',
    any: done.length + open.length + habitsOpen.length > 0,
  };
}

// tono della frase sotto il titolo: mai un rimprovero
function toneKey(view) {
  if (!view.doneCount) return 'sera.tone.rest';
  if (!view.openCount && !view.habitsOpen.length) return 'sera.tone.all';
  return 'sera.tone.some';
}

// la card in Oggi: solo sul giorno di oggi, dall'ora "sera" di Pianifica (Impostazioni → Oggi, default 18), non in Focus,
// e solo se il giorno ha qualcosa
function cardVisible(view, { today, hour, focus = false, from = getEveningHour() }) {
  return !!view && view.ds === today && !focus && isEvening(hour, from) && view.any;
}

function sendToTomorrow(ds, testo) {
  if (tomorrowHas(ds, testo)) return false;
  return carryIn(offsetDate(ds, 1), testo) >= 0;
}

function setDayNote(ds, text) {
  const t = String(text ?? '').slice(0, NOTE_MAX);
  const day = S.days[ds];
  if ((day ? day.note || '' : '') === t) return false;
  getDay(ds).note = t;
  scheduleSync(ds);
  bump();
  refreshSync();
  return true;
}

export { NOTE_MAX, seraView, toneKey, cardVisible, sendToTomorrow, setDayNote };
