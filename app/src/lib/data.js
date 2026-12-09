// Strato dati della nuova UI: riusa la logica della vecchia app (../js/, alias @legacy) senza copiarla.
//
// Moduli importati (nessuno tocca il DOM all'import): utils, state, sync, eventi, allenamenti-sync (+ allenamenti-data).
// Mai importare qui app.js, auth.js (importa settings.js), settings.js, oggi.js, plan.js, calendario.js, discover*.js.
//
// ── API per le schermate ───────────────────────────────────────────────────────────────────────────────
// Store (svelte/store):
//   dataVersion   numero che cresce a ogni cambiamento di S (azione locale o caricamento remoto). S è un oggetto
//                 mutabile, non uno store: leggerlo dentro un $derived che dipende da $dataVersion, es.
//                   let giorno = $derived(($dataVersion, dayView($selectedDate)));
//   selectedDate  giorno mostrato da Oggi/Pianifica ('YYYY-MM-DD'); si cambia solo con setSelectedDate()/goToday().
//   session       { status: 'loading'|'out'|'in', user: { id, email } | null, loaded: bool } — loaded = finestra
//                 iniziale di giorni già letta dal cloud (prima si vedono i dati locali).
//   syncState     { status: 'ok'|'err'|'syncing'|'offline', msg, at, queued, days, profile, online, eventiLocal,
//                   wk: { status, pending } | null } — status/msg = SYNC_INFO di sync.js (msg è testo italiano della
//                 vecchia app: la UI traduce da status), queued = giorni in coda + profilo, wk = tabelle allenamenti.
// Avvio: bootData() una volta (main.js): load(), sessione Supabase, listener onAuthStateChange.
// Accesso: login(email, pwd), signup(email, pwd), resetPassword(email) → { ok, error?, info? } (error/info = chiavi i18n
//   'auth.*', da passare a t()). recovery = store true dopo PASSWORD_RECOVERY (link dell'email di reset);
//   setNewPassword(pwd, conferma) → { ok } | { ok: false, error } (updateUser), endRecovery() chiude la schermata.
//   Uscita: logoutWarnings() → { localEvents }, logoutFlush() → Promise<bool> (giorni +
//   allenamenti caricati), logout() = pulizia come doLogout (da chiamare dopo la conferma o "Esci comunque").
//   deleteAccount() → { ok } | { ok: false, error } (chiave i18n 'account.delete.err*'): Edge Function "account"
//   (cancella dati e utente su Supabase), poi pulizia come logout() + tutte le chiavi 'dayflow_*' del dispositivo.
// Lettura: getDay(ds) (crea il giorno se manca), dayView(ds) (vista pronta per la UI, non crea nulla), calcPct(ds),
//   activeHabits(), getImpegniDelGiorno(ds), todayStr(), offsetDate(ds, n).
// Azioni (ognuna = mutazione di S + scheduleSync(ds) (che fa anche persist()) + bump):
//   toggleHabit(ds, id, value?)       completa/annulla (no-op se saltata) → bool fatto
//   toggleHabitSkip(ds, id, value?)   salta/ripristina, solo abitudini settimanali (saltata → non completata) → bool
//   setHabitEmoji(id, emoji|null)    emoji scelta (null = automatica); toglie l'icona scelta → bool
//   setHabitIcon(id, key)            icona disegnata scelta (lib/habit-icons.js), toglie l'emoji scelta → bool
//   setTaskText(ds, i, text)          testo del compito i (salvataggio mentre si scrive, come Pianifica)
//   toggleTask(ds, i, value?)         compito i fatto/non fatto → bool
//   toggleImpegno(ds, id, value?)     impegno ricorrente fatto/non fatto → bool
//   saveEvento(ds, ev, fromDs?)       crea (ev.id assente) o modifica; fromDs ≠ ds = spostato di giorno
//                                     → { ok, evento } | { ok: false, error: 'data.errTitle' }
//   deleteEvento(ds, id)              → bool
//   setSelectedDate(ds), goToday()    cambia giorno (carica in background la finestra ±4 giorni)
//   syncNow()                         = "Sincronizza ora" → Promise<{ ok, had }>
// Compiti fino a 7, "pianificato" e le altre azioni di Pianifica: lib/pianifica-data.js (altaPriorita non si usa più).
//
// Trucco dei re-render: sync.js ridisegna la vecchia UI in base a curScreen. Qui curScreen vale 'nuova' (nessuna
// schermata della vecchia app), così ogni caricamento remoto passa dal ramo "schermata secondaria" (renderSecondary),
// che qui è bump(): qualunque giorno cambiato dal cloud fa crescere dataVersion.
import './supabase-global.js';
import { writable, get } from 'svelte/store';
import { todayStr, offsetDate, uid } from '@legacy/utils.js';
import {
  S, sb, SK, APP_VERSION, curUser, selectedDate as legacySelectedDate,
  setS, setCurUser, setCurScreen, setAllDaysLoaded, setStateHooks, setSelectedDate as legacySetSelectedDate,
  load, persist, getDay, activeHabits, calcPct, getImpegniDelGiorno, atdDoneCount,
} from '@legacy/state.js';
import {
  SYNC_INFO, PENDING_LS, RETRY, pendingSync, dirtyGen, restoredPending, dayInflight, habitsDirty, syncDebounce, syncEpoch,
  eventiColumnOk, setSyncHooks, setSyncDebounce, setHabitsDirty, setHabitsInflight, bumpSyncEpoch,
  adoptRemoteDay, sbSaveHabits, sbLoadHabits, sbLoadDaysRange, loadWindowForDate, sbLoadAllDaysInBackground, scheduleSync,
  restorePendingQueue, retryPendingSync, hasUnsyncedChanges, flushAllSync, noteSync,
} from '@legacy/sync.js';
import { normalizeEvento, ensureEventi } from '@legacy/eventi.js';
import { WK, setWkSyncHooks, initWorkoutSync, wkInitUser, wkLogoutData, wkFlushAll, wkLoadAll, wkPctFor, wkPending } from '@legacy/allenamenti-sync.js';
import { isOn } from './features.js';
import { isHabitIcon } from './habit-icons.js';

