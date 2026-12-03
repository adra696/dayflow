// Test di src/lib/allenamento-data.js (schermata Allenamento della nuova UI) + hashParams del router + chiavi i18n.
// Nessun utente collegato: wkReady() è falso, quindi niente upload (tutto resta in WK e nella cache locale).
import './setup.js';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { WK, wkInitUser, wkLogoutData, WK_REST_LS } from '@legacy/allenamenti-sync.js';
import { normalizePlan, addDays, isMovedAway, isMovedHere } from '@legacy/allenamenti-data.js';
import {
  dayInfo, liveDs, viewSession, startSession, completeSet, toggleSet, setSetValues, finishSession, reopenSession,
  setRestDay, pickPlan, moveTargets, moveTo, undoMoveDay, deleteDay, addCardio, cardioDone, delCardio,
  newDraft, draftFromPlan, toggleDay, dayConflicts, toggleJoin, joinedToPrev, addSet, delSet, moveExercise, saveDraft,
  archivePlan, restorePlan, deletePlan, planLists, historyList, historyDetail, setsSummary, nextTarget, groupRange,
  restGet, restStart, restAdd, restClear, restTick, restSanity, exerciseLast,
} from '../src/lib/allenamento-data.js';
import { todayStr } from '../src/lib/data.js';
import { hashParams } from '../src/lib/router.js';
import { t, has } from '../src/i18n/index.js';
import it from '../src/i18n/it.js';

const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];
function plan(over = {}) {
  return normalizePlan({
    id: over.id || 'p1', nome: over.nome || 'Push A', giorni: over.giorni || ALL_DAYS, stato: over.stato || 'attiva', fonte: 'app',
    esercizi: over.esercizi || [
      { id: 'e1', nome: 'Panca', recupero: 90, serie: [{ reps: 8, kg: 60 }, { reps: 8, kg: 60 }] },
      { id: 'e2', nome: 'Croci', gruppo: 'A', recupero: 60, serie: [{ reps: 12, kg: 15 }] },
      { id: 'e3', nome: 'Push-up', gruppo: 'A', recupero: 60, serie: [{ reps: 0, kg: null }] },
    ],
  });
}
let today;
beforeEach(() => {
  wkLogoutData();
  wkInitUser('u1');
  WK.plans = [plan()];
  WK.sessions = {};
  WK.cardio = [];
  today = todayStr();
});

test('dayInfo: da fare oggi, in programma domani, non fatto ieri, nessuna scheda', () => {
  const g = dayInfo(today);
  assert.equal(g.state, 'todo');
  assert.equal(g.name, 'Push A');
  assert.equal(g.exercises.length, 3);
  assert.equal(g.nSets, 4);
  assert.equal(g.supersets, 1);
  assert.equal(g.stored, false);
  assert.equal(g.canStart, true);
  assert.equal(g.canMove, true);
  assert.equal(dayInfo(addDays(today, 1)).state, 'planned');
  assert.equal(dayInfo(addDays(today, -1)).state, 'missed');
  WK.plans = [];
  const n = dayInfo(today);
  assert.equal(n.state, 'none');
  assert.equal(n.canPick, false);
});

test('startSession → live, liveDs, completeSet con recupero e superserie', () => {
  assert.equal(startSession(addDays(today, 1)), false);
  assert.equal(startSession(today), true);
  assert.equal(dayInfo(today).state, 'live');
  assert.equal(liveDs(), today);
  // prima serie di Panca: recupero 90 s, poi ancora Panca
  let r = completeSet(today, 0);
  assert.equal(r.kind, 'rest');
  assert.equal(r.sec, 90);
  assert.equal(r.target, 0);
  const rest = restGet();
  assert.equal(rest.ds, today);
  assert.equal(rest.e, 0);
  assert.equal(rest.s, 0);
  r = completeSet(today, 0);
  assert.equal(r.kind, 'rest');
  assert.equal(r.target, 1);
  // Croci in superserie con Push-up: nessun recupero, subito il partner
  r = completeSet(today, 1);
  assert.deepEqual(r, { kind: 'partner', goto: 2 });
  r = completeSet(today, 2);
  assert.deepEqual(r, { kind: 'all' });
  assert.equal(completeSet(today, 2), null);
  finishSession(today);
  assert.equal(dayInfo(today).state, 'done');
  assert.equal(restGet(), null);
  reopenSession(today);
  assert.equal(dayInfo(today).state, 'live');
});

