// Test di src/lib/oggi-data.js: saluto, giorno relativo, agenda, prossimo impegno, vista del giorno, focus.
import { FAKE } from './setup.js';
import { GREETING_ICONS } from '../src/lib/greeting-icons.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  greetingKey, relDay, dayDiff, minOf, buildAgenda, nextEvent, habitGlyph, habitIcon, GLYPH_MAP, oggiView, loadFocus, saveFocus, FOCUS_LS, HOLD_MS,
} from '../src/lib/oggi-data.js';
import { S, todayStr, getDay, toggleHabit, toggleTask, setTaskText, setHabitIcon, setHabitEmoji } from '../src/lib/data.js';
import { t, has } from '../src/i18n/index.js';
import { HABIT_ICONS, EMOJI_ICON, PROVVISORIE, isHabitIcon } from '../src/lib/habit-icons.js';

test('saluto in base all\'ora', () => {
  assert.equal(greetingKey(299), 'oggi.hello.night');
  assert.equal(greetingKey(300), 'oggi.hello.morning');
  assert.equal(greetingKey(719), 'oggi.hello.morning');
  assert.equal(greetingKey(720), 'oggi.hello.afternoon');
  assert.equal(greetingKey(1080), 'oggi.hello.evening');
  assert.equal(greetingKey(1380), 'oggi.hello.night');
  assert.equal(t('oggi.hello.morning'), 'Buongiorno');
});

test('giorno relativo: ieri, domani, plurali', () => {
  assert.equal(dayDiff('2026-12-05', '2026-12-02'), 3);
  assert.equal(relDay('2026-12-02', '2026-12-02', 560).key, 'oggi.hello.morning');
  assert.equal(relDay('2026-12-02', '2026-12-02', 560).icon, 'morning');
  assert.equal(relDay('2026-12-02', '2026-12-02', 1200).icon, 'evening');
  assert.equal(relDay('2026-12-01', '2026-12-02', 560).icon, undefined);
  // ogni saluto ha la sua icona disegnata
  for (const k of ['morning', 'afternoon', 'evening', 'night']) {
    assert.match(GREETING_ICONS[k], /^<(path|circle) /);
    assert.equal(t('oggi.hello.' + k).includes('☾'), false);
  }
  assert.equal(relDay('2026-12-01', '2026-12-02', 560).key, 'oggi.rel.yesterday');
  assert.equal(relDay('2026-12-03', '2026-12-02', 560).key, 'oggi.rel.tomorrow');
  const a = relDay('2026-11-29', '2026-12-02', 0);
  assert.equal(t(a.key, { count: a.count }), '3 giorni fa');
  const b = relDay('2026-12-09', '2026-12-02', 0);
  assert.equal(t(b.key, { count: b.count }), 'Tra 7 giorni');
  assert.equal(t('oggi.rel.ago', { count: 1 }), '1 giorno fa');
});

test('ogni chiave oggi.* usata esiste nel catalogo', () => {
  for (const k of ['oggi.tasks', 'oggi.tasksMore', 'oggi.write', 'oggi.emptyTitle', 'oggi.habits', 'oggi.agenda', 'oggi.allDay',
    'oggi.holdHint', 'oggi.focusTitle', 'oggi.wk.rest', 'oggi.ev.inMin', 'oggi.habitSkip']) assert.equal(has(k), true, k);
  assert.equal(HOLD_MS, 280);
});

test('minOf legge solo HH:MM', () => {
  assert.equal(minOf('08:30'), 510);
  assert.equal(minOf('8:05'), 485);
  assert.equal(minOf(''), null);
  assert.equal(minOf(undefined), null);
  assert.equal(minOf('xx'), null);
});

const view = {
  impegni: [
    { id: 'r1', titolo: 'Farmaco', ora: '08:00', fatto: true },
    { id: 'r2', titolo: 'Senza orario', ora: '', fatto: false },
    { id: 'r3', titolo: 'Yoga', ora: '18:30', fatto: false },
  ],
  eventi: [
    { id: 'e1', titolo: 'Riunione', tuttoIlGiorno: false, ora: '10:00', durata: 90 },
    { id: 'e2', titolo: 'Compleanno', tuttoIlGiorno: true, ora: '', durata: 60 },
    { id: 'e3', titolo: 'Pranzo', tuttoIlGiorno: false, ora: '13:00' },
  ],
};