const COACH_MSGS_LS = 'dayflow_coach_msgs'; // cronologia del Coach (coach.js): via al logout come coachOnLogout

// ── Store ──
const dataVersion = writable(0);
const selectedDate = writable(legacySelectedDate);
const session = writable({ status: 'loading', user: null, loaded: false });
const syncState = writable(syncSnapshot());
const recovery = writable(false); // true dopo il link dell'email di reset (evento PASSWORD_RECOVERY): serve la nuova password

function bump() { dataVersion.update(n => n + 1); }
function getS() { return S; } // S è un binding vivo (setS al logout): chi non lo importa lo rilegge da qui

function online() { return !globalThis.navigator || navigator.onLine !== false; }
function syncSnapshot() {
  const wk = isOn('allenamenti') && WK.uid ? { status: WK.sync.status, pending: wkPending() } : null;
  return {
    status: SYNC_INFO.status, msg: SYNC_INFO.msg, at: Date.now(),
    days: pendingSync.size, profile: !!habitsDirty, queued: pendingSync.size + (habitsDirty ? 1 : 0),
    online: online(), eventiLocal: eventiColumnOk === false, wk,
  };
}
function refreshSync() { syncState.set(syncSnapshot()); }

// ── Hook della vecchia logica (al posto dei render della vecchia UI) ──
const rerender = () => { bump(); return true; };
const wkOn = isOn('allenamenti');
setStateHooks({
  ensureEventi, loadWindowForDate,
  renderPlan: bump, renderOggi: bump, renderDiscover: bump, renderHOggiList: bump,
  workoutPct: wkOn ? wkPctFor : undefined, // allenamenti spento: nessuna voce allenamento in calcPct
});
setSyncHooks({
  // FEED / FEED_TOPICS_LS / normalizeTopic servono solo a sbSaveFeedTopics/sbLoadFeedTopics, mai chiamate da qui
  FEED: { topics: [] }, FEED_TOPICS_LS: 'dayflow_feed_topics', ensureEventi, normalizeTopic: x => x,
  renderCalDay: bump, renderCalStrip: bump, renderCalendario: bump, renderDiscover: bump, renderHOggiList: bump,
  renderOggi: bump, renderPlan: bump, updateOggiStats: bump,
  renderSecondary: rerender, renderSettingsSync: refreshSync,
});
setCurScreen('nuova');
setWkSyncHooks({
  onRemote: () => { bump(); refreshSync(); },
  onStatus: refreshSync,
  onUserReset: () => { },
});