test('toggleSet su un giorno passato: correzione senza orari, sessione chiusa', () => {
  const ds = addDays(today, -2);
  assert.equal(toggleSet(ds, 0, 0), true);
  const s = WK.sessions[ds];
  assert.equal(s.esercizi[0].serie[0].fatto, true);
  assert.equal(s.esercizi[0].serie[0].ts, null);
  assert.ok(s.inizio && s.fine);
  assert.equal(dayInfo(ds).state, 'done');
  // la correzione non avvia il recupero
  const r = completeSet(ds, 0);
  assert.equal(r.kind, 'next');
  assert.equal(restGet(), null);
  assert.equal(toggleSet(addDays(today, 1), 0, 0), false);
});

test('setSetValues cambia la serie e le successive non fatte', () => {
  startSession(today);
  completeSet(today, 0);
  assert.equal(setSetValues(today, 0, 1, 62.5, 6), true);
  const e = WK.sessions[today].esercizi[0];
  assert.equal(e.serie[0].kg, 60);
  assert.equal(e.serie[1].kg, 62.5);
  assert.equal(e.serie[1].reps, 6);
});

test('riposo, cambia scheda', () => {
  setRestDay(today, true);
  assert.equal(dayInfo(today).state, 'rest');
  setRestDay(today, false);
  assert.equal(dayInfo(today).state, 'todo');
  WK.plans.push(plan({ id: 'p2', nome: 'Pull B', giorni: [] }));
  assert.equal(pickPlan(today, 'p2'), true);
  assert.equal(dayInfo(today).name, 'Pull B');
});

test('sposta e annulla lo spostamento', () => {
  const to = addDays(today, 2);
  const targets = moveTargets(today);
  assert.equal(targets.length, 7);
  assert.equal(targets[0].ds, addDays(today, 1));
  assert.equal(targets[0].note.kind, 'replace');
  assert.equal(moveTo(today, to), true);
  assert.ok(isMovedAway(WK.sessions[today]));
  assert.ok(isMovedHere(WK.sessions[to]));
  const g = dayInfo(today);
  assert.equal(g.state, 'moved');
  assert.equal(g.movedTo, to);
  assert.equal(dayInfo(to).movedFrom, today);
  const u = undoMoveDay(today);
  assert.equal(u.ok, true);
  assert.equal(u.both, true);
  assert.equal(WK.sessions[today], undefined);
  assert.equal(WK.sessions[to], undefined);
  assert.equal(dayInfo(today).state, 'todo');
});

test('deleteDay: via la sessione (e la partenza di uno spostamento), il recupero e basta', () => {
  startSession(today);
  completeSet(today, 0);
  assert.ok(restGet());
  assert.equal(dayInfo(today).canDelete, true);
  assert.equal(deleteDay(today), true);
  assert.equal(WK.sessions[today], undefined);
  assert.equal(restGet(), null);
  const to = addDays(today, 1);
  moveTo(today, to);
  deleteDay(to);
  assert.equal(WK.sessions[today], undefined);
});

