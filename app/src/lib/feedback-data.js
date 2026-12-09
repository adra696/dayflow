// Feedback dei tester (scelte di Andrea, 9 dic 2026): pannello in Impostazioni → Feedback (testo libero, anche anonimo),
// check-in della domenica in Oggi (3 domande sui fatti + 1 che chiede le critiche) e dati d'uso minimi (aperture e
// schermate, per leggere la retention). Tabelle feedback e usage_events (SQL 11): l'app inserisce soltanto.
// Nell'app niente nome di Andrea: etichette neutre ("Invia feedback").
//
// ── API ─────────────────────────────────────────────────────────────────────────────────────────────────
// Pure:     weekKey(ds) → lunedì della settimana di ds (YYYY-MM-DD), checkinVisible({ today, focus, state? })
// Lettura:  checkinState() → { [settimana]: 'inviato' | 'saltato' } (localStorage dayflow_checkin)
// Azioni:   sendFeedback({ testo, anonimo, schermata }) → { ok, error? }, sendCheckin(today, risposte) → { ok, error? },
//           skipCheckin(today), startUsage(route) (store della rotta) → stop, trackScreen(id), flushUsage(), lastScreenSeen()
import { sb, curUser, APP_VERSION } from '@legacy/state.js';
import { offsetDate } from '@legacy/utils.js';

const TEXT_MAX = 4000;
const CHECKIN_KEY = 'dayflow_checkin';
// domande del check-in: n = numero di giorni 0–7, testo = risposta libera. 'peggio' è l'invito esplicito alla critica.
const CHECKIN_QUESTIONS = [
  { id: 'giorniMattina', kind: 'n' },
  { id: 'smesso', kind: 'testo' },
  { id: 'bloccato', kind: 'testo' },
  { id: 'peggio', kind: 'testo' },
];
const BUILD = typeof __BUILD__ !== 'undefined' ? __BUILD__ : '';
const REOPEN_MS = 30 * 60 * 1000; // tornare all'app dopo 30 minuti conta come una nuova apertura

const clip = s => String(s ?? '').trim().slice(0, TEXT_MAX);
const online = () => !(globalThis.navigator && navigator.onLine === false);

function weekKey(ds) {
  const [y, m, d] = ds.split('-').map(Number);
  const dow = (new Date(y, m - 1, d).getDay() + 6) % 7; // lunedì = 0
  return offsetDate(ds, -dow);
}

function checkinState() {
  try { return JSON.parse(localStorage.getItem(CHECKIN_KEY) || '{}') || {}; } catch (e) { return {}; }
}
function markWeek(today, v) {
  const st = checkinState();
  st[weekKey(today)] = v;
  // tiene solo le ultime 8 settimane
  const keep = Object.keys(st).sort().slice(-8);
  try { localStorage.setItem(CHECKIN_KEY, JSON.stringify(Object.fromEntries(keep.map(k => [k, st[k]])))); } catch (e) { /* ignorato */ }
}

// la domenica, sul giorno di oggi, fuori dal Focus, se questa settimana non è già stato inviato o saltato
function checkinVisible({ today, focus = false, state = checkinState() }) {
  const [y, m, d] = today.split('-').map(Number);
  return !focus && new Date(y, m - 1, d).getDay() === 0 && !state[weekKey(today)];
}

async function insert(table, rows) {
  if (!sb || !curUser) return { ok: false, error: 'feedback.errAuth' };
  if (!online()) return { ok: false, error: 'feedback.errOffline' };
  try {
    const { error } = await sb.from(table).insert(rows);
    if (error) { console.error(table, error); return { ok: false, error: 'feedback.errServer' }; }
    return { ok: true };
  } catch (e) {
    console.error(table, e);
    return { ok: false, error: 'feedback.errServer' };
  }
}

function sendFeedback({ testo, anonimo = false, schermata = '' }) {
  const tx = clip(testo);
  if (!tx) return Promise.resolve({ ok: false, error: 'feedback.errEmpty' });
  return insert('feedback', {
    user_id: anonimo ? null : curUser && curUser.id,
    tipo: 'libero', testo: tx, schermata: anonimo ? null : schermata || null, versione: APP_VERSION, build: BUILD,
  });
}

async function sendCheckin(today, risposte) {
  const out = {};
  for (const q of CHECKIN_QUESTIONS) {
    const v = risposte && risposte[q.id];
    if (q.kind === 'n') { if (Number.isInteger(v) && v >= 0 && v <= 7) out[q.id] = v; }
    else if (clip(v)) out[q.id] = clip(v);
  }
  if (!Object.keys(out).length) return { ok: false, error: 'feedback.errEmpty' };
  const res = await insert('feedback', {
    user_id: curUser && curUser.id, tipo: 'checkin', risposte: out, settimana: weekKey(today), versione: APP_VERSION, build: BUILD,
  });
  if (res.ok) markWeek(today, 'inviato');
  return res;
}

function skipCheckin(today) { markWeek(today, 'saltato'); }

// ── Dati d'uso: eventi in coda, inviati a gruppi (uscendo dall'app o ogni 2 minuti). Offline restano in coda. ──
let queue = [];
let lastScreen = '';
let lastOther = ''; // ultima schermata fuori dalle Impostazioni: da lì viene di solito il feedback
let hiddenAt = 0;
let flushing = false;

function push(evento, schermata) {
  if (!curUser) return;
  queue.push({ user_id: curUser.id, evento, schermata: schermata || null, versione: APP_VERSION, at: new Date().toISOString() });
  if (queue.length > 200) queue = queue.slice(-200);
}

function trackScreen(id) {
  if (!id || id === lastScreen) return;
  lastScreen = id;
  if (id !== 'impostazioni') lastOther = id;
  push('schermata', id);
}

async function flushUsage() {
  if (flushing || !queue.length || !sb || !curUser || !online()) return;
  flushing = true;
  const batch = queue.filter(r => r.user_id === curUser.id);
  queue = [];
  try {
    const { error } = await sb.from('usage_events').insert(batch);
    if (error) { if (!/usage_events/.test(error.message || '')) queue = batch.concat(queue); console.error('usage_events', error); }
  } catch (e) { queue = batch.concat(queue); }
  finally { flushing = false; }
}

// avvio (App.svelte): un'apertura subito (o al primo accesso), una a ogni ritorno dopo 30 minuti, una schermata a ogni cambio
function startUsage(route) {
  let opened = false;
  const open = () => { if (curUser) { opened = true; push('apertura', lastScreen); } };
  const unsub = route.subscribe(id => { if (!opened) open(); trackScreen(id); });
  const onVis = () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); flushUsage(); return; }
    if (!opened || (hiddenAt && Date.now() - hiddenAt > REOPEN_MS)) open();
  };
  document.addEventListener('visibilitychange', onVis);
  const timer = setInterval(() => { if (!opened) open(); flushUsage(); }, 120000);
  return () => { unsub(); document.removeEventListener('visibilitychange', onVis); clearInterval(timer); };
}

function lastScreenSeen() { return lastOther || lastScreen; }

export {
  TEXT_MAX, CHECKIN_QUESTIONS, weekKey, checkinVisible, checkinState,
  sendFeedback, sendCheckin, skipCheckin, startUsage, trackScreen, flushUsage, lastScreenSeen,
};
