// Dati della schermata Pianifica (spike/pianifica.html, P2 "rituale a passi") + cambi di logica 1–2 di docs/ui-nuova.md.
//
// Compiti del giorno (attivitaDelGiorno, condiviso con la vecchia app ancora in uso):
// - compiti / altaPriorita / completatiTask sono tre array paralleli di lunghezza libera: la vecchia app ne aggiunge e
//   toglie a piacere (plan.js "aggiungi slot"), ensureSlotArrays li riallinea, calcPct e atdDoneCount contano TUTTI i
//   compiti non vuoti. Qui la nuova UI ne mostra almeno 3 e ne lascia aggiungere fino a MAX_TASKS (7); ogni modifica
//   tocca i tre array insieme, quindi un giorno con 4–7 compiti resta valido per la vecchia app (che li mostra tutti).
// - altaPriorita non si legge né si cambia più dalla nuova UI, ma resta nei dati (la vecchia app lo usa): si sposta
//   insieme al compito quando l'ordine cambia, e i compiti nuovi lo hanno a false.
// - attivitaDelGiorno.pianificato = true quando si tocca "Pronto" (campo nuovo, facoltativo: la vecchia app non lo
//   legge e lo conserva, perché modifica attivitaDelGiorno sul posto e sync.js lo carica/salva come jsonb intero).
//
// Ogni azione = mutazione di S + scheduleSync(ds) (timestamp + persist() + coda) + bump() + refreshSync(), come data.js.
//
// ── API ─────────────────────────────────────────────────────────────────────────────────────────────────
// Costanti:  MAX_TASKS 7, BASE_TASKS 3, CARRY_MAX 3, EVENING_HOUR 18 (default; getEveningHour()/setEveningHour(h) = localStorage 'dayflow_plan_evening', 12..23)
// Pure:      compactTasks(atd), dotKind(ds, today, planned), focusDay(today, hour), isEvening(hour), carryWhich(ds, today)
// Lettura:   isPlanned(ds), taskSlots(ds), carryList(ds, today), planView(ds, today, now?), summaryOf(view),
//            workoutView(ds, today)
// Azioni:    setTask(ds, i, text), addTask(ds, text?) → indice | -1, removeTask(ds, i) → bool,
//            carryIn(ds, text) → indice | -1, markPlanned(ds), moveWorkout(ds, toDs), undoMoveWorkout(ds)
import { S, getDay, dayView, offsetDate, bump, refreshSync } from './data.js';
import { scheduleSync } from '@legacy/sync.js';
import { isOn } from './features.js';
import { WK } from '@legacy/allenamenti-sync.js';
import { buildAgenda, habitGlyph, habitIcon, weeklyDone } from './oggi-data.js';
import { dayInfo, moveTargets, moveTo, undoMoveDay } from './allenamento-data.js';

const MAX_TASKS = 7;      // le tre cose + quattro "in più"
const BASE_TASKS = 3;     // righe sempre mostrate
const CARRY_MAX = 3;      // chip "Rimaste da ieri"
const EVENING_HOUR = 18;  // default: da quest'ora Pianifica propone domani
const EVENING_LS = 'dayflow_plan_evening';  // ora scelta in Impostazioni → Oggi (12..23), solo su questo dispositivo
const EVENING_MIN = 12, EVENING_MAX = 23;
function normEveningHour(v) { const n = parseInt(v, 10); return n >= EVENING_MIN && n <= EVENING_MAX ? n : EVENING_HOUR; }
function getEveningHour() { try { return normEveningHour(globalThis.localStorage?.getItem(EVENING_LS)); } catch { return EVENING_HOUR; } }
function setEveningHour(h) { const n = normEveningHour(h); try { globalThis.localStorage?.setItem(EVENING_LS, String(n)); } catch { /* niente localStorage */ } return n; }

const norm = s => String(s ?? '').trim().toLowerCase();
const filled = s => !!String(s ?? '').trim();

