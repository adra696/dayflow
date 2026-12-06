// Test di src/lib/owner.js (versione privata) e della sostituzione dei testi da sviluppatore nella versione tester.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOwnerIds, isBlocked } from '../src/lib/owner.js';
import { TESTER_KEYS, testerKey, t } from '../src/i18n/index.js';

test('parseOwnerIds: elenco con virgole e spazi, vuoto se assente', () => {
  assert.deepEqual(parseOwnerIds(' a , b,,'), ['a', 'b']);
  assert.deepEqual(parseOwnerIds(undefined), []);
});

test('isBlocked: blocca solo gli altri account nella versione privata con proprietari impostati', () => {
  const o = { ownerIds: ['me'], devTools: true, dev: false };
  assert.equal(isBlocked('me', o), false);
  assert.equal(isBlocked('altro', o), true);
  assert.equal(isBlocked('altro', { ...o, ownerIds: [] }), false); // variabile vuota: nessun blocco
  assert.equal(isBlocked('altro', { ...o, devTools: false }), false); // versione tester
  assert.equal(isBlocked('altro', { ...o, dev: true }), false); // dev server
});

test('testerKey: nella versione tester i messaggi da sviluppatore diventano testi semplici', () => {
  assert.equal(testerKey('flow.off', true), 'flow.off');
  assert.equal(testerKey('flow.off', false), 'tester.flowOff');
  assert.equal(testerKey('oggi.title', false), 'oggi.title');
  for (const k of new Set(Object.values(TESTER_KEYS))) {
    assert.notEqual(t(k), k, 'chiave mancante: ' + k);
    assert.doesNotMatch(t(k), /SQL|Supabase|migrazion/);
  }
});
