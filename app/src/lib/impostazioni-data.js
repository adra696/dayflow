// Dati della schermata Impostazioni. Usa solo ciò che esportano data.js e i moduli ../js/ (nessuna logica duplicata).
//
// - focusPref / setFocusPref: interruttore Focus di Oggi, localStorage 'dayflow_focus_nuova' ('true' | 'false', come la
//   vecchia 'dayflow_focusMode'). La schermata Oggi lo legge con focusPref (store) o readFocus().
// - habitCounts(): abitudini attive e impegni ricorrenti attivi, dai dati (leggere dentro un $derived su $dataVersion).
// - syncSummary(state): riassunto della sincronizzazione per il pallino del profilo → { tone, key, params, at }.
// - exportBackup(): scarica S come JSON (stessa logica di exportBackup di ../js/state.js, che però avvisa con il toast
//   della vecchia UI: qui il toast lo mostra chi chiama).
import { writable } from 'svelte/store';
import { getS, activeHabits, todayStr, refreshSync } from './data.js';
import { WK, wkPending, wkPref, wkSetPref, wkRetryNow } from '@legacy/allenamenti-sync.js';

const FOCUS_LS = 'dayflow_focus_nuova';

function readFocus() {
  try { return globalThis.localStorage.getItem(FOCUS_LS) === 'true'; } catch { return false; }
}

const focusPref = writable(readFocus());

function setFocusPref(v) {
  v = !!v;
  try { globalThis.localStorage.setItem(FOCUS_LS, String(v)); } catch { /* ignora */ }
  focusPref.set(v);
  return v;
}

function habitCounts() {
  const S = getS();
  return {
    habits: activeHabits().length,
    impegni: (S.impegniRicorrenti || []).filter(r => r && r.attivo !== false).length,
  };
}

// tone: 'ok' (verde) · 'warn' (ambra: in coda, errore, in corso) · 'off' (grigio: offline)
// key = chiave i18n ('sync.*' o 'impostazioni.sync.*'), params.count = modifiche in coda, at = ora dell'ultimo esito
function syncSummary(s) {
  const queued = (s && s.queued) || 0;
  if (!s) return { tone: 'off', key: 'sync.offline', params: {}, at: 0 };
  if (s.online === false) return { tone: 'off', key: queued ? 'impostazioni.sync.offlineQueued' : 'sync.offlineNow', params: { count: queued }, at: s.at };
  if (s.status === 'syncing') return { tone: 'warn', key: 'sync.syncing', params: {}, at: s.at };
  if (s.status === 'err') return { tone: 'warn', key: 'sync.err', params: {}, at: s.at };
  if (queued) return { tone: 'warn', key: 'impostazioni.sync.queued', params: { count: queued }, at: s.at };
  if (s.status === 'ok') return { tone: 'ok', key: 'impostazioni.sync.okAt', params: {}, at: s.at };
  return { tone: 'off', key: 'sync.offline', params: {}, at: s.at };
}

// ── Allenamenti (stesse preferenze e stessi casi della vecchia app: allenamenti-sync.js) ──
// wkSyncSummary() → { tone: 'ok'|'warn'|'off', key, params, foot }: stato delle tabelle allenamenti.
//   key = 'impostazioni.wk.status.*', foot = 'impostazioni.wk.foot.*' (tabelle mancanti, SQL 07 / 08 non eseguiti)
// Leggere dentro un $derived che dipende da $syncState (ogni cambio di stato fa refreshSync()).
function wkSyncSummary() {
  const n = WK.uid ? wkPending() : 0;
  const p = { count: n };
  const foot = WK.missing ? 'impostazioni.wk.foot.missing' : WK.noStato ? 'impostazioni.wk.foot.sql07'
    : WK.noSposta ? 'impostazioni.wk.foot.sql08' : 'impostazioni.wk.foot.ok';
  const r = (tone, k) => ({ tone, key: 'impostazioni.wk.status.' + k, params: p, foot });
  if (!WK.uid) return r('off', 'none');
  if (WK.missing) return r('off', 'local');
  if (WK.noSposta && n) return r('warn', 'sql08');
  if (WK.noStato && n) return r('warn', 'sql07');
  if (WK.sync.status === 'err') return r('warn', n ? 'errPending' : 'err');
  if (WK.sync.status === 'syncing' || n) return r('warn', n ? 'pending' : 'syncing');
  if (WK.sync.status === 'ok') return r('ok', 'ok');
  return r('off', 'idle');
}
// recupero predefinito (secondi, 0-600), suono e schermo acceso: localStorage dayflow_wk_rest_default / _sound / _wakelock
const REST_VALUES = [0, 30, 45, 60, 75, 90, 105, 120, 150, 180, 240, 300];
function restOptions() {
  const cur = wkPref('restDefault');
  return (REST_VALUES.includes(cur) ? REST_VALUES : [...REST_VALUES, cur]).sort((a, b) => a - b);
}
function setRestDefault(v) {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n)) return false;
  wkSetPref('restDefault', Math.max(0, Math.min(600, n)));
  return true;
}
// "Riprova ora": ritenta (tabelle e colonne potrebbero essere state create nel frattempo) → 'ok' | 'missing' | 'fail'
async function wkRetry() {
  const ok = await wkRetryNow();
  refreshSync();
  return ok ? 'ok' : WK.missing ? 'missing' : 'fail';
}

// true se il download è partito
function exportBackup() {
  try {
    const blob = new Blob([JSON.stringify(getS(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `dayflow-backup-${todayStr()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return true;
  } catch (e) {
    console.error('exportBackup', e);
    return false;
  }
}

export {
  FOCUS_LS, readFocus, focusPref, setFocusPref, habitCounts, syncSummary, exportBackup,
  wkSyncSummary, REST_VALUES, restOptions, setRestDefault, wkRetry, wkPref, wkSetPref,
};