// ── Pure ──
// Numerazione continua: i compiti scritti vanno in testa (fatto e priorità seguono il testo), le righe vuote spariscono,
// restano almeno BASE_TASKS righe. Modifica atd sul posto e lo ritorna.
function compactTasks(atd) {
  const c = Array.isArray(atd.compiti) ? atd.compiti : [];
  const p = Array.isArray(atd.altaPriorita) ? atd.altaPriorita : [];
  const f = Array.isArray(atd.completatiTask) ? atd.completatiTask : [];
  const keep = c.map((t, i) => i).filter(i => filled(c[i]));
  atd.compiti = keep.map(i => String(c[i]));
  atd.altaPriorita = keep.map(i => !!p[i]);
  atd.completatiTask = keep.map(i => !!f[i]);
  while (atd.compiti.length < BASE_TASKS) { atd.compiti.push(''); atd.altaPriorita.push(false); atd.completatiTask.push(false); }
  return atd;
}
// pallino sotto il giorno: pieno = pianificato, anello = da pianificare (oggi/futuro), niente sui giorni passati
function dotKind(ds, today, planned) { return ds < today ? '' : planned ? 'on' : 'ring'; }
function isEvening(hour, from = getEveningHour()) { return hour >= from; }
// giorno proposto all'apertura: oggi, o domani dopo le 18 ("Prepara domani")
function focusDay(today, hour, from = getEveningHour()) { return isEvening(hour, from) ? offsetDate(today, 1) : today; }
// da quale giorno vengono le "rimaste": { key: 'today'|'yesterday'|'day', ds }
function carryWhich(ds, today) {
  const prev = offsetDate(ds, -1);
  return { key: prev === today ? 'today' : prev === offsetDate(today, -1) ? 'yesterday' : 'day', ds: prev };
}

// ── Lettura ──
function isPlanned(ds) {
  const d = S.days[ds];
  return !!(d && d.attivitaDelGiorno && d.attivitaDelGiorno.pianificato === true);
}
// righe dei compiti del giorno: almeno BASE_TASKS (vuote se il giorno non esiste o ne ha meno)
function taskSlots(ds) {
  const tasks = dayView(ds).tasks.map(x => ({ i: x.i, testo: x.testo, fatto: x.fatto }));
  while (tasks.length < BASE_TASKS) tasks.push({ i: tasks.length, testo: '', fatto: false });
  return tasks;
}
// compiti non fatti del giorno prima che non sono già nel giorno (max CARRY_MAX); niente sui giorni passati
function carryList(ds, today) {
  if (ds < today) return [];
  const prev = S.days[offsetDate(ds, -1)];
  const atd = prev && prev.attivitaDelGiorno;
  if (!atd || !Array.isArray(atd.compiti)) return [];
  const have = new Set(taskSlots(ds).map(x => norm(x.testo)).filter(Boolean));
  const out = [];
  atd.compiti.forEach((t, i) => {
    const k = norm(t);
    if (!k || (Array.isArray(atd.completatiTask) && atd.completatiTask[i]) || have.has(k)) return;
    have.add(k);
    out.push(String(t).trim());
  });
  return out.slice(0, CARRY_MAX);
}

// allenamento del giorno per il passo Impegni (solo modulo acceso e utente con la cache allenamenti) o null
// → { state, name, n, movedTo, movedFrom, canMove, targets: [{ ds, note }] }
function workoutView(ds, today) {
  if (!isOn('allenamenti') || !WK.uid) return null;
  const info = dayInfo(ds, today);
  const anyPlan = WK.plans.some(p => p.stato === 'attiva');
  if (info.state === 'none' && !anyPlan) return null; // chi non usa gli allenamenti non vede la card
  const canMove = ds >= today && info.canMove;
  return {
    state: info.state, name: info.name, n: info.exercises.length,
    movedTo: info.movedTo, movedFrom: info.movedFrom,
    canMove, canUndo: ds >= today && info.state === 'moved',
    targets: canMove ? moveTargets(ds, today).filter(x => x.ok).map(x => ({ ds: x.ds, note: x.note })) : [],
  };
}

