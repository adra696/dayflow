import { todayStr } from './utils.js';
import { curUser, sb } from './state.js';
import { syncEpoch } from './sync.js';
import { normalizePlan, workoutPctItem, isSessionActive, cardioStato } from './allenamenti-data.js';

// ── ALLENAMENTI: cache locale + sync Supabase ─────────────
// Tre tabelle proprie (supabase/sql/05-allenamenti.sql), niente coda condivisa con i giorni:
// - workout_plans    schede: salvataggio diretto per riga (upsert su id, id uuid creato qui), retry su
//                    online / apertura schermata / app visibile; cancellazioni in coda (planDeleted).
// - workout_sessions una per giorno: debounce WK_DEBOUNCE dopo ogni modifica, flush su app nascosta /
//                    pagehide / online; upsert su (user_id, data), niente id lato client.
// - cardio_logs      upsert su id (uuid creato qui: un retry non duplica) e delete diretti, con retry.
// Cache in localStorage legate all'utente ({ uid, … } come la coda di sync.js): una cache di un altro
// utente viene ignorata. Il remoto sostituisce la cache, tranne le righe locali "dirty" o toccate
// dopo l'inizio del caricamento (WK.touched/seq). Un solo upload in volo per riga (wkRun), con rerun
// se la riga cambia nel frattempo.
// Epoca di sessione: si usa syncEpoch di sync.js (alzata dal logout). Ogni operazione la cattura
// all'inizio e dopo ogni await esce senza toccare nulla se è cambiata.
// Tabelle assenti (SQL 05 non eseguito): WK.missing, un solo warning in console, tutto resta in locale
// (le righe restano dirty e partono alla prima sessione in cui le tabelle esistono).
const WK_LS = { plans: 'dayflow_wk_plans', sessions: 'dayflow_wk_sessions', cardio: 'dayflow_wk_cardio' };
const WK_REST_LS = 'dayflow_wk_rest'; // recupero in corso (gestito da allenamenti.js), cancellato al logout
// Preferenze del dispositivo (non sono dati dell'utente: restano dopo il logout, come focusMode)
const WK_PREF_LS = { restDefault: 'dayflow_wk_rest_default', sound: 'dayflow_wk_sound', wake: 'dayflow_wk_wakelock' };
const WK_DEBOUNCE = 1500;
const WK_LOAD_MIN_MS = 15000; // caricamenti non forzati: al massimo uno ogni 15 s

const WK = {
  uid: null,
  plans: [],               // schede normalizzate (normalizePlan + created_at/updated_at)
  planDirty: new Set(),    // id delle schede da salvare
  planDeleted: new Set(),  // id delle schede da cancellare sul server
  sessions: {},            // 'YYYY-MM-DD' → sessione
  sessDirty: new Map(),    // ds → seq dell'ultima modifica non ancora salvata
  sessDeleted: new Set(),  // ds delle sessioni da cancellare sul server ("Elimina allenamento", annulla spostamento)
  cardio: [],              // righe cardio_logs
  cardioAdd: new Set(),    // id da inserire (upsert)
  cardioDel: new Set(),    // id da cancellare
  touched: new Map(),      // 'p:id' | 's:ds' | 'c:id' → seq dell'ultima modifica locale
  seq: 0,
  inflight: new Map(),     // chiave riga → { p, again }
  debounce: null,
  missing: false,          // tabelle assenti: niente chiamate fino al prossimo login / "Riprova"
  warned: false,
  noStato: false,          // cardio_logs senza colonna stato (sql/07 non eseguito): i previsti restano in locale
  noSposta: false,         // workout_sessions senza spostata_a/spostata_da (sql/08 non eseguito): le righe spostate restano in locale
  loadedAt: 0,
  loading: null,
  sync: { status: 'idle', at: 0 } // ultimo esito: idle | syncing | ok | err | missing
};

