// Test di src/lib/flow-actions.js: contesto della giornata mandato a Flow, numeri della settimana,
// azioni immediate (applica + Annulla) e proposta della giornata.
import './setup.js';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { getS, getDay, todayStr, offsetDate } from '../src/lib/data.js';
import { buildFlowContext, weekStats } from '../src/lib/flow-actions.js';

const today = todayStr();
const D = n => offsetDate(today, n);

function reset() {
  const S = getS();
  S.habits = [
    { id: 'h1', nome: 'Meditazione', frequenza: 'giornaliera', ordine: 0, attiva: true },
    { id: 'h2', nome: 'Palestra', frequenza: 'settimanale', targetSettimanale: 3, ordine: 1, attiva: true },
  ];
  S.impegniRicorrenti = [];
  S.days = {};
}
beforeEach(reset);

function seedTask(ds, testo, fatto = false) {
  const a = getDay(ds).attivitaDelGiorno;
  const i = a.compiti.findIndex(x => !x.trim());
  const at = i >= 0 ? i : a.compiti.length;
  a.compiti[at] = testo; a.completatiTask[at] = fatto; a.altaPriorita[at] = false;
  return at;
}

// ── Task 2: contesto e settimana ──

test('context covers yesterday to +7 and skips empty days', () => {
  for (const n of [-2, -1, 3, 9]) seedTask(D(n), 'cosa ' + n);
  getDay(D(5)); // giorno aperto ma vuoto: non entra
  const ctx = buildFlowContext(today, { allenamenti: false });
  assert.deepEqual(ctx.giorni.map(g => g.data), [D(-1), today, D(3)]);
  assert.equal(ctx.oggi, today);
  assert.deepEqual(ctx.abitudini.map(h => h.id), ['h1', 'h2']);
  assert.equal(ctx.abitudini[1].freq, 'settimanale');
  assert.equal(ctx.abitudini[1].obiettivo, 3);
  assert.deepEqual(ctx.giorni[0].compiti, [{ t: 'cosa -1', fatto: false }]);
});

test('context carries events and habit states', () => {
  const day = getDay(today);
  day.eventi = [{ id: 'e1', titolo: 'Dentista', tipo: 'impegno', tuttoIlGiorno: false, ora: '15:00', durata: 60, completato: false }];
  day.abitudini.h1 = { completato: true };
  day.abitudini.h2 = { saltato: true };
  const g = buildFlowContext(today, { allenamenti: false }).giorni.find(x => x.data === today);
  assert.deepEqual(g.impegni, [{ id: 'e1', titolo: 'Dentista', tipo: 'impegno', ora: '15:00', durata: 60, tutto: false, fatto: false }]);
  assert.deepEqual(g.abitudini, { h1: 'fatta', h2: 'saltata' });
});

test('context cuts long texts', () => {
  seedTask(today, 'x'.repeat(200));
  const g = buildFlowContext(today, { allenamenti: false }).giorni.find(x => x.data === today);
  assert.equal(g.compiti[0].t.length, 80);
});

test('context omits workouts when off', () => {
  seedTask(today, 'a');
  const ctx = buildFlowContext(today, { allenamenti: false });
  assert.equal(ctx.allenamenti, false);
  assert.ok(ctx.giorni.every(g => !('allenamento' in g)));
});

test('context size stays small', () => {
  const S = getS();
  S.habits = Array.from({ length: 7 }, (_, i) => ({ id: 'h' + i, nome: 'Abitudine numero ' + i, frequenza: 'giornaliera', ordine: i, attiva: true }));
  for (let n = -1; n <= 7; n++) {
    for (let k = 0; k < 7; k++) seedTask(D(n), 'Compito abbastanza lungo da pesare un po ' + k);
    getDay(D(n)).eventi = Array.from({ length: 5 }, (_, k) => ({ id: 'e' + n + k, titolo: 'Impegno con un titolo medio ' + k, tipo: 'impegno', tuttoIlGiorno: false, ora: '1' + k + ':00', durata: 60, completato: false }));
  }
  const ctx = buildFlowContext(today, { allenamenti: false });
  assert.ok(JSON.stringify(ctx).length < 12000, 'contesto di ' + JSON.stringify(ctx).length + ' caratteri');
});

test('week stats skip unopened days', () => {
  getDay(D(-2)).abitudini.h1 = { completato: true };          // h1 fatta, h2 no → 50
  const d3 = getDay(D(-3)); d3.abitudini.h1 = { completato: true }; d3.abitudini.h2 = { completato: true }; // 100
  const stats = weekStats(today, { allenamenti: false });
  assert.equal(stats[0].n, '75%');
  assert.equal(stats[0].l, 'flow.week.pct');
  assert.equal(stats[1].n, '3/4');
  assert.ok(!stats.some(s => s.l === 'flow.week.workouts'));
  const ctx = buildFlowContext(today, { allenamenti: false });
  assert.equal(ctx.settimana.length, 7);
  assert.equal(ctx.settimana.find(x => x.data === D(-2)).pct, 50);
  assert.equal(ctx.settimana.find(x => x.data === D(-4)).pct, null);
});