// vista del giorno per la schermata
function planView(ds, today, now = new Date()) {
  const v = dayView(ds);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const habits = v.habits.map(h => ({
    ...h, glyph: habitGlyph(h), icon: habitIcon(h),
    week: h.settimanale ? weeklyDone(h.id, ds) : null,
    target: h.settimanale ? (S.habits.find(x => x.id === h.id)?.targetSettimanale || 0) : null,
  }));
  return {
    ds, today, planned: isPlanned(ds), readOnly: ds < today,
    tasks: taskSlots(ds), carry: carryList(ds, today), carryFrom: carryWhich(ds, today),
    habits, agenda: buildAgenda(v, ds, today, nowMin), workout: workoutView(ds, today),
  };
}
// riepilogo compatto: compiti scritti numerati di seguito (le tre + "in più"), abitudini attive e saltate
function summaryOf(view) {
  const all = view.tasks.filter(x => filled(x.testo)).map((x, k) => ({ ...x, n: k + 1 }));
  const skipped = view.habits.filter(h => h.saltato);
  return {
    tasks: all.slice(0, BASE_TASKS), extras: all.slice(BASE_TASKS), any: all.length > 0,
    habitsActive: view.habits.length - skipped.length, skipped: skipped.map(h => h.nome),
  };
}

// ── Azioni ──
function mutate(ds, fn) {
  const day = getDay(ds);
  const r = fn(day.attivitaDelGiorno, day);
  scheduleSync(ds);
  bump();
  refreshSync();
  return r;
}
function padTo(atd, n) {
  while (atd.compiti.length < n) { atd.compiti.push(''); atd.altaPriorita.push(false); atd.completatiTask.push(false); }
}
// testo del compito i (salva mentre si scrive); i oltre la fine allunga le righe solo fino a MAX_TASKS
function setTask(ds, i, text) {
  const len = S.days[ds] ? S.days[ds].attivitaDelGiorno.compiti.length : 0;
  if (!(Number.isInteger(i) && i >= 0 && (i < len || i < MAX_TASKS))) return false;
  mutate(ds, atd => { padTo(atd, i + 1); atd.compiti[i] = String(text ?? ''); });
  return true;
}
// nuova riga "in più" in fondo (dopo almeno le tre) → indice, o -1 se ci sono già MAX_TASKS righe
function addTask(ds, text = '') {
  const len = S.days[ds] ? S.days[ds].attivitaDelGiorno.compiti.length : 0;
  const n = Math.max(len, BASE_TASKS);
  if (n >= MAX_TASKS) return -1;
  mutate(ds, atd => {
    padTo(atd, n);
    atd.compiti.push(String(text ?? '')); atd.altaPriorita.push(false); atd.completatiTask.push(false);
  });
  return n;
}
// toglie una riga "in più" (le prime tre non si tolgono, si svuotano)
function removeTask(ds, i) {
  const day = S.days[ds];
  if (!day || !(Number.isInteger(i) && i >= BASE_TASKS && i < day.attivitaDelGiorno.compiti.length)) return false;
  mutate(ds, atd => { atd.compiti.splice(i, 1); atd.altaPriorita.splice(i, 1); atd.completatiTask.splice(i, 1); });
  return true;
}
// "↩" su una rimasta: nella prima riga vuota, altrimenti in una nuova → indice, o -1 se è tutto pieno
function carryIn(ds, text) {
  const t = String(text ?? '').trim();
  if (!t) return -1;
  const empty = taskSlots(ds).find(x => !filled(x.testo));
  if (empty) { setTask(ds, empty.i, t); return empty.i; }
  return addTask(ds, t);
}
// "Pronto": numerazione compatta + giorno pianificato
function markPlanned(ds) {
  mutate(ds, atd => { compactTasks(atd); atd.pianificato = true; });
  return true;
}
// spostamento dell'allenamento (stesse regole e funzioni della schermata Allenamento)
function moveWorkout(ds, toDs) { return moveTo(ds, toDs); }
function undoMoveWorkout(ds) { return undoMoveDay(ds).ok; }

export {
  MAX_TASKS, BASE_TASKS, CARRY_MAX, EVENING_HOUR, EVENING_LS, EVENING_MIN, EVENING_MAX, normEveningHour, getEveningHour, setEveningHour,
  compactTasks, dotKind, isEvening, focusDay, carryWhich,
  isPlanned, taskSlots, carryList, workoutView, planView, summaryOf,
  setTask, addTask, removeTask, carryIn, markPlanned, moveWorkout, undoMoveWorkout,
};