// Dipendenze verso l'alto, registrate da app.js: onRemote(kinds) dopo un caricamento remoto che ha
// cambiato i dati (kinds ⊂ ['plans', 'sessions', 'cardio']), onStatus() a ogni cambio di stato sync,
// onUserReset() quando wkInitUser passa da un utente a un altro (stato della schermata, bozze, recupero).
let onRemote = null, onStatus = null, onUserReset = null;
function setWkSyncHooks(h) { ({ onRemote = null, onStatus = null, onUserReset = null } = h || {}); }

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function wkUuid() {
  try { if (crypto.randomUUID) return crypto.randomUUID(); } catch (e) { }
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// ── Preferenze ──
function wkPref(name) {
  let v = null;
  try { v = localStorage.getItem(WK_PREF_LS[name]); } catch (e) { }
  if (name === 'restDefault') { const n = parseInt(v, 10); return Number.isFinite(n) && n >= 0 && n <= 600 ? n : 90; }
  return v !== '0'; // sound, wake: accesi di default
}
function wkSetPref(name, v) {
  try { localStorage.setItem(WK_PREF_LS[name], name === 'restDefault' ? String(v) : (v ? '1' : '0')); } catch (e) { }
}

// ── Cache ──
function wkSaveCache(kind) {
  if (!WK.uid) return;
  try {
    if (!kind || kind === 'plans') localStorage.setItem(WK_LS.plans, JSON.stringify({ uid: WK.uid, plans: WK.plans, dirty: [...WK.planDirty], deleted: [...WK.planDeleted] }));
    if (!kind || kind === 'sessions') localStorage.setItem(WK_LS.sessions, JSON.stringify({ uid: WK.uid, sessions: WK.sessions, dirty: [...WK.sessDirty.keys()], deleted: [...WK.sessDeleted] }));
    if (!kind || kind === 'cardio') localStorage.setItem(WK_LS.cardio, JSON.stringify({ uid: WK.uid, items: WK.cardio, add: [...WK.cardioAdd], del: [...WK.cardioDel] }));
  } catch (e) { }
}
function readCache(key, uid) {
  try { const o = JSON.parse(localStorage.getItem(key) || 'null'); return o && o.uid === uid ? o : null; } catch (e) { return null; }
}
function wkClearMemory() {
  clearTimeout(WK.debounce); WK.debounce = null;
  WK.plans = []; WK.planDirty.clear(); WK.planDeleted.clear();
  WK.sessions = {}; WK.sessDirty.clear(); WK.sessDeleted.clear();
  WK.cardio = []; WK.cardioAdd.clear(); WK.cardioDel.clear();
  WK.touched.clear(); WK.inflight.clear();
  WK.loadedAt = 0; WK.loading = null; WK.missing = false; WK.warned = false; WK.noStato = false; WK.noSposta = false;
  WK.sync.status = 'idle'; WK.sync.at = 0;
}
// initApp, subito dopo load(): cache dell'utente (subito disponibili per apertura automatica e %)
// Da un altro utente ancora in memoria (login diverso senza logout): anche schermata, bozze e recupero a zero
// (hook onUserReset). Non da null: all'avvio il recupero in corso salvato in localStorage deve restare.
function wkInitUser(uid) {
  if (WK.uid !== uid) {
    const other = WK.uid !== null;
    wkClearMemory();
    if (other && onUserReset) { try { onUserReset(); } catch (e) { console.error('Allenamenti onUserReset', e); } }
  }
  WK.uid = uid;
  WK.missing = false; WK.noStato = false; WK.noSposta = false; // nuova sessione: tabelle e colonne potrebbero essere state create nel frattempo
  const p = readCache(WK_LS.plans, uid);
  if (p) {
    WK.plans = (Array.isArray(p.plans) ? p.plans : []).filter(x => x && x.id).map(rowToPlan);
    WK.planDirty = new Set((p.dirty || []).filter(id => WK.plans.some(x => x.id === id)));
    WK.planDeleted = new Set(p.deleted || []);
  }
  const s = readCache(WK_LS.sessions, uid);
  if (s && s.sessions && typeof s.sessions === 'object') {
    WK.sessions = {};
    for (const [ds, row] of Object.entries(s.sessions)) if (row && typeof row === 'object') WK.sessions[ds] = rowToSession(row, ds);
    WK.sessDirty = new Map((s.dirty || []).filter(ds => WK.sessions[ds]).map(ds => [ds, ++WK.seq]));
    WK.sessDeleted = new Set((s.deleted || []).filter(ds => typeof ds === 'string' && !WK.sessions[ds]));
  }
  const c = readCache(WK_LS.cardio, uid);
  if (c) {
    WK.cardio = (Array.isArray(c.items) ? c.items : []).filter(x => x && x.id);
    WK.cardioAdd = new Set(c.add || []);
    WK.cardioDel = new Set(c.del || []);
  }
}
// Logout (doLogout, sessione corrotta): l'epoca è già stata alzata da chi chiama; qui si svuota tutto.
// keepCache = uscita non chiesta (SIGNED_OUT da Supabase, es. sessione scaduta): memoria a zero ma le cache
// dayflow_wk_* (legate all'uid) restano, come i giorni in dayflow_v3, così le modifiche non ancora salvate
// ripartono al prossimo login dello stesso utente. Il recupero in corso si cancella comunque.
function wkLogoutData(keepCache = false) {
  wkClearMemory();
  WK.uid = null;
  try {
    if (!keepCache) Object.values(WK_LS).forEach(k => localStorage.removeItem(k));
    localStorage.removeItem(WK_REST_LS);
  } catch (e) { }
}

// ── Righe ──
function rowToPlan(r) {
  const p = normalizePlan(r);
  if (!p.id) p.id = wkUuid();
  return p;
}
function rowToSession(r, ds) {
  return {
    data: typeof r.data === 'string' ? r.data.slice(0, 10) : ds,
    scheda_id: r.scheda_id || null,
    scheda_nome: r.scheda_nome || '',
    inizio: r.inizio || null,
    fine: r.fine || null,
    riposo: !!r.riposo,
    nota: r.nota || '',
    esercizi: Array.isArray(r.esercizi) ? r.esercizi : [],
    updated_at: r.updated_at || null,
    spostata_a: typeof r.spostata_a === 'string' && r.spostata_a ? r.spostata_a.slice(0, 10) : null,
    spostata_da: typeof r.spostata_da === 'string' && r.spostata_da ? r.spostata_da.slice(0, 10) : null
  };
}
function planPayload(p) {
  const n = normalizePlan(p);
  delete n.user_id; delete n.created_at; delete n.updated_at; // gestiti dal database (default + trigger)
  n.id = p.id;
  return n;
}
// withSposta = false: server senza spostata_a/spostata_da (sql/08 non eseguito), solo per le righe non spostate
function sessionPayload(s, uid, withSposta = true) {
  const o = {
    user_id: uid, data: s.data,
    scheda_id: UUID_RE.test(String(s.scheda_id || '')) ? s.scheda_id : null,
    scheda_nome: s.scheda_nome || null,
    inizio: s.inizio || null, fine: s.fine || null, riposo: !!s.riposo,
    nota: s.nota || null,
    esercizi: Array.isArray(s.esercizi) ? s.esercizi : []
  };
  if (withSposta) { o.spostata_a = s.spostata_a || null; o.spostata_da = s.spostata_da || null; }
  return o;
}
const hasSposta = s => !!(s && (s.spostata_a || s.spostata_da));
// withStato = false: server senza la colonna stato (sql/07 non eseguito), solo per le righe 'fatto'
function cardioPayload(c, uid, withStato = true) {
  const o = { id: c.id, user_id: uid, data: c.data, tipo: c.tipo || null, min: c.min ?? null, km: c.km ?? null, kcal: c.kcal ?? null, nota: c.nota || null, fonte: c.fonte || 'app' };
  if (withStato) o.stato = cardioStato(c);
  return o;
}

// ── Stato della sync ──
function wkPending() { return WK.planDirty.size + WK.planDeleted.size + WK.sessDirty.size + WK.sessDeleted.size + WK.cardioAdd.size + WK.cardioDel.size; }
function wkReady() { return !!(curUser && sb && WK.uid && curUser.id === WK.uid && !WK.missing); }
function setStatus(st) { WK.sync.status = st; WK.sync.at = Date.now(); if (onStatus) onStatus(); }
// Tabelle o funzione accetta_scheda assenti (SQL 05 non eseguito): 42P01 / PGRST205 tabella, PGRST202 funzione rpc
function isMissingTable(err) {
  const code = String((err && err.code) || ''), msg = String((err && err.message) || '');
  return code === '42P01' || code === 'PGRST205' || code === 'PGRST202' || /relation .* does not exist|could not find the (table|function)/i.test(msg);
}
function wkNoteError(err) {
  if (isMissingTable(err)) {
    WK.missing = true;
    if (!WK.warned) {
      WK.warned = true;
      console.warn('Allenamenti: tabelle non trovate su Supabase (esegui supabase/sql/05-allenamenti.sql). I dati restano su questo dispositivo.');
    }
    setStatus('missing');
    return;
  }
  console.error('Allenamenti sync', err);
  setStatus('err');
}
// Colonna cardio_logs.stato assente (sql/07 non eseguito): 42703 (Postgres) / PGRST204 (PostgREST, schema cache)
function isMissingStato(err) { return isMissingCol(err, /stato/); }
// Colonne workout_sessions.spostata_a / spostata_da assenti (sql/08 non eseguito)
function isMissingSposta(err) { return isMissingCol(err, /spostata_/); }
function isMissingCol(err, re) {
  const code = String((err && err.code) || ''), msg = String((err && err.message) || '');
  return (code === '42703' || code === 'PGRST204' || /column .* does not exist|could not find the '.*' column/i.test(msg)) && re.test(msg);
}
// Toccata = modificata in locale o appena caricata sul server. Ogni upload riuscito tocca la sua riga: un
// caricamento partito prima (SELECT già in volo con la riga vecchia o senza la riga) non la sostituisce.
function wkTouch(key) { WK.touched.set(key, ++WK.seq); return WK.seq; }
const touchedAfter = (key, seq0) => (WK.touched.get(key) || 0) > seq0;

// Un solo upload per riga: una chiamata mentre la riga è in volo si aggancia e chiede un rerun
// (fatto solo se il giro in corso riesce: su errore restano le regole di retry).
function wkRun(key, fn) {
  const cur = WK.inflight.get(key);
  if (cur) { cur.again = true; return cur.p; }
  const epoch = syncEpoch;
  const st = { again: false, p: null };
  st.p = (async () => {
    let ok = false;
    try {
      do {
        st.again = false;
        ok = await fn(epoch);
        if (epoch !== syncEpoch) return false;
      } while (ok && st.again);
    } catch (e) { if (epoch === syncEpoch) wkNoteError(e); ok = false; }
    finally { if (WK.inflight.get(key) === st) WK.inflight.delete(key); }
    return ok;
  })();
  WK.inflight.set(key, st);
  return st.p;
}

// ── Schede ──
// Mette (o sostituisce) una scheda nella cache e la salva subito. plan già validata/normalizzata.
function wkPutPlan(plan) {
  const p = rowToPlan(plan);
  p.updated_at = new Date().toISOString(); // ordine locale (planForDay) finché il server non risponde
  const i = WK.plans.findIndex(x => x.id === p.id);
  if (i >= 0) { if (!p.created_at) p.created_at = WK.plans[i].created_at; WK.plans[i] = p; }
  else { if (!p.created_at) p.created_at = p.updated_at; WK.plans.push(p); }
  WK.planDeleted.delete(p.id);
  WK.planDirty.add(p.id); wkTouch('p:' + p.id);
  wkSaveCache('plans');
  wkPushPlan(p.id);
  return p;
}
function wkDeletePlan(id) {
  WK.plans = WK.plans.filter(p => p.id !== id);
  WK.planDirty.delete(id);
  WK.planDeleted.add(id); wkTouch('p:' + id);
  wkSaveCache('plans');
  wkPushPlan(id);
}
function wkPushPlan(id) {
  if (!wkReady()) return Promise.resolve(false);
  return wkRun('p:' + id, epoch => pushPlanOnce(id, epoch));
}
async function pushPlanOnce(id, epoch) {
  if (!wkReady() || epoch !== syncEpoch) return false;
  const seq = WK.touched.get('p:' + id) || 0;
  if (WK.planDeleted.has(id)) {
    setStatus('syncing');
    const { error } = await sb.from('workout_plans').delete().eq('id', id);
    if (epoch !== syncEpoch) return false;
    if (error) { wkNoteError(error); return false; }
    if ((WK.touched.get('p:' + id) || 0) === seq) WK.planDeleted.delete(id);
    wkTouch('p:' + id); // dopo il controllo su seq: un load già in volo non la fa ricomparire
    wkSaveCache('plans'); setStatus('ok');
    return true;
  }
  const p = WK.plans.find(x => x.id === id);
  if (!p) { WK.planDirty.delete(id); wkSaveCache('plans'); return true; }
  if (!WK.planDirty.has(id)) return true;
  setStatus('syncing');
  const { data, error } = await sb.from('workout_plans').upsert(planPayload(p), { onConflict: 'id' }).select().maybeSingle();
  if (epoch !== syncEpoch) return false;
  if (error) { wkNoteError(error); return false; }
  if ((WK.touched.get('p:' + id) || 0) === seq) {
    WK.planDirty.delete(id);
    const cur = WK.plans.find(x => x.id === id);
    if (cur && data) { if (data.created_at) cur.created_at = data.created_at; if (data.updated_at) cur.updated_at = data.updated_at; }
  }
  wkTouch('p:' + id); // dopo il controllo su seq: un load già in volo non riporta la versione vecchia
  wkSaveCache('plans'); setStatus('ok');
  return true;
}
// "Accetta" di una proposta: funzione SQL atomica accetta_scheda (la proposta diventa attiva, le attive
// che condividono un giorno diventano archiviate). Solo online; prima si salvano le schede in sospeso,
// altrimenti una versione locale "attiva" non ancora salvata riattiverebbe una scheda archiviata dal server.
// Ritorna { ok, error: 'offline' | 'pending' | 'server' }.
async function wkAcceptProposal(id) {
  if (!wkReady()) return { ok: false, error: 'offline' };
  const epoch = syncEpoch;
  await Promise.all([...WK.planDirty, ...WK.planDeleted].map(x => wkPushPlan(x)));
  if (epoch !== syncEpoch) return { ok: false, error: 'offline' };
  if (WK.planDirty.size || WK.planDeleted.size) return { ok: false, error: 'pending' };
  setStatus('syncing');
  const { data, error } = await sb.rpc('accetta_scheda', { p_id: id });
  if (epoch !== syncEpoch) return { ok: false, error: 'offline' };
  if (error) { wkNoteError(error); return { ok: false, error: 'server' }; }
  const row = Array.isArray(data) ? data[0] : data;
  const acc = WK.plans.find(p => p.id === id);
  const giorni = row && Array.isArray(row.giorni) ? row.giorni : acc ? acc.giorni : [];
  // specchio locale di quello che ha fatto il server, poi ricarico per sicurezza. Ogni scheda cambiata qui è
  // toccata: un load già in volo (SELECT partita prima della rpc) non la riporta 'proposta' / 'attiva'.
  const changed = [id];
  WK.plans = WK.plans.map(p => {
    if (p.id === id) return row ? rowToPlan(row) : Object.assign({}, p, { stato: 'attiva' });
    if (p.stato === 'attiva' && p.giorni.some(g => giorni.includes(g))) { changed.push(p.id); return Object.assign({}, p, { stato: 'archiviata' }); }
    return p;
  });
  changed.forEach(x => wkTouch('p:' + x));
  wkSaveCache('plans'); setStatus('ok');
  wkLoadAll(true);
  return { ok: true };
}

// ── Sessioni ──
// Da chiamare dopo ogni modifica della sessione del giorno ds (anche mutata sul posto)
function wkPutSession(ds, s) {
  s.data = ds;
  WK.sessions[ds] = s;
  // una cancellazione in coda per lo stesso giorno non serve più: l'upsert su (user_id, data) sostituisce tutta la
  // riga del server (se la delete è già in volo, wkRun la fa finire e poi rifà il giro con l'upsert)
  WK.sessDeleted.delete(ds);
  WK.sessDirty.set(ds, wkTouch('s:' + ds));
  wkSaveCache('sessions');
  clearTimeout(WK.debounce);
  WK.debounce = setTimeout(() => { WK.debounce = null; wkFlushSessions(); }, WK_DEBOUNCE);
}
// "Elimina allenamento" / annulla spostamento: la riga del giorno sparisce subito in locale e la delete va in coda
// (sessDeleted, persistita nella cache come planDeleted). Una nuova sessione sullo stesso giorno (wkPutSession)
// toglie la delete dalla coda; un load non la fa ricomparire (filtro su sessDeleted + wkTouch).
function wkDeleteSession(ds) {
  if (typeof ds !== 'string' || !ds) return Promise.resolve(false);
  delete WK.sessions[ds];
  WK.sessDirty.delete(ds);
  WK.sessDeleted.add(ds); wkTouch('s:' + ds);
  wkSaveCache('sessions');
  if (!wkReady()) return Promise.resolve(false);
  return wkRun('s:' + ds, epoch => pushSessionOnce(ds, epoch));
}
function wkFlushSessions() {
  clearTimeout(WK.debounce); WK.debounce = null;
  if (!wkReady()) return Promise.resolve(!WK.sessDirty.size && !WK.sessDeleted.size);
  const days = new Set([...WK.sessDirty.keys(), ...WK.sessDeleted]);
  return Promise.all([...days].map(ds => wkRun('s:' + ds, epoch => pushSessionOnce(ds, epoch))))
    .then(r => r.every(Boolean));
}
async function pushSessionOnce(ds, epoch) {
  if (!wkReady() || epoch !== syncEpoch) return false;
  if (WK.sessDeleted.has(ds)) {
    const seq = WK.touched.get('s:' + ds) || 0;
    setStatus('syncing');
    const { error } = await sb.from('workout_sessions').delete().eq('user_id', WK.uid).eq('data', ds);
    if (epoch !== syncEpoch) return false;
    if (error) { wkNoteError(error); return false; }
    if ((WK.touched.get('s:' + ds) || 0) === seq) WK.sessDeleted.delete(ds);
    wkTouch('s:' + ds); // dopo il controllo su seq: un load già in volo non la fa ricomparire
    wkSaveCache('sessions'); setStatus('ok');
    return true; // ricreata mentre la delete era in volo: wkRun rifà il giro (again) con l'upsert
  }
  const s = WK.sessions[ds];
  if (!s) { WK.sessDirty.delete(ds); wkSaveCache('sessions'); return true; }
  if (!WK.sessDirty.has(ds)) return true;
  // Senza sql/08 (WK.noSposta) le righe con uno spostamento restano in locale e "da salvare" fino a "Riprova ora" o
  // al prossimo login; le altre partono senza le due colonne.
  if (WK.noSposta && hasSposta(s)) return false;
  const gen = WK.sessDirty.get(ds);
  setStatus('syncing');
  const up = p => sb.from('workout_sessions').upsert(p, { onConflict: 'user_id,data' }).select('updated_at').maybeSingle();
  let { data, error } = await up(sessionPayload(s, WK.uid, !WK.noSposta));
  if (epoch !== syncEpoch) return false;
  if (error && isMissingSposta(error)) {
    if (!WK.noSposta) console.warn('Allenamenti: colonne workout_sessions.spostata_a/spostata_da assenti (esegui supabase/sql/08-sposta-allenamenti.sql). Gli spostamenti restano su questo dispositivo.');
    WK.noSposta = true;
    if (hasSposta(s)) { setStatus('ok'); return false; }
    ({ data, error } = await up(sessionPayload(s, WK.uid, false)));
    if (epoch !== syncEpoch) return false;
  }
  if (error) { wkNoteError(error); return false; }
  if (WK.sessDirty.get(ds) === gen) WK.sessDirty.delete(ds);
  wkTouch('s:' + ds); // un load già in volo non sostituisce la sessione con quella vecchia (o assente)
  if (data && data.updated_at && WK.sessions[ds] === s) s.updated_at = data.updated_at;
  wkSaveCache('sessions'); setStatus('ok');
  return true;
}

// ── Cardio ──
function wkAddCardio(row) {
  const c = Object.assign({ id: wkUuid(), fonte: 'app', created_at: new Date().toISOString() }, row);
  WK.cardio.push(c);
  WK.cardioAdd.add(c.id); wkTouch('c:' + c.id);
  wkSaveCache('cardio');
  wkPushCardio(c.id);
  return c;
}
// Modifica di una riga cardio esistente (es. previsto → fatto con i valori reali): stessa riga, upsert su id.
function wkUpdateCardio(id, patch) {
  const i = WK.cardio.findIndex(c => c.id === id);
  if (i < 0 || WK.cardioDel.has(id)) return null;
  const c = Object.assign({}, WK.cardio[i], patch, { id });
  WK.cardio[i] = c;
  WK.cardioAdd.add(id); wkTouch('c:' + id);
  wkSaveCache('cardio');
  wkPushCardio(id);
  return c;
}
function wkDelCardio(id) {
  WK.cardio = WK.cardio.filter(c => c.id !== id);
  wkTouch('c:' + id);
  // mai arrivato al server e nessun upload in volo: basta dimenticarlo
  if (WK.cardioAdd.has(id) && !WK.inflight.has('c:' + id)) WK.cardioAdd.delete(id);
  else WK.cardioDel.add(id);
  wkSaveCache('cardio');
  if (WK.cardioDel.has(id)) wkPushCardio(id);
}
function wkPushCardio(id) {
  if (!wkReady()) return Promise.resolve(false);
  return wkRun('c:' + id, epoch => pushCardioOnce(id, epoch));
}
// Senza la colonna stato sul server (WK.noStato, scoperto dal primo upsert che fallisce su stato): le righe 'fatto'
// partono senza stato, le 'previsto' restano in locale (in cardioAdd, quindi "da salvare") fino a "Riprova ora" o
// al prossimo login dopo aver eseguito sql/07.
async function pushCardioOnce(id, epoch) {
  if (!wkReady() || epoch !== syncEpoch) return false;
  if (!WK.cardioDel.has(id) && WK.cardioAdd.has(id) && WK.noStato) {
    const c0 = WK.cardio.find(x => x.id === id);
    if (c0 && cardioStato(c0) === 'previsto') return false;
  }
  setStatus('syncing');
  if (WK.cardioDel.has(id)) {
    const { error } = await sb.from('cardio_logs').delete().eq('id', id);
    if (epoch !== syncEpoch) return false;
    if (error) { wkNoteError(error); return false; }
    WK.cardioDel.delete(id); WK.cardioAdd.delete(id);
    wkTouch('c:' + id); // un load già in volo non fa ricomparire la riga cancellata
  } else if (WK.cardioAdd.has(id)) {
    const c = WK.cardio.find(x => x.id === id);
    if (!c) { WK.cardioAdd.delete(id); wkSaveCache('cardio'); return true; }
    const seq = WK.touched.get('c:' + id) || 0;
    let { error } = await sb.from('cardio_logs').upsert(cardioPayload(c, WK.uid, !WK.noStato), { onConflict: 'id' });
    if (epoch !== syncEpoch) return false;
    if (error && isMissingStato(error)) {
      WK.noStato = true;
      console.warn('Allenamenti: colonna cardio_logs.stato assente (esegui supabase/sql/07-coach-poteri.sql). Il cardio previsto resta su questo dispositivo.');
      if (cardioStato(c) === 'previsto') { setStatus('ok'); return false; }
      ({ error } = await sb.from('cardio_logs').upsert(cardioPayload(c, WK.uid, false), { onConflict: 'id' }));
      if (epoch !== syncEpoch) return false;
    }
    if (error) { wkNoteError(error); return false; }
    // modificata di nuovo mentre l'upsert era in volo (es. previsto → fatto): resta da salvare, wkRun rifà il giro
    if ((WK.touched.get('c:' + id) || 0) === seq) WK.cardioAdd.delete(id);
    wkTouch('c:' + id); // un load già in volo non toglie la riga appena inserita
  }
  wkSaveCache('cardio'); setStatus('ok');
  return true;
}

// ── Flush e retry ──
// Prova a caricare tutto quello che è in sospeso. true solo se alla fine non resta nulla (timeout = false).
async function wkFlushAll(timeoutMs = 10000) {
  if (!WK.uid) return true;
  if (!wkReady()) return wkPending() === 0;
  const epoch = syncEpoch;
  const run = (async () => {
    const jobs = [wkFlushSessions()];
    [...WK.planDirty, ...WK.planDeleted].forEach(id => jobs.push(wkPushPlan(id)));
    [...WK.cardioAdd, ...WK.cardioDel].forEach(id => jobs.push(wkPushCardio(id)));
    await Promise.all(jobs);
    while (epoch === syncEpoch && WK.inflight.size) await Promise.all([...WK.inflight.values()].map(x => x.p));
    return epoch === syncEpoch && wkPending() === 0;
  })();
  let t;
  const timeout = new Promise(res => { t = setTimeout(() => res(false), timeoutMs); });
  try { return await Promise.race([run, timeout]); } catch (e) { return false; } finally { clearTimeout(t); }
}

// ── Caricamenti ──
// Schede, sessioni e cardio in parallelo. force=false: al massimo uno ogni WK_LOAD_MIN_MS.
// Chiama onRemote(kinds) con i tipi cambiati. Ritorna la promise del caricamento.
function wkLoadAll(force = false) {
  if (!wkReady()) return Promise.resolve([]);
  if (WK.loading) return WK.loading;
  if (!force && Date.now() - WK.loadedAt < WK_LOAD_MIN_MS) return Promise.resolve([]);
  const epoch = syncEpoch, uid = WK.uid, seq0 = WK.seq;
  const p = (async () => {
    const kinds = [];
    try {
      const [pr, sr, cr] = await Promise.all([
        sb.from('workout_plans').select('*').eq('user_id', uid).order('created_at', { ascending: true }),
        sb.from('workout_sessions').select('*').eq('user_id', uid).order('data', { ascending: false }),
        sb.from('cardio_logs').select('*').eq('user_id', uid).order('data', { ascending: false })
      ]);
      if (epoch !== syncEpoch || WK.uid !== uid) return [];
      const err = (pr && pr.error) || (sr && sr.error) || (cr && cr.error);
      if (pr && !pr.error && mergePlans(pr.data || [], seq0)) kinds.push('plans');
      if (sr && !sr.error && mergeSessions(sr.data || [], seq0)) kinds.push('sessions');
      if (cr && !cr.error && mergeCardio(cr.data || [], seq0)) kinds.push('cardio');
      if (err) wkNoteError(err);
      else { WK.loadedAt = Date.now(); setStatus(wkPending() ? 'syncing' : 'ok'); }
      if (kinds.length) {
        wkSaveCache();
        if (onRemote) { try { onRemote(kinds); } catch (e) { console.error('Allenamenti onRemote', e); } }
      }
      return kinds;
    } catch (e) {
      if (epoch === syncEpoch) wkNoteError(e);
      return [];
    } finally { if (WK.loading === p) WK.loading = null; }
  })();
  WK.loading = p;
  return p;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sortedEntries = o => Object.keys(o).sort().map(k => [k, o[k]]);
function mergePlans(rows, seq0) {
  const keep = WK.plans.filter(p => WK.planDirty.has(p.id) || touchedAfter('p:' + p.id, seq0));
  const keepIds = new Set(keep.map(p => p.id));
  const next = rows.map(rowToPlan)
    .filter(p => !keepIds.has(p.id) && !WK.planDeleted.has(p.id) && !touchedAfter('p:' + p.id, seq0))
    .concat(keep);
  if (same(next, WK.plans)) return false;
  WK.plans = next;
  return true;
}
function mergeSessions(rows, seq0) {
  const next = {};
  for (const r of rows) {
    const ds = typeof r.data === 'string' ? r.data.slice(0, 10) : null;
    // cancellata in locale (in coda, o cancellata sul server mentre la SELECT era in volo): non torna
    if (ds && !WK.sessDeleted.has(ds) && !(touchedAfter('s:' + ds, seq0) && !WK.sessions[ds])) next[ds] = rowToSession(r, ds);
  }
  for (const [ds, s] of Object.entries(WK.sessions)) {
    if (WK.sessDirty.has(ds) || touchedAfter('s:' + ds, seq0)) next[ds] = s;
  }
  if (same(sortedEntries(next), sortedEntries(WK.sessions))) return false;
  WK.sessions = next;
  return true;
}
function mergeCardio(rows, seq0) {
  const local = WK.cardio.filter(c => WK.cardioAdd.has(c.id) || touchedAfter('c:' + c.id, seq0));
  const localIds = new Set(local.map(c => c.id));
  const next = rows.filter(r => r && r.id && !localIds.has(r.id) && !WK.cardioDel.has(r.id) && !touchedAfter('c:' + r.id, seq0))
    .map(r => ({ id: r.id, data: String(r.data || '').slice(0, 10), tipo: r.tipo || '', min: r.min ?? null, km: r.km == null ? null : Number(r.km), kcal: r.kcal ?? null, nota: r.nota || '', fonte: r.fonte || 'app', stato: cardioStato(r), created_at: r.created_at || null }))
    .concat(local);
  if (same(next, WK.cardio)) return false;
  WK.cardio = next;
  return true;
}
// "Riprova" dalle Impostazioni: tabelle magari create nel frattempo
function wkRetryNow() {
  WK.missing = false; WK.noStato = false; WK.noSposta = false;
  return wkFlushAll(15000).then(ok => wkLoadAll(true).then(() => ok && !WK.missing));
}

// ── Letture per le altre schermate ──
// Voce "allenamento" di calcPct (hook di state.js): { total, done }; senza utente nessuna voce.
function wkPctFor(ds) {
  if (!WK.uid) return null;
  return workoutPctItem(ds, todayStr(), WK.sessions[ds] || null, WK.plans);
}
function wkTodayActive() { return !!WK.uid && isSessionActive(WK.sessions[todayStr()] || null); }
function wkProposals() { return WK.plans.filter(p => p.stato === 'proposta'); }
function wkActivePlans() { return WK.plans.filter(p => p.stato === 'attiva'); }

// ── Listener (registrati da initWorkoutSync, chiamata una volta da app.js) ──
// online → retry; app nascosta / pagehide → cache + upload subito delle sessioni in debounce;
// app visibile → retry e ricaricamento (con il limite di WK_LOAD_MIN_MS).
let syncInited = false;
function initWorkoutSync() {
  if (syncInited) return;
  syncInited = true;
  window.addEventListener('online', () => { if (wkReady()) { wkFlushAll(15000); wkLoadAll(false); } });
  document.addEventListener('visibilitychange', () => {
    if (!WK.uid) return;
    if (document.visibilityState === 'visible') { if (wkReady()) { wkFlushAll(15000); wkLoadAll(false); } }
    else { wkSaveCache(); if (WK.debounce || WK.sessDirty.size) wkFlushSessions(); }
  });
  window.addEventListener('pagehide', () => { if (WK.uid) { wkSaveCache(); if (WK.debounce) wkFlushSessions(); } });
}

export {
  WK, WK_REST_LS, esc, wkUuid, setWkSyncHooks, initWorkoutSync,
  wkPref, wkSetPref, wkInitUser, wkLogoutData, wkSaveCache, wkPending, wkReady,
  wkPutPlan, wkDeletePlan, wkAcceptProposal, wkPutSession, wkDeleteSession, wkFlushSessions, wkAddCardio, wkUpdateCardio, wkDelCardio,
  wkFlushAll, wkLoadAll, wkRetryNow, wkPctFor, wkTodayActive, wkProposals, wkActivePlans
};
