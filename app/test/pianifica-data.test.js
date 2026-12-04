// Test di src/lib/pianifica-data.js: compiti fino a 7 (array paralleli, compatibili con la vecchia app), "Rimaste da ieri",
// "Pronto" (compattazione + pianificato), pallini, "Prepara domani", riepilogo, e il giro completo verso Supabase.
import { FAKE } from './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EVENING_LS, getEveningHour, setEveningHour,
  MAX_TASKS, BASE_TASKS, compactTasks, dotKind, focusDay, isEvening, carryWhich, isPlanned, taskSlots, carryList,
  planView, summaryOf, setTask, addTask, removeTask, carryIn, markPlanned,
} from '../src/lib/pianifica-data.js';
import { S, getS, getDay, calcPct, dayView, todayStr, offsetDate, login, toggleTask, toggleHabitSkip } from '../src/lib/data.js';
import { ensureSlotArrays, atdDoneCount } from '../../js/state.js';
import { flushAllSync, pendingSync } from '../../js/sync.js';
import { t, has } from '../src/i18n/index.js';

const today = todayStr();
const D = n => offsetDate(today, 40 + n); // giorni lontani, mai toccati da altri test
const atd = ds => getS().days[ds].attivitaDelGiorno;

test('costanti e funzioni pure', () => {
  assert.equal(MAX_TASKS, 7);
  assert.equal(BASE_TASKS, 3);
  assert.equal(dotKind(offsetDate(today, -1), today, true), '');
  assert.equal(dotKind(today, today, true), 'on');
  assert.equal(dotKind(offsetDate(today, 2), today, false), 'ring');
  assert.equal(isEvening(17), false);
  assert.equal(isEvening(18), true);
  assert.equal(focusDay('2026-12-02', 9), '2026-12-02');
  assert.equal(focusDay('2026-12-02', 19), '2026-12-03');
  assert.equal(focusDay('2026-12-02', 19, 20), '2026-12-02');
  assert.equal(isEvening(21, 21), true);
  assert.deepEqual(carryWhich('2026-12-02', '2026-12-02'), { key: 'yesterday', ds: '2026-12-01' });
  assert.deepEqual(carryWhich('2026-12-03', '2026-12-02'), { key: 'today', ds: '2026-12-02' });
  assert.equal(carryWhich('2026-12-05', '2026-12-02').key, 'day');
});

test('compactTasks: testo, fatto e priorità restano insieme; buchi chiusi; almeno 3 righe', () => {
  const a = compactTasks({ compiti: ['', 'B', ' ', 'D', '', 'F'], altaPriorita: [false, true, false, false, true, false], completatiTask: [false, false, true, true, false, false] });
  assert.deepEqual(a.compiti, ['B', 'D', 'F']);
  assert.deepEqual(a.altaPriorita, [true, false, false]);
  assert.deepEqual(a.completatiTask, [false, true, false]);
  const b = compactTasks({ compiti: ['', 'x'], altaPriorita: [], completatiTask: [] });
  assert.deepEqual(b.compiti, ['x', '', '']);
  assert.deepEqual(b.altaPriorita, [false, false, false]);
  assert.deepEqual(b.completatiTask, [false, false, false]);
});

test('giorno mai aperto: 3 righe vuote, nessun giorno creato', () => {
  const ds = D(0);
  const s = taskSlots(ds);
  assert.equal(s.length, 3);
  assert.ok(s.every(x => x.testo === '' && !x.fatto));
  assert.equal(getS().days[ds], undefined);
  assert.equal(isPlanned(ds), false);
});