// promessa con timeout che non mostra avvisi (utils.withTimeout usa il toast della vecchia UI) → null se scade
function timeout(p, ms) {
  let timer;
  return Promise.race([p, new Promise(res => { timer = setTimeout(() => res(null), ms); })]).finally(() => clearTimeout(timer));
}

// ── Avvio e sessione ──
let booted = false;
let onlineListeners = false;
async function bootData() {
  if (booted) return;
  booted = true;
  load();
  if (wkOn) initWorkoutSync(); // listener online / visibile / pagehide delle tabelle allenamenti
  if (!onlineListeners && globalThis.window && window.addEventListener) {
    onlineListeners = true;
    window.addEventListener('online', refreshSync);
    window.addEventListener('offline', refreshSync);
  }
  if (!sb) { session.set({ status: 'out', user: null, loaded: false }); return; }
  sb.auth.onAuthStateChange(async (event, s) => {
    if (event === 'PASSWORD_RECOVERY') recovery.set(true); // prima di initSession: la schermata "Nuova password" copre l'app
    if (s && s.user) {
      if (!curUser || curUser.id !== s.user.id) await initSession(s.user);
    } else if (event === 'SIGNED_OUT') {
      // uscita non passata da logout() (sessione scaduta/revocata, altra scheda): memoria a zero ma cache legate
      // all'uid conservate (giorni in dayflow_v3, dayflow_wk_*), così le modifiche ripartono al prossimo login
      setCurUser(null);
      if (WK.uid !== null) wkLogoutData(true);
      session.set({ status: 'out', user: null, loaded: false });
      bump(); refreshSync();
    }
  });
  try {
    const { data, error } = await sb.auth.getSession();
    if (error) {
      // sessione corrotta: pulizia e schermata di accesso
      closeEpoch();
      moduleLogout(false);
      try { await sb.auth.signOut(); } catch (e) { /* ignorato */ }
      try { localStorage.removeItem(SK); localStorage.removeItem(PENDING_LS); } catch (e) { /* ignorato */ }
      session.set({ status: 'out', user: null, loaded: false });
      return;
    }
    const s = data && data.session;
    if (s && s.user) await initSession(s.user);
    else if (!curUser) session.set({ status: 'out', user: null, loaded: false });
  } catch (e) {
    console.error('getSession', e);
    if (!curUser) session.set({ status: 'out', user: null, loaded: false });
  }
}

