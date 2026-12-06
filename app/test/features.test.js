// Test di src/lib/features.js (interruttori dei moduli).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FEATURE_IDS, FEATURES, parseFeaturesOff, computeFeatures, isOn, routeEnabled, parseDevTools, DEV_TOOLS } from '../src/lib/features.js';

test('parseFeaturesOff: elenco con virgole, spazi e maiuscole; sconosciuti e doppioni ignorati', () => {
  assert.deepEqual(parseFeaturesOff('allenamenti, Discover ,xyz,discover'), ['allenamenti', 'discover']);
  assert.deepEqual(parseFeaturesOff(''), []);
  assert.deepEqual(parseFeaturesOff(undefined), []);
});

test('computeFeatures: tutto acceso di default, spento dal build, override locale solo in sviluppo', () => {
  assert.deepEqual(computeFeatures(), { allenamenti: true, discover: true, flow: true });
  assert.deepEqual(computeFeatures({ envOff: 'allenamenti,discover,flow' }), { allenamenti: false, discover: false, flow: false });
  assert.deepEqual(computeFeatures({ envOff: 'flow', devOff: 'discover', dev: false }), { allenamenti: true, discover: true, flow: false });
  assert.deepEqual(computeFeatures({ envOff: 'flow', devOff: 'discover', dev: true }), { allenamenti: true, discover: false, flow: false });
});

test('in Node (niente import.meta.env) tutti i moduli sono accesi e le rotte ci sono', () => {
  assert.deepEqual(FEATURE_IDS, ['allenamenti', 'discover', 'flow']);
  FEATURE_IDS.forEach(id => assert.equal(isOn(id), true));
  assert.equal(Object.isFrozen(FEATURES), true);
  for (const r of ['oggi', 'pianifica', 'discover', 'calendario', 'allenamento', 'flow', 'impostazioni']) assert.equal(routeEnabled(r), true);
});

test('parseDevTools: acceso di default, spento solo con 0/false/off; in Node DEV_TOOLS è acceso', () => {
  assert.equal(parseDevTools(undefined), true);
  assert.equal(parseDevTools(''), true);
  assert.equal(parseDevTools('1'), true);
  assert.equal(parseDevTools(' OFF '), false);
  assert.equal(parseDevTools('0'), false);
  assert.equal(parseDevTools('false'), false);
  assert.equal(DEV_TOOLS, true);
});