test('cardio: fatto, previsto, previsto → fatto, elimina', () => {
  assert.equal(addCardio(today, { tipo: '', min: '', km: '' }), 'empty');
  assert.equal(addCardio(addDays(today, 1), { tipo: 'Corsa' }, 'fatto'), 'date');
  assert.equal(addCardio(today, { tipo: 'Corsa', min: '30', km: '5,5' }), 'ok');
  assert.equal(addCardio(addDays(today, 2), { tipo: 'Bici', min: '45' }, 'previsto'), 'ok');
  const fut = WK.cardio.find(c => c.tipo === 'Bici');
  assert.equal(cardioDone(fut.id, { tipo: 'Bici', min: '45' }), 'date');
  assert.equal(addCardio(today, { tipo: 'Nuoto' }, 'previsto'), 'ok');
  const prev = WK.cardio.find(c => c.tipo === 'Nuoto');
  assert.equal(dayInfo(today).cardio.previsti.length, 1);
  assert.equal(cardioDone(prev.id, { tipo: 'Nuoto', min: '20' }), 'ok');
  const g = dayInfo(today);
  assert.equal(g.cardio.fatti.length, 2);
  assert.equal(g.cardio.previsti.length, 0);
  assert.equal(WK.cardio.find(c => c.tipo === 'Corsa').km, 5.5);
  delCardio(prev.id);
  assert.equal(dayInfo(today).cardio.fatti.length, 1);
});

test('editor: bozza, giorni in conflitto, superserie, serie, salvataggio', () => {
  const d = newDraft();
  assert.equal(d.esercizi.length, 1);
  assert.equal(saveDraft(d).ok, false); // senza nome
  d.nome = 'Gambe';
  d.esercizi[0].nome = 'Squat';
  d.esercizi[0].serie[0] = { reps: '5', kg: '100' };
  toggleDay(d, 1); toggleDay(d, 3);
  assert.deepEqual(d.giorni, [1, 3]);
  assert.equal(dayConflicts(d).length, 2); // Push A ha tutti i giorni
  assert.equal(addSet(d, 0, true), true);
  assert.deepEqual(d.esercizi[0].serie[1], { reps: '5', kg: '100' });
  assert.equal(delSet(d, 0, 1), true);
  assert.equal(delSet(d, 0, 0), false); // almeno una serie
  d.esercizi.push({ id: 'e2', nome: 'Affondi', gruppo: null, recupero: '60', nota: '', serie: [{ reps: '10', kg: '' }] });
  toggleJoin(d, 1);
  assert.equal(joinedToPrev(d, 1), true);
  moveExercise(d, 1, -1);
  toggleJoin(d, 1);
  assert.equal(joinedToPrev(d, 1), false);
  assert.equal(d.esercizi.every(e => !e.gruppo), true);
  const r = saveDraft(d);
  assert.equal(r.ok, true);
  assert.equal(r.moved, 1);
  const L = planLists();
  assert.equal(L.active.length, 2);
  assert.deepEqual(L.active.find(p => p.id === 'p1').giorni, [2, 4, 5, 6, 7]);
  // modifica di una scheda esistente
  const d2 = draftFromPlan(L.active.find(p => p.nome === 'Gambe'));
  assert.equal(d2.esercizi[0].nome, 'Affondi'); // spostato su prima del salvataggio
  assert.equal(d2.esercizi[1].serie[0].kg, '100');
});

test('archivia, riattiva (toglie i giorni alle altre), elimina', () => {
  WK.plans.push(plan({ id: 'p2', nome: 'Pull B', giorni: [1], stato: 'archiviata' }));
  assert.equal(planLists().archived.length, 1);
  assert.equal(restorePlan('p2'), 1);
  assert.deepEqual(WK.plans.find(p => p.id === 'p1').giorni, [2, 3, 4, 5, 6, 7]);
  archivePlan('p2');
  assert.equal(planLists().archived.length, 1);
  deletePlan('p2');
  assert.equal(planLists().archived.length, 0);
});