// ── Task 3: azioni immediate ──
import { toggleTask, saveEvento } from '../src/lib/data.js';
import { normalizeFlowAction, normalizeFlowActions, isImmediate, applyAction, undoAction } from '../src/lib/flow-actions.js';

const atd = ds => getS().days[ds].attivitaDelGiorno;

test('applies an event without time as all-day', () => {
  const r = applyAction({ tipo: 'impegno', id: 'a1', data: D(1), titolo: 'Dentista', ora: null, durata: 60, tuttoIlGiorno: false, tipoEvento: 'impegno' });
  assert.equal(r.ok, true);
  const ev = getS().days[D(1)].eventi;
  assert.equal(ev.length, 1);
  assert.equal(ev[0].titolo, 'Dentista');
  assert.equal(ev[0].tuttoIlGiorno, true);
});

test('applies an event with time', () => {
  applyAction({ tipo: 'impegno', id: 'a1', data: D(1), titolo: 'Dentista', ora: '15:00', durata: 30, tuttoIlGiorno: false });
  const ev = getS().days[D(1)].eventi[0];
  assert.equal(ev.tuttoIlGiorno, false);
  assert.equal(ev.ora, '15:00');
  assert.equal(ev.durata, 30);
});

test('applies a task into the first empty slot', () => {
  seedTask(today, 'uno');
  const r = applyAction({ tipo: 'compito', id: 'a2', data: today, testo: 'Chiamare la banca' });
  assert.equal(r.ok, true);
  assert.deepEqual(atd(today).compiti.filter(x => x.trim()), ['uno', 'Chiamare la banca']);
});

test('task on a full day fails', () => {
  for (let k = 0; k < 7; k++) seedTask(today, 'c' + k);
  const r = applyAction({ tipo: 'compito', id: 'a3', data: today, testo: 'ottavo' });
  assert.deepEqual(r, { ok: false, reason: 'full' });
});

test('unknown habit fails', () => {
  const r = applyAction({ tipo: 'abitudine', id: 'a4', data: today, abitudine_id: 'nope', nome: 'X', stato: 'fatta' });
  assert.deepEqual(r, { ok: false, reason: 'habit' });
});

test('skip only weekly habits', () => {
  assert.deepEqual(applyAction({ tipo: 'abitudine', id: 'a5', data: today, abitudine_id: 'h1', nome: 'Meditazione', stato: 'saltata' }), { ok: false, reason: 'habit' });
  const r = applyAction({ tipo: 'abitudine', id: 'a6', data: today, abitudine_id: 'h2', nome: 'Palestra', stato: 'saltata' });
  assert.equal(r.ok, true);
  assert.equal(getS().days[today].abitudini.h2.saltato, true);
});

test('habit done and undo', () => {
  const r = applyAction({ tipo: 'abitudine', id: 'a7', data: today, abitudine_id: 'h1', nome: 'Meditazione', stato: 'fatta' });
  assert.equal(getS().days[today].abitudini.h1.completato, true);
  assert.deepEqual(undoAction(r.undo), { ok: true });
  assert.equal(!!getS().days[today].abitudini.h1.completato, false);
});

test('bad date fails', () => {
  assert.deepEqual(applyAction({ tipo: 'compito', id: 'a8', data: 'domani', testo: 'x' }), { ok: false, reason: 'date' });
});

test('undo removes exactly what was added', () => {
  seedTask(today, 'uno'); seedTask(today, 'due');
  const before = atd(today).compiti.slice();
  const r = applyAction({ tipo: 'compito', id: 'a9', data: today, testo: 'tre' });
  assert.deepEqual(undoAction(r.undo), { ok: true });
  assert.deepEqual(atd(today).compiti, before);
});

test('undo of an extra row removes the row', () => {
  for (let k = 0; k < 3; k++) seedTask(today, 'c' + k);
  const r = applyAction({ tipo: 'compito', id: 'a10', data: today, testo: 'quarto' });
  assert.equal(atd(today).compiti.length, 4);
  undoAction(r.undo);
  assert.equal(atd(today).compiti.length, 3);
});

test('undo is a no-op when the task was edited', () => {
  const r = applyAction({ tipo: 'compito', id: 'a11', data: today, testo: 'banca' });
  const i = atd(today).compiti.indexOf('banca');
  toggleTask(today, i, true);
  assert.deepEqual(undoAction(r.undo), { ok: false, reason: 'changed' });
  assert.equal(atd(today).compiti[i], 'banca');
});