test('fino a 7 compiti: aggiungi, scrivi, togli; array paralleli sempre allineati', () => {
  const ds = D(1);
  for (let i = 0; i < 3; i++) setTask(ds, i, 'T' + (i + 1));
  assert.ok(pendingSync.has(ds));
  assert.ok(getS().days[ds].timestamp > 0);
  assert.equal(addTask(ds, 'T4'), 3);
  assert.equal(addTask(ds), 4);
  assert.equal(addTask(ds), 5);
  assert.equal(addTask(ds), 6);
  assert.equal(addTask(ds), -1); // già 7
  assert.equal(atd(ds).compiti.length, 7);
  assert.equal(atd(ds).altaPriorita.length, 7);
  assert.equal(atd(ds).completatiTask.length, 7);
  assert.equal(setTask(ds, 6, 'T7'), true);
  assert.equal(setTask(ds, 7, 'no'), false); // oltre il massimo
  assert.equal(removeTask(ds, 1), false);    // le prime tre non si tolgono
  assert.equal(removeTask(ds, 4), true);
  assert.deepEqual(atd(ds).compiti, ['T1', 'T2', 'T3', 'T4', '', 'T7']);
  assert.equal(atd(ds).altaPriorita.length, 6);
  assert.equal(atd(ds).completatiTask.length, 6);
});

test('setTask su un giorno con meno di 3 righe (vecchia app) allunga gli array', () => {
  const ds = D(2);
  const day = getDay(ds);
  day.attivitaDelGiorno.compiti = ['solo'];
  ensureSlotArrays(day);
  assert.equal(taskSlots(ds).length, 3);
  assert.equal(setTask(ds, 2, 'terza'), true);
  assert.deepEqual(atd(ds).compiti, ['solo', '', 'terza']);
  assert.deepEqual(atd(ds).completatiTask, [false, false, false]);
  assert.equal(addTask(ds, 'quarta'), 3);
});

test('vecchia app: un giorno con 7 compiti resta valido e il % li conta tutti', () => {
  const ds = D(3);
  ['a', 'b', 'c', 'd', 'e', 'f', 'g'].forEach((x, i) => setTask(ds, i, x));
  toggleTask(ds, 0, true);
  toggleTask(ds, 5, true);
  const day = getS().days[ds];
  ensureSlotArrays(day); // come la vecchia app a ogni lettura
  assert.equal(day.attivitaDelGiorno.compiti.length, 7);
  assert.equal(atdDoneCount(day), 2);
  // % = 2 compiti fatti su 7, più le abitudini attive e gli impegni del giorno (nessuno fatto)
  const v = dayView(ds);
  assert.equal(v.tasks.length, 7);
  assert.equal(v.tasksDone, 2);
  const habits = getS().habits.filter(h => h.attiva).length;
  const imp = v.impegni.length;
  assert.equal(calcPct(ds), Math.round(2 / (7 + habits + imp) * 100));
});

test('Rimaste da ieri: non fatte, non già presenti, massimo 3; niente nel passato', () => {
  const y = D(4), ds = D(5);
  ['Mail', 'Spesa', 'Leggere', 'Nonna', 'Affitto'].forEach((x, i) => (i < 3 ? setTask(y, i, x) : addTask(y, x)));
  toggleTask(y, 1, true); // Spesa fatta
  setTask(ds, 0, 'mail'); // già presente (maiuscole ignorate)
  assert.deepEqual(carryList(ds, today), ['Leggere', 'Nonna', 'Affitto']);
  assert.deepEqual(carryList(ds, offsetDate(ds, 1)), []); // giorno passato
  assert.equal(carryIn(ds, 'Leggere'), 1);                 // prima riga vuota
  assert.deepEqual(carryList(ds, today), ['Nonna', 'Affitto']);
  setTask(ds, 2, 'x');
  assert.equal(carryIn(ds, 'Nonna'), 3);                   // tutto pieno: riga in più
  assert.equal(carryIn(ds, '  '), -1);
});

test('Pronto: compatta, segna pianificato, la vecchia app conserva il campo', () => {
  const ds = D(6);
  setTask(ds, 0, '');
  setTask(ds, 1, 'Due');
  addTask(ds, '');
  addTask(ds, 'Cinque');
  toggleTask(ds, 4, true);
  markPlanned(ds);
  assert.equal(isPlanned(ds), true);
  assert.deepEqual(atd(ds).compiti, ['Due', 'Cinque', '']);
  assert.deepEqual(atd(ds).completatiTask, [false, true, false]);
  ensureSlotArrays(getS().days[ds]);
  assert.equal(atd(ds).pianificato, true);
  const v = planView(ds, today);
  assert.equal(v.planned, true);
  assert.equal(v.readOnly, false);
  const s = summaryOf(v);
  assert.deepEqual(s.tasks.map(x => [x.n, x.testo]), [[1, 'Due'], [2, 'Cinque']]);
  assert.equal(s.extras.length, 0);
});

