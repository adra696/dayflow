// Test di src/lib/sera-data.js: vista del recap della sera, tono, quando compare la card, "Domani", nota.
import './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seraView, toneKey, cardVisible, sendToTomorrow, setDayNote } from '../src/lib/sera-data.js';
import { S, getS, todayStr, offsetDate, getDay, toggleHabit } from '../src/lib/data.js';
import { setTask, taskSlots, MAX_TASKS } from '../src/lib/pianifica-data.js';
import { toggleTask } from '../src/lib/data.js';
import { t, has } from '../src/i18n/index.js';

const today = todayStr();
const D = n => offsetDate(today, 80 + n); // giorni lontani, mai toccati da altri test

test('vista: fatto, aperto, abitudini aperte; "Domani" non duplica e segna "In domani"', () => {
  const prev = S.habits;
  S.habits = [{ id: 'sa', nome: 'Meditare', frequenza: 'giornaliera', attiva: true }, { id: 'sb', nome: 'Leggere', frequenza: 'giornaliera', attiva: true }];
  try {
    const ds = D(0);
    setTask(ds, 0, 'Mail'); setTask(ds, 1, 'Dentista'); toggleTask(ds, 1, true);
    toggleHabit(ds, 'sa', true);
    let v = seraView(ds, ds);
    assert.deepEqual(v.done.map(x => x.label), ['Dentista', 'Meditare']);
    assert.deepEqual(v.open.map(x => [x.testo, x.moved]), [['Mail', false]]);
    assert.deepEqual(v.habitsOpen, ['Leggere']);
    assert.equal(v.doneCount, 2); assert.equal(v.habitsDone, 1); assert.equal(v.habitsTotal, 2); assert.equal(v.openCount, 1);
    assert.equal(toneKey(v), 'sera.tone.some');
    assert.equal(sendToTomorrow(ds, 'Mail'), true);
    assert.equal(sendToTomorrow(ds, ' mail '), false); // già in domani
    assert.equal(taskSlots(offsetDate(ds, 1))[0].testo, 'Mail');
    v = seraView(ds, ds);
    assert.equal(v.open[0].moved, true);
    assert.equal(getS().days[ds].attivitaDelGiorno.compiti[0], 'Mail'); // oggi resta com'era
  } finally { S.habits = prev; }
});

test('domani pieno → false', () => {
  const ds = D(10);
  for (let i = 0; i < MAX_TASKS; i++) setTask(offsetDate(ds, 1), i, 'x' + i);
  setTask(ds, 0, 'Nuovo');
  assert.equal(sendToTomorrow(ds, 'Nuovo'), false);
});

test('tono e card', () => {
  assert.equal(toneKey({ doneCount: 0, openCount: 2, habitsOpen: [] }), 'sera.tone.rest');
  assert.equal(toneKey({ doneCount: 3, openCount: 0, habitsOpen: [] }), 'sera.tone.all');
  const v = { ds: today, any: true };
  assert.equal(cardVisible(v, { today, hour: 19, from: 18 }), true);
  assert.equal(cardVisible(v, { today, hour: 17, from: 18 }), false);
  assert.equal(cardVisible(v, { today, hour: 19, from: 18, focus: true }), false);
  assert.equal(cardVisible({ ...v, any: false }, { today, hour: 21, from: 18 }), false);
  assert.equal(cardVisible({ ...v, ds: D(1) }, { today, hour: 21, from: 18 }), false);
  assert.equal(cardVisible(null, { today, hour: 21, from: 18 }), false);
  for (const k of ['title', 'cardOpen', 'tone.rest', 'tone.all', 'toTomorrow', 'noteLabel', 'tomorrow', 'empty']) assert.ok(has('sera.' + k), k);
  assert.equal(t('sera.tone.some', { count: 3 }), 'Hai portato a casa 3 cose.');
  assert.equal(t('sera.nDone', { count: 1 }), 'fatta');
});

test('nota del giorno: salvata in day.note, niente scrittura se uguale', () => {
  const ds = D(20);
  getDay(ds);
  assert.equal(setDayNote(ds, 'Giornata buona'), true);
  assert.equal(getS().days[ds].note, 'Giornata buona');
  const ts = getS().days[ds].timestamp;
  assert.equal(setDayNote(ds, 'Giornata buona'), false);
  assert.equal(getS().days[ds].timestamp, ts);
  assert.equal(seraView(ds, ds).note, 'Giornata buona');
});