test('undo is a no-op when the event changed', () => {
  const r = applyAction({ tipo: 'impegno', id: 'a12', data: D(1), titolo: 'Dentista', ora: '15:00', durata: 60 });
  const ev = getS().days[D(1)].eventi[0];
  saveEvento(D(1), { ...ev, ora: '16:00' });
  assert.deepEqual(undoAction(r.undo), { ok: false, reason: 'changed' });
  assert.equal(getS().days[D(1)].eventi.length, 1);
  const r2 = applyAction({ tipo: 'impegno', id: 'a13', data: D(2), titolo: 'Cena', ora: null });
  assert.deepEqual(undoAction(r2.undo), { ok: true });
  assert.equal(getS().days[D(2)].eventi.length, 0);
});

test('normalize drops unknown types and keeps coach types', () => {
  assert.equal(normalizeFlowAction({ tipo: 'boh' }), null);
  assert.equal(normalizeFlowAction(null), null);
  assert.deepEqual(normalizeFlowAction({ tipo: 'proposta', id: 'p', titolo: 'Push' }), { tipo: 'proposta', id: 'p', titolo: 'Push' });
  const c = normalizeFlowAction({ tipo: 'compito', id: 'x', data: today, testo: '  banca  ', extra: 1 });
  assert.deepEqual(c, { tipo: 'compito', id: 'x', data: today, testo: 'banca' });
  const e = normalizeFlowAction({ tipo: 'impegno', id: 'y', data: today, titolo: 'Cena', ora: '25:00' });
  assert.equal(e.ora, null);
  assert.equal(normalizeFlowActions([{ tipo: 'settimana', id: 's', consiglio: 'Dormi' }, { tipo: 'x' }]).length, 1);
  assert.equal(isImmediate(c), true);
  assert.equal(isImmediate({ tipo: 'settimana' }), false);
});

// ── Task 4: proposta della giornata ──
import { checkRow, applyRows, undoRows, isProposalLive, rowLabel } from '../src/lib/flow-actions.js';

test('moves a task to tomorrow', () => {
  seedTask(today, 'Fattura');
  const { results } = applyRows([{ op: 'compito_sposta', da: today, a: D(1), testo: ' fattura ' }]);
  assert.deepEqual(results, [{ ok: true }]);
  assert.ok(!atd(today).compiti.includes('Fattura'));
  assert.ok(atd(D(1)).compiti.includes('Fattura'));
});

test('skips rows no longer valid and says why', () => {
  seedTask(today, 'Fattura', true);
  const { results, undo } = applyRows([
    { op: 'compito_sposta', da: today, a: D(1), testo: 'Fattura' },
    { op: 'compito_sposta', da: today, a: D(1), testo: 'non esiste' },
    { op: 'abitudine_salta', data: today, abitudine_id: 'h1', nome: 'Meditazione' },
  ]);
  assert.deepEqual(results, [{ ok: false, reason: 'done' }, { ok: false, reason: 'gone' }, { ok: false, reason: 'habit' }]);
  assert.equal(undo.length, 0);
  assert.deepEqual(checkRow({ op: 'boh' }), { ok: false, reason: 'bad' });
});

test('undo set restores both days', () => {
  seedTask(today, 'Fattura'); seedTask(today, 'Spesa');
  const ev = saveEvento(today, { titolo: 'Dentista', ora: '10:00', durata: 60, tuttoIlGiorno: false }).evento;
  const beforeToday = JSON.stringify(atd(today).compiti), beforeEv = JSON.stringify(getS().days[today].eventi);
  const { results, undo } = applyRows([
    { op: 'compito_sposta', da: today, a: D(1), testo: 'Fattura' },
    { op: 'abitudine_salta', data: today, abitudine_id: 'h2', nome: 'Palestra' },
    { op: 'impegno_sposta', evento_id: ev.id, da: today, a: D(1), ora: '15:00' },
    { op: 'compito_aggiungi', data: D(1), testo: 'Telefonare' },
  ]);
  assert.ok(results.every(r => r.ok));
  assert.equal(getS().days[D(1)].eventi[0].ora, '15:00');
  assert.equal(getS().days[today].abitudini.h2.saltato, true);
  assert.deepEqual(undoRows(undo), { ok: true, changed: 0 });
  assert.equal(JSON.stringify(atd(today).compiti), beforeToday);
  assert.equal(JSON.stringify(getS().days[today].eventi), beforeEv);
  assert.equal(atd(D(1)).compiti.filter(x => x.trim()).length, 0);
  assert.equal(getS().days[D(1)].eventi.length, 0);
  assert.equal(!!getS().days[today].abitudini.h2.saltato, false);
});