test('storico: giorni con sessione iniziata o cardio fatto, più recenti in alto', () => {
  const d1 = addDays(today, -3), d2 = addDays(today, -1);
  toggleSet(d1, 0, 0);
  addCardio(d2, { tipo: 'Corsa', min: '20' });
  addCardio(addDays(today, 1), { tipo: 'Bici' }, 'previsto');
  const h = historyList();
  assert.deepEqual(h.map(x => x.ds), [d2, d1]);
  assert.equal(h[0].session, false);
  assert.deepEqual(h[0].cardio, ['Corsa']);
  assert.equal(h[1].name, 'Push A');
  assert.equal(h[1].stats.serieFatte, 1);
  const det = historyDetail(d1);
  assert.equal(det.exercises.length, 3);
  assert.equal(det.exercises[0].serie[0].fatto, true);
  assert.equal(det.exercises[1].mark, 'inizio');
  assert.equal(exerciseLast(today, 'Panca'), '60×8');
});

test('helper: setsSummary, groupRange, nextTarget', () => {
  assert.deepEqual(setsSummary([{ reps: 8, kg: 60 }, { reps: 8, kg: 60 }]), { uniform: true, n: 2, reps: 8, kg: 60 });
  assert.equal(setsSummary([{ reps: 12, kg: 50 }, { reps: 10, kg: 55 }]).text, '50×12 · 55×10');
  const s = viewSession(today).s;
  assert.deepEqual(groupRange(s.esercizi, 2), [1, 2]);
  assert.deepEqual(groupRange(s.esercizi, 0), [0, 0]);
  assert.equal(nextTarget(s, 0), 0);
});

test('recupero: avvio, +15 s, fine vista dal vivo e scoperta al rientro, pulizia', () => {
  const t0 = Date.now();
  restStart(60, 'Panca', today, 0, 0, 1);
  let x = restTick(t0 + 1000);
  assert.equal(x.mode, 'run');
  assert.equal(x.secs, 59);
  restAdd(15);
  assert.equal(restGet().dur, 75);
  x = restTick(restGet().endsAt + 500, true);
  assert.equal(x.mode, 'done');
  assert.equal(x.alarm, true);
  x = restTick(restGet().endsAt + 1000, true);
  assert.equal(x.alarm, false);
  restClear();
  restStart(10, 'Panca', today, 0, 0, 1);
  x = restTick(restGet().endsAt + 30000, true);
  assert.equal(x.mode, 'late');
  assert.equal(x.alarm, false);
  assert.equal(x.overSecs, 30);
  // la sessione del recupero non è in corso → via
  assert.equal(restSanity(), true);
  assert.equal(localStorage.getItem(WK_REST_LS), null);
});

test('hashParams', () => {
  assert.deepEqual(hashParams('#/allenamento?d=2026-12-03&vista=schede'), { d: '2026-12-03', vista: 'schede' });
  assert.deepEqual(hashParams('#/allenamento'), {});
  assert.deepEqual(hashParams(''), {});
});

test('ogni chiave allenamento.* usata dalle schermate esiste', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const dir = new URL('../src/screens/', import.meta.url);
  const files = ['Allenamento.svelte', ...readdirSync(new URL('allenamento/', dir)).map(f => join('allenamento', f))];
  const keys = new Set();
  for (const f of files) {
    const src = readFileSync(new URL(f.replace(/\\/g, '/'), dir), 'utf8');
    // le chiavi composte ('allenamento.views.' + v) finiscono col punto: controllate a parte qui sotto
    for (const m of src.matchAll(/t\('(allenamento\.[A-Za-z.]+)'/g)) if (!m[1].endsWith('.')) keys.add(m[1]);
  }
  assert.ok(keys.size > 100);
  for (const k of keys) assert.equal(has(k), true, k);
  for (const v of ['giornata', 'schede', 'storico']) assert.equal(has('allenamento.views.' + v), true);
  for (const k of ['offline', 'pending', 'server']) assert.equal(has('allenamento.schede.acceptErr.' + k), true);
  for (const k of Object.keys(it.allenamento.cardio.tipi)) assert.equal(has('allenamento.cardio.tipi.' + k), true);
  assert.equal(t('allenamento.nEx', { count: 1 }), '1 esercizio');
  assert.equal(t('allenamento.nEx', { count: 3 }), '3 esercizi');
});