// = initApp della vecchia app (senza UI): dati locali subito, poi profilo e finestra di 9 giorni dal cloud
async function initSession(user) {
  if (curUser && curUser.id === user.id) return;
  setCurUser(user);
  load();
  restorePendingQueue(); // PRIMA di qualunque load remoto: adoptRemoteDay/sbLoadHabits rispettano la coda
  if (wkOn) wkInitUser(user.id);
  session.set({ status: 'in', user: { id: user.id, email: user.email || '' }, loaded: false });
  bump();
  noteSync('syncing');
  const epoch = syncEpoch;
  await timeout(sbLoadHabits(), 8000);
  if (epoch !== syncEpoch) return;
  const ds = get(selectedDate);
  const windowDays = await timeout(sbLoadDaysRange(offsetDate(ds, -4), offsetDate(ds, 4)), 8000);
  if (epoch !== syncEpoch) return;
  if (windowDays) {
    for (const [d, remote] of Object.entries(windowDays)) adoptRemoteDay(d, remote);
    persist();
  }
  session.update(v => ({ ...v, loaded: true }));
  bump();
  noteSync(windowDays ? 'ok' : 'err', windowDays ? undefined : 'dati locali — nessuna rete');
  retryPendingSync(true);       // coda ripristinata (non bloccante)
  sbLoadAllDaysInBackground();  // storico per Calendario e medie
  if (wkOn) wkFlushAll(15000).then(() => { refreshSync(); return wkLoadAll(true); }).then(refreshSync);
}

// ── Accesso ──
// messaggi di Supabase → chiavi i18n (stessi casi di translateAuthError in js/auth.js)
function authErrorKey(msg) {
  const m = String(msg || '');
  if (m.includes('Invalid login')) return 'auth.errInvalid';
  if (m.includes('Email not confirmed')) return 'auth.errNotConfirmed';
  if (m.includes('already registered')) return 'auth.errExists';
  if (m.includes('Password should')) return 'auth.errShort';
  if (m.includes('different from the old')) return 'impostazioni.newpwd.errSame';
  if (/session|jwt|expired/i.test(m)) return 'impostazioni.newpwd.errExpired';
  if (/fetch|network/i.test(m)) return 'auth.errNetwork';
  return 'auth.errGeneric';
}
async function login(email, password) {
  email = String(email || '').trim();
  if (!email || !password) return { ok: false, error: 'auth.errEmpty' };
  if (!sb) return { ok: false, error: 'auth.errNetwork' };
  try {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) return { ok: false, error: authErrorKey(error.message), detail: error.message };
    if (!data || !data.session) return { ok: false, error: 'auth.errNoSession' };
    await initSession(data.session.user);
    return { ok: true };
  } catch (e) {
    console.error('login', e);
    return { ok: false, error: 'auth.errLoad' };
  }
}
async function signup(email, password) {
  email = String(email || '').trim();
  if (!email || !password) return { ok: false, error: 'auth.errEmpty' };
  if (password.length < 6) return { ok: false, error: 'auth.errShort' };
  if (!sb) return { ok: false, error: 'auth.errNetwork' };
  try {
    // il link di conferma riporta alla versione da cui ci si è registrati (tester o radice), non al Site URL
    const emailRedirectTo = globalThis.location ? location.origin + location.pathname : undefined;
    const { error } = await sb.auth.signUp({ email, password, ...(emailRedirectTo ? { options: { emailRedirectTo } } : {}) });
    if (error) return { ok: false, error: authErrorKey(error.message), detail: error.message };
    return { ok: true, info: 'auth.signupOk' };
  } catch (e) { return { ok: false, error: authErrorKey(e && e.message), detail: e && e.message }; }
}
async function resetPassword(email) {
  email = String(email || '').trim();
  if (!email) return { ok: false, error: 'auth.errEmailFirst' };
  if (!sb) return { ok: false, error: 'auth.errNetwork' };
  try {
    // il link dell'email riporta qui (origin + percorso, senza hash): l'URL va aggiunto in Supabase → Authentication → Redirect URLs
    const redirectTo = globalThis.location ? location.origin + location.pathname : undefined;
    const { error } = await sb.auth.resetPasswordForEmail(email, redirectTo ? { redirectTo } : undefined);
    if (error) return { ok: false, error: authErrorKey(error.message), detail: error.message };
    return { ok: true, info: 'auth.resetOk' };
  } catch (e) { return { ok: false, error: authErrorKey(e && e.message), detail: e && e.message }; }
}