test('riepilogo: numerazione senza buchi, in più dopo la terza, abitudini saltate', () => {
  const v = { tasks: [{ i: 0, testo: 'a' }, { i: 1, testo: '' }, { i: 2, testo: 'c' }, { i: 3, testo: 'd' }, { i: 4, testo: 'e' }],
    habits: [{ id: 'h1', nome: 'Acqua', saltato: false }, { id: 'h2', nome: 'Palestra', saltato: true }] };
  const s = summaryOf(v);
  assert.deepEqual(s.tasks.map(x => x.n), [1, 2, 3]);
  assert.deepEqual(s.extras.map(x => [x.n, x.testo]), [[4, 'e']]);
  assert.equal(s.habitsActive, 1);
  assert.deepEqual(s.skipped, ['Palestra']);
  assert.equal(t('pianifica.sum.habitsN', { count: 1 }), '1 abitudine');
  assert.equal(t('pianifica.sum.skipped', { count: 2, names: 'a, b' }), 'saltate: a, b');
});

test('ogni chiave pianifica.* usata esiste', () => {
  for (const k of ['pianifica.title', 'pianifica.titleTomorrow', 'pianifica.tasks.q.today', 'pianifica.tasks.q.day', 'pianifica.tasks.carry.yesterday',
    'pianifica.tasks.add', 'pianifica.tasks.enough', 'pianifica.habits.title.tomorrow', 'pianifica.habits.dailyNoSkip', 'pianifica.agenda.hint.day',
    'pianifica.wk.moveOpen', 'pianifica.wk.lineRest', 'pianifica.sum.go', 'pianifica.sum.backToday', 'pianifica.stepOf', 'pianifica.manageSoon']) assert.equal(has(k), true, k);
  assert.equal(t('pianifica.stepOf', { n: 1, total: 3, name: 'Le tre cose' }), '1 di 3 · Le tre cose');
});

test('con l\'utente collegato: 7 compiti e pianificato arrivano al cloud nella colonna attivita_del_giorno', async () => {
  FAKE.tables.profiles.push({
    id: FAKE.USER.id,
    habits: [{ id: 'h2', nome: 'Palestra', frequenza: 'settimanale', targetSettimanale: 3, ordine: 0, attiva: true }],
    impegni_ricorrenti: [],
  });
  assert.deepEqual(await login(FAKE.USER.email, FAKE.password), { ok: true });
  const ds = D(7);
  ['1', '2', '3'].forEach((x, i) => setTask(ds, i, x));
  for (const x of ['4', '5', '6', '7']) addTask(ds, x);
  toggleHabitSkip(ds, 'h2', true);
  markPlanned(ds);
  assert.equal(await flushAllSync(), true);
  const row = FAKE.tables.days.find(r => r.data === ds);
  assert.ok(row);
  assert.deepEqual(row.attivita_del_giorno.compiti, ['1', '2', '3', '4', '5', '6', '7']);
  assert.equal(row.attivita_del_giorno.altaPriorita.length, 7);
  assert.equal(row.attivita_del_giorno.completatiTask.length, 7);
  assert.equal(row.attivita_del_giorno.pianificato, true);
  assert.equal(row.abitudini.h2.saltato, true);
  assert.equal(S.days[ds].attivitaDelGiorno.pianificato, true);
});

test('ora di "Prepara domani": default 18, scelta salvata e normalizzata', () => {
  localStorage.removeItem(EVENING_LS);
  assert.equal(getEveningHour(), 18);
  assert.equal(setEveningHour('20'), 20);
  assert.equal(getEveningHour(), 20);
  assert.equal(isEvening(19), false);
  assert.equal(setEveningHour(5), 18); // fuori 12..23 → default
  localStorage.removeItem(EVENING_LS);
});