test('agenda: tutto il giorno in cima, poi senza orario, poi per ora; passati in grigio', () => {
  const ag = buildAgenda(view, '2026-12-02', '2026-12-02', 11 * 60);   // 11:00
  assert.deepEqual(ag.map(r => r.key), ['e:e2', 'r:r2', 'r:r1', 'e:e1', 'e:e3', 'r:r3']);
  const past = Object.fromEntries(ag.map(r => [r.key, r.past]));
  assert.equal(past['r:r1'], true);          // 08:00 + 60 min ≤ 11:00
  assert.equal(past['e:e1'], false);         // 10:00 + 90 min = 11:30
  assert.equal(past['e:e2'], false);         // tutto il giorno non è mai passato oggi
  assert.equal(past['r:r2'], false);
  assert.equal(past['r:r3'], false);
  assert.equal(buildAgenda(view, '2026-12-01', '2026-12-02', 0).every(r => r.past), true);
  assert.equal(buildAgenda(view, '2026-12-03', '2026-12-02', 23 * 60).some(r => r.past), false);
});

test('prossimo impegno: oggi dopo adesso, altri giorni il primo con orario, passati nessuno', () => {
  const today = buildAgenda(view, '2026-12-02', '2026-12-02', 11 * 60);
  assert.deepEqual(nextEvent(today, '2026-12-02', '2026-12-02', 11 * 60), { start: 13 * 60, ora: '13:00', titolo: 'Pranzo', inMin: 120 });
  const near = nextEvent(buildAgenda(view, '2026-12-02', '2026-12-02', 12 * 60 + 40), '2026-12-02', '2026-12-02', 12 * 60 + 40);
  assert.equal(near.inMin, 20);
  const late = buildAgenda(view, '2026-12-02', '2026-12-02', 20 * 60);
  assert.equal(nextEvent(late, '2026-12-02', '2026-12-02', 20 * 60), null);
  const fut = nextEvent(buildAgenda(view, '2026-12-03', '2026-12-02', 0), '2026-12-03', '2026-12-02', 0);
  assert.equal(fut.titolo, 'Farmaco');
  assert.equal(fut.inMin, null);
  assert.equal(nextEvent(buildAgenda(view, '2026-12-01', '2026-12-02', 0), '2026-12-01', '2026-12-02', 0), null);
});

test('abitudine: emoji scelta > emoji nel nome > indovinata > prima lettera', () => {
  assert.equal(habitGlyph('🧘 Meditazione'), '🧘');
  assert.equal(habitGlyph('  '), '·');
  assert.equal(habitGlyph('Zzz qualcosa'), 'Z');
  assert.equal(habitGlyph({ nome: 'Correre', emoji: '🔥' }), '🔥');
  assert.equal(habitGlyph('Correre', '🔥'), '🔥');
  assert.equal(habitGlyph({ nome: 'Correre', emoji: 'ab' }), '🏃'); // non è un'emoji: ignorata
  assert.equal(habitGlyph({ nome: 'Correre', emoji: '' }), '🏃');
  assert.equal(habitGlyph({ nome: '🧘 Correre', emoji: '🔥' }), '🔥');
});

test('abitudine: emoji indovinata dal nome (accenti e maiuscole ininfluenti)', () => {
  const cases = {
    'Bere 2 litri di acqua': '💧', 'Correre': '🏃', 'Palestra': '🏋️', 'integratori': '💊', 'lava faccia': '🧴',
    'journal': '📓', 'Lavarsi i denti': '🪥', 'Fare la doccia': '🚿', 'Leggere un libro': '📖', 'Meditazione': '🧘',
    'Dormire presto': '😴', 'Camminata': '🚶', 'Studiare': '📚', 'Portare fuori il cane': '🐕', 'CAFFÈ': '☕',
    'No alcol': '🚫', 'Fare la spesa': '🛒', 'Lavoro': 'L', 'Lavora': 'L',
  };
  for (const [nome, e] of Object.entries(cases)) assert.equal(habitGlyph(nome), e, nome);
  assert.ok(GLYPH_MAP.length >= 30);
});