// Nuova password dopo il link dell'email (sessione di recupero già aperta da Supabase) → { ok } | { ok: false, error }
async function setNewPassword(password, confirm) {
  password = String(password || '');
  if (!password) return { ok: false, error: 'impostazioni.newpwd.errEmpty' };
  if (password.length < 6) return { ok: false, error: 'auth.errShort' };
  if (password !== confirm) return { ok: false, error: 'impostazioni.newpwd.errMismatch' };
  if (!sb) return { ok: false, error: 'auth.errNetwork' };
  try {
    const { error } = await sb.auth.updateUser({ password });
    if (error) return { ok: false, error: authErrorKey(error.message), detail: error.message };
    return { ok: true };
  } catch (e) { return { ok: false, error: authErrorKey(e && e.message), detail: e && e.message }; }
}
function endRecovery() { recovery.set(false); }

// ── Uscita (= requestLogout + doLogout della vecchia app; i dialog li mostra la UI) ──
function logoutWarnings() {
  const localEvents = eventiColumnOk === false && Object.values(S.days).some(d => d && Array.isArray(d.eventi) && d.eventi.length);
  return { localEvents };
}
async function logoutFlush() {
  noteSync('syncing');
  const [days, wk] = await Promise.all([flushAllSync(), wkOn ? wkFlushAll(10000) : true]);
  const ok = days && wk;
  noteSync(ok ? 'ok' : 'err');
  return ok;
}
// chiude l'epoca: upload/load ancora in volo della sessione vengono ignorati al loro ritorno
function closeEpoch() {
  clearTimeout(syncDebounce); setSyncDebounce(null);
  bumpSyncEpoch(); dayInflight.clear(); setHabitsInflight(null); RETRY.running = false;
}
// dati dei moduli con cache propria (onLogout della vecchia app): allenamenti e cronologia del Coach.
// Sempre, anche a modulo spento: sono dati dell'utente che esce (nessuna chiamata di rete).
function moduleLogout(keepCache) {
  wkLogoutData(keepCache);
  if (!keepCache) {
    // cronologia del Coach/Flow + chiavi di Flow (risposta in sospeso, azioni applicate, conversazione attiva)
    for (const k of [COACH_MSGS_LS, 'dayflow_flow_pending', 'dayflow_flow_applied', 'dayflow_flow_conv']) {
      try { localStorage.removeItem(k); } catch (e) { /* ignorato */ }
    }
  }
}
async function logout() {
  closeEpoch();
  moduleLogout(false);
  try { await sb.auth.signOut(); } catch (e) { console.error('signOut', e); }
  pendingSync.clear(); dirtyGen.clear(); restoredPending.clear(); setHabitsDirty(false);
  RETRY.until = 0; RETRY.delay = 0;
  try { localStorage.removeItem(PENDING_LS); } catch (e) { /* ignorato */ }
  SYNC_INFO.status = 'offline'; SYNC_INFO.msg = 'non ancora sincronizzato';
  setS({ habits: [], days: {}, impegniRicorrenti: [] });
  setAllDaysLoaded(false);
  try { localStorage.removeItem(SK); } catch (e) { /* ignorato */ }
  setCurUser(null);
  session.set({ status: 'out', user: null, loaded: false });
  bump(); refreshSync();
}

// ── Eliminazione dell'account (Impostazioni → Account; Edge Function supabase/functions/account) ──
async function deleteAccount() {
  if (!sb || !curUser) return { ok: false, error: 'account.delete.errAuth' };
  if (globalThis.navigator && navigator.onLine === false) return { ok: false, error: 'account.delete.errOffline' };
  closeEpoch(); // niente upload in volo verso un utente che sta per sparire
  let res;
  try { res = await sb.functions.invoke('account', { body: { conferma: 'ELIMINA' } }); } catch (e) { res = { error: e }; }
  if (!res || res.error || !(res.data && res.data.ok)) {
    console.error('deleteAccount', res && res.error);
    refreshSync();
    return { ok: false, error: 'account.delete.errServer' };
  }
  // l'utente non esiste più: la sessione si chiude solo qui (scope local, senza chiamare il server)
  try { await sb.auth.signOut({ scope: 'local' }); } catch (e) { /* ignorato */ }
  await logout();
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('dayflow_')) keys.push(k); }
    keys.forEach(k => localStorage.removeItem(k));
  } catch (e) { /* ignorato */ }
  return { ok: true };
}

