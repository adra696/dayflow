// Test di src/lib/feedback-data.js: settimana, quando compare il check-in, invio feedback (anche anonimo), check-in, dati d'uso.
import { FAKE } from './setup.js';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { writable } from 'svelte/store';
import {
  weekKey, checkinVisible, checkinState, sendFeedback, sendCheckin, skipCheckin, startUsage, flushUsage, lastScreenSeen,
} from '../src/lib/feedback-data.js';
import { login } from '../src/lib/data.js';
import { t, has } from '../src/i18n/index.js';

const inserted = table => FAKE.log.filter(l => l.table === table && l.op === 'insert').flatMap(l => [].concat(l.payload));

before(async () => {
  assert.deepEqual(await sendFeedback({ testo: 'ciao' }), { ok: false, error: 'feedback.errAuth' }); // senza utente
  assert.equal((await login(FAKE.USER.email, FAKE.password)).ok, true);
});

test('weekKey: lunedì della settimana', () => {
  assert.equal(weekKey('2026-12-07'), '2026-12-07'); // lunedì
  assert.equal(weekKey('2026-12-13'), '2026-12-07'); // domenica
  assert.equal(weekKey('2026-12-14'), '2026-12-14');
});

test('check-in visibile solo la domenica, fuori dal Focus, finché non è inviato o saltato', () => {
  assert.equal(checkinVisible({ today: '2026-12-13', state: {} }), true);
  assert.equal(checkinVisible({ today: '2026-12-12', state: {} }), false);
  assert.equal(checkinVisible({ today: '2026-12-13', focus: true, state: {} }), false);
  assert.equal(checkinVisible({ today: '2026-12-13', state: { '2026-12-07': 'saltato' } }), false);
  skipCheckin('2026-12-20');
  assert.equal(checkinState()['2026-12-14'], 'saltato');
  assert.equal(checkinVisible({ today: '2026-12-20' }), false);
});

test('feedback: vuoto rifiutato, con account e schermata, anonimo senza', async () => {
  assert.deepEqual(await sendFeedback({ testo: '   ' }), { ok: false, error: 'feedback.errEmpty' });
  assert.deepEqual(await sendFeedback({ testo: ' Non trovo i compiti ', schermata: 'pianifica' }), { ok: true });
  assert.deepEqual(await sendFeedback({ testo: 'Segreto', anonimo: true, schermata: 'pianifica' }), { ok: true });
  const [a, b] = inserted('feedback').slice(-2);
  assert.equal(a.user_id, FAKE.USER.id); assert.equal(a.testo, 'Non trovo i compiti'); assert.equal(a.schermata, 'pianifica'); assert.equal(a.tipo, 'libero');
  assert.equal(b.user_id, null); assert.equal(b.schermata, null);
  FAKE.offline = true;
  try { assert.deepEqual(await sendFeedback({ testo: 'x' }), { ok: false, error: 'feedback.errServer' }); } finally { FAKE.offline = false; }
});

test('check-in: tiene solo risposte valide e segna la settimana', async () => {
  assert.deepEqual(await sendCheckin('2026-12-27', { giorniMattina: 9, smesso: ' ' }), { ok: false, error: 'feedback.errEmpty' });
  assert.deepEqual(await sendCheckin('2026-12-27', { giorniMattina: 4, peggio: 'Troppi tocchi', extra: 'no' }), { ok: true });
  const r = inserted('feedback').at(-1);
  assert.equal(r.tipo, 'checkin'); assert.equal(r.settimana, '2026-12-21');
  assert.deepEqual(r.risposte, { giorniMattina: 4, peggio: 'Troppi tocchi' });
  assert.equal(checkinState()['2026-12-21'], 'inviato');
});

test('dati d\'uso: apertura + schermate in coda, inviate a gruppi; schermata del feedback fuori dalle Impostazioni', async () => {
  const listeners = {};
  globalThis.document.addEventListener = (k, f) => { listeners[k] = f; };
  globalThis.document.removeEventListener = () => {};
  const route = writable('oggi');
  const stop = startUsage(route);
  route.set('pianifica'); route.set('pianifica'); route.set('impostazioni');
  assert.equal(lastScreenSeen(), 'pianifica');
  await flushUsage();
  stop();
  const ev = inserted('usage_events').map(r => [r.evento, r.schermata]);
  assert.deepEqual(ev, [['apertura', null], ['schermata', 'oggi'], ['schermata', 'pianifica'], ['schermata', 'impostazioni']]);
  assert.ok(inserted('usage_events').every(r => r.user_id === FAKE.USER.id));
});

test('testi: ogni chiave feedback.* usata esiste', () => {
  for (const k of ['row', 'rowValue', 'intro', 'anon', 'send', 'sent', 'errEmpty', 'errAuth', 'errOffline', 'errServer',
    'checkin.title', 'checkin.skip', 'checkin.q.giorniMattina', 'checkin.q.peggio']) assert.ok(has('feedback.' + k), k);
  assert.equal(t('feedback.checkin.days', { count: 1 }), '1 giorno');
});
