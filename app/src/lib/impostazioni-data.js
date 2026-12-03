// Dati della schermata Impostazioni. Usa solo ciò che esportano data.js e i moduli ../js/ (nessuna logica duplicata).
//
// - focusPref / setFocusPref: interruttore Focus di Oggi, localStorage 'dayflow_focus_nuova' ('true' | 'false', come la
//   vecchia 'dayflow_focusMode'). La schermata Oggi lo legge con focusPref (store) o readFocus().
// - habitCounts(): abitudini attive e impegni ricorrenti attivi, dai dati (leggere dentro un $derived su $dataVersion).
// - syncSummary(state): riassunto della sincronizzazione per il pallino del profilo → { tone, key, params, at }.
// - exportBackup(): scarica S come JSON (stessa logica di exportBackup di ../js/state.js, che però avvisa con il toast
//   della vecchia UI: qui il toast lo mostra chi chiama).
import { writable } from 'svelte/store';
import { getS, activeHabits, todayStr } from './data.js';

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

export { FOCUS_LS, readFocus, focusPref, setFocusPref, habitCounts, syncSummary, exportBackup };