// ── Lettura ──
// Vista di un giorno per la UI (non crea il giorno: un giorno mai aperto ha pct null e tutto vuoto)
function dayView(ds) {
  const day = S.days[ds] || null;
  if (day) getDay(ds); // normalizza (ensureSlotArrays) senza toccare il timestamp
  const rec = id => (day && day.abitudini[id]) || {};
  const habits = activeHabits().map(h => ({
    id: h.id, nome: h.nome, emoji: h.emoji, icona: h.icona, frequenza: h.frequenza, settimanale: h.frequenza === 'settimanale',
    fatto: !!rec(h.id).completato && !rec(h.id).saltato, saltato: !!rec(h.id).saltato,
  }));
  const atd = day ? day.attivitaDelGiorno : null;
  const tasks = atd ? atd.compiti.map((testo, i) => ({ i, testo, fatto: !!atd.completatiTask[i] })) : [];
  const impegni = getImpegniDelGiorno(ds).map(r => ({ ...r, fatto: !!(day && day.impegniRicorrentiCompletati[r.id]) }));
  const eventi = day ? day.eventi.slice() : [];
  return {
    ds, exists: !!day, pct: calcPct(ds), habits, tasks, impegni, eventi,
    tasksDone: day ? atdDoneCount(day) : 0, note: day ? day.note || '' : '',
  };
}

// ── Azioni ──
function mutateDay(ds, fn) {
  const day = getDay(ds);
  const r = fn(day);
  scheduleSync(ds); // timestamp + persist() + coda + debounce 1,2 s
  bump();
  refreshSync();
  return r;
}
function habitRec(day, id) { if (!day.abitudini[id]) day.abitudini[id] = {}; return day.abitudini[id]; }