test('undo set leaves changed rows alone', () => {
  seedTask(today, 'Fattura');
  const { undo } = applyRows([{ op: 'compito_sposta', da: today, a: D(1), testo: 'Fattura' }, { op: 'compito_aggiungi', data: today, testo: 'Nuovo' }]);
  toggleTask(D(1), atd(D(1)).compiti.indexOf('Fattura'), true);
  assert.deepEqual(undoRows(undo), { ok: false, changed: 1 });
  assert.ok(atd(D(1)).compiti.includes('Fattura'));
  assert.ok(!atd(today).compiti.includes('Nuovo'));
});

test('proposal is stale when not the latest or another day', () => {
  const now = new Date().toISOString();
  const old = new Date(Date.now() - 2 * 86400000).toISOString();
  const p = { id: 'm2', ruolo: 'coach', created_at: now };
  const msgs = [{ id: 'm1', ruolo: 'utente', created_at: now }, p, { id: 'm3', ruolo: 'utente', created_at: now }];
  assert.equal(isProposalLive(p, msgs, today), true);
  assert.equal(isProposalLive(p, [...msgs, { id: 'm4', ruolo: 'coach', created_at: now }], today), false);
  const q = { ...p, created_at: old };
  assert.equal(isProposalLive(q, [q], today), false);
});

test('server limit mirrored', () => {
  const rows = ['a', 'b', 'c', 'd'].map(t => ({ op: 'compito_aggiungi', data: today, testo: t }));
  const { results } = applyRows(rows);
  assert.deepEqual(results.map(r => r.ok), [true, true, true, false]);
  assert.equal(results[3].reason, 'limit');
  assert.equal(atd(today).compiti.filter(x => x.trim()).length, 3);
});

test('row labels', () => {
  assert.equal(rowLabel({ op: 'compito_sposta', da: today, a: D(1), testo: 'X' }).key, 'flow.row.move');
  assert.equal(rowLabel({ op: 'abitudine_salta', nome: 'Palestra' }).params.nome, 'Palestra');
});

test('proposal rows remove a task and an event, undo puts them back', () => {
  seedTask(today, 'Fattura'); seedTask(today, 'Spesa');
  const ev = saveEvento(D(1), { titolo: 'Dentista', ora: '10:00', durata: 60, tuttoIlGiorno: false }).evento;
  const beforeTasks = JSON.stringify(atd(today).compiti), beforeEv = JSON.stringify(getS().days[D(1)].eventi);
  assert.deepEqual(checkRow({ op: 'compito_rimuovi', data: today, testo: 'nope' }), { ok: false, reason: 'gone' });
  assert.deepEqual(checkRow({ op: 'impegno_rimuovi', data: D(1), evento_id: 'x' }), { ok: false, reason: 'gone' });
  assert.equal(rowLabel({ op: 'compito_rimuovi', data: today, testo: 'Fattura' }).key, 'flow.row.removeTask');
  const lbl = rowLabel({ op: 'impegno_rimuovi', data: D(1), evento_id: ev.id });
  assert.equal(lbl.key, 'flow.row.removeEvent');
  assert.equal(lbl.params.titolo, 'Dentista');
  const { results, undo } = applyRows([
    { op: 'compito_rimuovi', data: today, testo: ' fattura ' },
    { op: 'impegno_rimuovi', data: D(1), evento_id: ev.id },
  ]);
  assert.ok(results.every(r => r.ok));
  assert.ok(!atd(today).compiti.includes('Fattura'));
  assert.ok(atd(today).compiti.includes('Spesa'));
  assert.equal(getS().days[D(1)].eventi.length, 0);
  assert.deepEqual(undoRows(undo), { ok: true, changed: 0 });
  assert.equal(JSON.stringify(atd(today).compiti), beforeTasks);
  assert.equal(JSON.stringify(getS().days[D(1)].eventi), beforeEv);
});

test('done tasks and events are not removed', () => {
  seedTask(today, 'Fattura', true);
  const ev = saveEvento(today, { titolo: 'Dentista', ora: '10:00', durata: 60, tuttoIlGiorno: false, completato: true }).evento;
  const { results } = applyRows([
    { op: 'compito_rimuovi', data: today, testo: 'Fattura' },
    { op: 'impegno_rimuovi', data: today, evento_id: ev.id },
  ]);
  assert.deepEqual(results, [{ ok: false, reason: 'done' }, { ok: false, reason: 'done' }]);
  assert.ok(atd(today).compiti.includes('Fattura'));
  assert.equal(getS().days[today].eventi.length, 1);
});
