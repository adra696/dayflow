// Test di src/lib/impostazioni-data.js: riassunto della sincronizzazione, preferenza Focus, conteggi.
import './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get } from 'svelte/store';
import { syncSummary, focusPref, setFocusPref, readFocus, FOCUS_LS, habitCounts } from '../src/lib/impostazioni-data.js';
import { getS } from '../src/lib/data.js';

test('syncSummary: offline, in corso, errore, coda, ok', () => {
  assert.equal(syncSummary({ online: false, queued: 0, status: 'ok', at: 1 }).key, 'sync.offlineNow');
  const off = syncSummary({ online: false, queued: 2, status: 'ok', at: 1 });
  assert.deepEqual([off.tone, off.key, off.params.count], ['off', 'impostazioni.sync.offlineQueued', 2]);
  assert.equal(syncSummary({ online: true, queued: 0, status: 'syncing', at: 1 }).key, 'sync.syncing');
  assert.equal(syncSummary({ online: true, queued: 0, status: 'err', at: 1 }).tone, 'warn');
  const q = syncSummary({ online: true, queued: 3, status: 'ok', at: 1 });
  assert.deepEqual([q.tone, q.key, q.params.count], ['warn', 'impostazioni.sync.queued', 3]);
  const ok = syncSummary({ online: true, queued: 0, status: 'ok', at: 99 });
  assert.deepEqual([ok.tone, ok.key, ok.at], ['ok', 'impostazioni.sync.okAt', 99]);
  assert.equal(syncSummary({ online: true, queued: 0, status: 'offline', at: 1 }).tone, 'off');
});

test('Focus: preferenza salvata in dayflow_focus_nuova', () => {
  assert.equal(readFocus(), false);
  setFocusPref(true);
  assert.equal(localStorage.getItem(FOCUS_LS), 'true');
  assert.equal(get(focusPref), true);
  assert.equal(readFocus(), true);
  setFocusPref(false);
  assert.equal(localStorage.getItem(FOCUS_LS), 'false');
  assert.equal(get(focusPref), false);
});

test('habitCounts: abitudini attive e impegni attivi', () => {
  const S = getS();
  S.habits = [{ id: 'a', attiva: true, ordine: 0 }, { id: 'b', attiva: false, ordine: 1 }];
  S.impegniRicorrenti = [{ id: 'x' }, { id: 'y', attivo: false }];
  assert.deepEqual(habitCounts(), { habits: 1, impegni: 1 });
});