function toggleHabit(ds, id, value) {
  const day = getDay(ds);
  if ((day.abitudini[id] || {}).saltato) return false; // saltata: prima va ripristinata
  return mutateDay(ds, d => { const r = habitRec(d, id); r.completato = value === undefined ? !r.completato : !!value; return r.completato; });
}
function toggleHabitSkip(ds, id, value) {
  const h = S.habits.find(x => x.id === id);
  if (!h || h.frequenza !== 'settimanale') return false; // solo le settimanali si saltano
  return mutateDay(ds, d => {
    const r = habitRec(d, id);
    r.saltato = value === undefined ? !r.saltato : !!value;
    if (r.saltato) r.completato = false;
    return r.saltato;
  });
}
function setTaskText(ds, i, text) {
  const day = getDay(ds);
  if (!(i >= 0 && i < day.attivitaDelGiorno.compiti.length)) return false;
  mutateDay(ds, d => { d.attivitaDelGiorno.compiti[i] = String(text ?? ''); });
  return true;
}
function toggleTask(ds, i, value) {
  const day = getDay(ds);
  if (!(i >= 0 && i < day.attivitaDelGiorno.compiti.length)) return false;
  return mutateDay(ds, d => {
    const a = d.attivitaDelGiorno;
    a.completatiTask[i] = value === undefined ? !a.completatiTask[i] : !!value;
    return a.completatiTask[i];
  });
}
function toggleImpegno(ds, id, value) {
  return mutateDay(ds, d => {
    const m = d.impegniRicorrentiCompletati;
    const on = value === undefined ? !m[id] : !!value;
    if (on) m[id] = true; else delete m[id];
    return on;
  });
}
// ev = { id?, titolo, tipo, tuttoIlGiorno, ora, durata, completato } (stessi campi dell'editor del Calendario)
function saveEvento(ds, ev, fromDs) {
  const titolo = String((ev && ev.titolo) || '').trim();
  if (!titolo) return { ok: false, error: 'data.errTitle' };
  const evento = normalizeEvento({ ...ev, id: (ev && ev.id) || uid(), titolo });
  if (fromDs && fromDs !== ds && S.days[fromDs]) {
    mutateDay(fromDs, d => { d.eventi = ensureEventi(d).filter(e => e.id !== evento.id); });
  }
  mutateDay(ds, d => {
    const list = ensureEventi(d);
    const idx = list.findIndex(e => e.id === evento.id);
    if (idx >= 0) list[idx] = evento; else list.push(evento);
  });
  return { ok: true, evento };
}
function deleteEvento(ds, id) {
  const day = S.days[ds];
  if (!day || !ensureEventi(day).some(e => e.id === id)) return false;
  mutateDay(ds, d => { d.eventi = ensureEventi(d).filter(e => e.id !== id); });
  return true;
}
// Icona dell'abitudine scelta dall'utente (emoji = una sola emoji; null/'' = automatica: si toglie la chiave).
// Il vecchio app modifica le abitudini sul posto e carica S.habits intero, quindi il campo extra sopravvive.
function setHabitEmoji(id, emoji) {
  const h = S.habits.find(x => x.id === id);
  if (!h) return false;
  const e = emoji == null ? '' : String(emoji).trim();
  if (e) h.emoji = e; else delete h.emoji;
  delete h.icona; // emoji scelta o "Automatica": niente icona disegnata scelta
  persist();
  sbSaveHabits();
  bump();
  return true;
}
// icona disegnata scelta (chiave di lib/habit-icons.js); toglie l'emoji scelta. Campo extra come emoji: la vecchia app lo conserva.
function setHabitIcon(id, key) {
  const h = S.habits.find(x => x.id === id);
  if (!h || !isHabitIcon(key)) return false;
  h.icona = key;
  delete h.emoji;
  persist();
  sbSaveHabits();
  bump();
  return true;
}
function setSelectedDate(ds) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(ds))) return;
  legacySetSelectedDate(ds); // = assegnazione + loadWindowForDate(ds) in background (re-render via hook)
  selectedDate.set(ds);
  bump();
}
function goToday() { setSelectedDate(todayStr()); }

// "Sincronizza ora": flush della coda; con nulla in coda una lettura leggera verifica che Supabase risponda
async function syncNow() {
  const had = hasUnsyncedChanges();
  noteSync('syncing');
  let ok = await flushAllSync();
  if (ok && !had && curUser && sb) {
    ok = !!(await timeout(sb.from('profiles').select('id').eq('id', curUser.id).maybeSingle().then(r => !r.error, () => false), 8000));
  }
  if (wkOn && WK.uid) { const wk = await wkFlushAll(10000); ok = ok && wk; }
  noteSync(ok ? 'ok' : 'err');
  return { ok, had };
}

export {
  // store
  dataVersion, selectedDate, session, syncState, recovery, bump, refreshSync, getS,
  // avvio, accesso, uscita
  bootData, initSession, login, signup, resetPassword, setNewPassword, endRecovery, authErrorKey, logoutWarnings, logoutFlush, logout, deleteAccount,
  // lettura
  S, getDay, dayView, calcPct, activeHabits, getImpegniDelGiorno, todayStr, offsetDate, APP_VERSION,
  // azioni
  toggleHabit, toggleHabitSkip, setHabitEmoji, setHabitIcon, setTaskText, toggleTask, toggleImpegno, saveEvento, deleteEvento,
  setSelectedDate, goToday, syncNow, hasUnsyncedChanges,
};