test('icone disegnate: ogni emoji indovinata ha la sua icona, ogni icona ha il suo nome', () => {
  for (const [, e] of GLYPH_MAP) assert.ok(isHabitIcon(EMOJI_ICON[e]), e);
  for (const k of Object.keys(HABIT_ICONS)) {
    assert.ok(has('impostazioni.abitudini.iconNames.' + k), k);
    assert.ok(!/<script|on\w+=/i.test(HABIT_ICONS[k]), k); // solo markup SVG statico (va in {@html})
  }
  assert.ok(PROVVISORIE.every(isHabitIcon));
  assert.equal(isHabitIcon('toString'), false);
});

test('icona: scelta > emoji scelta o nel nome (niente icona) > indovinata dal nome > null', () => {
  assert.equal(habitIcon({ nome: 'Correre' }), 'corsa');
  assert.equal(habitIcon({ nome: 'Bere acqua', icona: 'caffe' }), 'caffe');
  assert.equal(habitIcon({ nome: 'Correre', icona: 'boh' }), 'corsa'); // chiave sconosciuta: ignorata
  assert.equal(habitIcon({ nome: 'Correre', emoji: '🔥' }), null);
  assert.equal(habitIcon({ nome: '🧘 Correre' }), null);
  assert.equal(habitIcon({ nome: 'Lavoro' }), null);
  assert.equal(habitIcon({ nome: '' }), null);
  assert.equal(habitIcon(null), null);
});

test('setHabitIcon / setHabitEmoji: si escludono a vicenda, chiave sconosciuta rifiutata', () => {
  const prev = S.habits;
  S.habits = [{ id: 'hx', nome: 'Correre', frequenza: 'giornaliera', attiva: true, emoji: '🔥' }];
  assert.equal(setHabitIcon('hx', 'boh'), false);
  assert.equal(S.habits[0].emoji, '🔥');
  assert.equal(setHabitIcon('hx', 'nuoto'), true);
  assert.equal(S.habits[0].icona, 'nuoto');
  assert.equal(S.habits[0].emoji, undefined);
  assert.equal(setHabitEmoji('hx', '⭐'), true);
  assert.equal(S.habits[0].icona, undefined);
  setHabitIcon('hx', 'nuoto'); setHabitEmoji('hx', null); // "Automatica"
  assert.deepEqual([S.habits[0].icona, S.habits[0].emoji], [undefined, undefined]);
  S.habits = prev;
});

test('focus: salvato in localStorage dayflow_focus_nuova', () => {
  assert.equal(FOCUS_LS, 'dayflow_focus_nuova');
  assert.equal(loadFocus(), false);
  saveFocus(true);
  assert.equal(localStorage.getItem(FOCUS_LS), '1');
  assert.equal(loadFocus(), true);
  saveFocus(false);
  assert.equal(loadFocus(), false);
});

test('oggiView: compiti non vuoti, conteggi, percentuale 0 per un giorno mai aperto', () => {
  const ds = todayStr();
  S.habits = [
    { id: 'h1', nome: 'Acqua', frequenza: 'giornaliera', targetSettimanale: 7, ordine: 0, attiva: true },
    { id: 'h2', nome: 'Palestra', frequenza: 'settimanale', targetSettimanale: 3, ordine: 1, attiva: true },
  ];
  S.impegniRicorrenti = [{ id: 'i1', titolo: 'Farmaco', ora: '08:00', giorniSettimana: [1, 2, 3, 4, 5, 6, 7], ordine: 0, attivo: true }];
  S.days = {};
  const now = new Date(2026, 11, 2, 9, 0);
  const empty = oggiView(ds, ds, now);
  assert.equal(empty.pct, 0);
  assert.equal(empty.tasks.length, 0);
  assert.equal(empty.habitsTotal, 2);
  assert.equal(empty.agenda.length, 1);
  getDay(ds);
  setTaskText(ds, 0, 'Chiamare Luca');
  setTaskText(ds, 2, 'Dentista');
  toggleTask(ds, 2, true);
  toggleHabit(ds, 'h1', true);
  const v = oggiView(ds, ds, now);
  assert.deepEqual(v.tasks.map(x => [x.i, x.fatto, x.extra]), [[0, false, false], [2, true, false]]);
  assert.equal(v.tasksDone, 1);
  assert.equal(v.habitsDone, 1);
  assert.equal(v.habits.find(h => h.id === 'h2').week, 0);
  assert.equal(v.habits.find(h => h.id === 'h2').target, 3);
  assert.equal(v.habits[0].glyph, '💧');
  assert.equal(v.workout, null);
  assert.ok(v.pct > 0);
});
