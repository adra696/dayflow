// Test di src/lib/impostazioni-data.js: riassunto della sincronizzazione, preferenza Focus, conteggi.
import './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get } from 'svelte/store';
import { syncSummary, focusPref, setFocusPref, readFocus, FOCUS_LS, habitCounts,
  wkSyncSummary, restOptions, setRestDefault } from '../src/lib/impostazioni-data.js';
import { getS } from '../src/lib/data.js';
import { WK } from '../../js/allenamenti-sync.js';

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

test('wkSyncSummary: stessi casi del vecchio pallino (non connesso, tabelle mancanti, SQL 08/07, errore, in coda, ok)', () => {
  const keep = { uid: WK.uid, missing: WK.missing, noStato: WK.noStato, noSposta: WK.noSposta, status: WK.sync.status };
  const pick = () => { const s = wkSyncSummary(); return [s.tone, s.key.split('.').pop(), s.foot.split('.').pop()]; };
  try {
    WK.uid = null;
    assert.deepEqual(pick(), ['off', 'none', 'ok']);
    WK.uid = 'u1'; WK.missing = false; WK.noStato = false; WK.noSposta = false; WK.sync.status = 'idle';
    assert.deepEqual(pick(), ['off', 'idle', 'ok']);
    WK.sync.status = 'ok';
    assert.deepEqual(pick(), ['ok', 'ok', 'ok']);
    WK.sync.status = 'err';
    assert.deepEqual(pick(), ['warn', 'err', 'ok']);
    WK.sync.status = 'syncing';
    assert.deepEqual(pick(), ['warn', 'syncing', 'ok']);
    WK.missing = true;
    assert.deepEqual(pick(), ['off', 'local', 'missing']);
    WK.missing = false; WK.noStato = true; WK.noSposta = true;
    WK.sync.status = 'ok';
    assert.deepEqual(pick(), ['ok', 'ok', 'sql07']); // senza righe in coda il foot avvisa comunque
    WK.noStato = false;
    assert.deepEqual(pick(), ['ok', 'ok', 'sql08']);
  } finally {
    Object.assign(WK, { uid: keep.uid, missing: keep.missing, noStato: keep.noStato, noSposta: keep.noSposta });
    WK.sync.status = keep.status;
  }
});

test('recupero predefinito: chiave della vecchia app, 0-600, il valore salvato resta tra le opzioni', () => {
  assert.equal(setRestDefault('120'), true);
  assert.equal(localStorage.getItem('dayflow_wk_rest_default'), '120');
  assert.equal(setRestDefault('9999'), true);
  assert.equal(localStorage.getItem('dayflow_wk_rest_default'), '600');
  assert.ok(restOptions().includes(600));
  assert.equal(setRestDefault('abc'), false);
  assert.equal(localStorage.getItem('dayflow_wk_rest_default'), '600');
  setRestDefault('90');
  assert.deepEqual(restOptions(), [0, 30, 45, 60, 75, 90, 105, 120, 150, 180, 240, 300]);
});
