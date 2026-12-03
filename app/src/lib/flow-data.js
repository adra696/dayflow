// Strato dati dell'agente Flow (screens/Flow.svelte). Per ora usa il backend del Coach: Edge Function generate-feed
// mode 'coach' (risposta { testo, azioni, messaggi, model }) e le tabelle coach_messages / coach_notes.
// Logica ricopiata da js/coach.js (che tocca il DOM e non si può importare); le funzioni pure vengono da
// @legacy/coach-data.js. Mai importare qui js/coach.js, discover-*.js, app.js.
//
// ── API ────────────────────────────────────────────────────────────────────────────────────────────────
// Store:
//   flow   { uid, msgs, pending: { testo } | null, sending, error, off, loadErr }
//          msgs = righe normalizzate (normalizeMessage: { id|null, ruolo 'utente'|'coach', testo, azioni, created_at });
//          error = { key, params, msg, tech, retry, text } (key = chiave i18n o null → msg, testo tecnico della
//          vecchia app per i casi di configurazione); off = SQL del Coach mancante (503 dayflow-coach-off o tabella
//          assente); loadErr = cronologia non letta (si vede la cache).
// Utente: segue da solo lo store session di data.js (accesso, uscita, cambio utente → contatore di generazione,
//   risposte e letture vecchie scartate). flowInitUser(uid) resta esportata per i test.
// flowShow()                 schermata aperta: cronologia dal cloud (al più ogni 5 s) → Promise<bool cambiata>
// loadHistory(force)         ultime 50 righe di coach_messages + cache dayflow_coach_msgs { uid, msgs } (stessa della
//                            vecchia app) con mergeHistory
// sendFlow(text, { timeoutMs }) → Promise<{ ok, reason? }>  reason: 'empty'|'busy'|'out'|'tooLong'|'error'|'stale'
//                            bolla ottimistica (pending), prima wkFlushAll(5000) se il modulo allenamenti è acceso,
//                            poi la funzione (timeout 150 s); azioni su allenamenti → wkLoadAll(true)
// retryText(input)           testo da rinviare con "Riprova" (campo se pieno, altrimenti quello dell'errore)
// clearFlowError()
// clearFlowChat()            → Promise<{ ok, error?: 'off'|'err'|'out' }> delete con filtro user_id (la conferma la fa la UI)
// flowModel(), setFlowModel(v)   dayflow_coach_model (vuoto = modello di Discover se salvato, altrimenti quello del server)
// flowError(err, { online }) errore di rete/HTTP → { key, params, msg, tech, retry }
// actionCard(a, today, { allenamenti }) azione normalizzata → modello della card (vedi sotto)
import { writable } from 'svelte/store';
import { sb, SUPA_URL, SUPA_KEY } from '@legacy/state.js';
import { WK, wkFlushAll, wkLoadAll } from '@legacy/allenamenti-sync.js';
import {
  COACH_TEXT_MAX, COACH_MSGS_MAX, normalizeMessage, mergeHistory, appendMessages, isWorkoutAction,
  coachErrorMessage, coachModelValue,
} from '@legacy/coach-data.js';
import { session } from './data.js';
import { isOn } from './features.js';

const FLOW_FN_PATH = '/functions/v1/generate-feed';
const MSGS_LS = 'dayflow_coach_msgs';     // condivisa con la vecchia app (js/coach.js), stesso formato
const MODEL_LS = 'dayflow_coach_model';
const DISCOVER_MODEL_LS = 'dayflow_gemini_model';
const FLOW_TIMEOUT_MS = 150000;           // il server si ferma prima: oltre è la rete
const FLOW_FLUSH_MS = 5000;               // upload delle modifiche di Allenamenti prima dell'invio (non blocca)
const FLOW_LOAD_MIN_MS = 5000;

const blank = () => ({ uid: null, msgs: [], pending: null, sending: false, error: null, off: false, loadErr: false });
let st = blank();
const flow = writable(st);
function patch(p) { st = { ...st, ...p }; flow.set(st); }

// stato interno (non visibile alla UI)
const F = {
  gen: 0,            // alzato da uscita / cambio utente / svuota: risposte e letture vecchie scartate
  recv: new Map(),   // id → seq delle righe arrivate da un invio (keepIds di mergeHistory)
  seq: 0,
  abort: null,
  loading: null,
  loadedAt: 0,
};

const isMissing = err => {
  const code = String((err && err.code) || ''), msg = String((err && err.message) || '');
  return code === '42P01' || code === 'PGRST205' || /relation .* does not exist|could not find the table/i.test(msg);
};
const online = () => !globalThis.navigator || navigator.onLine !== false;

// ── Utente e cache ──
function readCache(uid) {
  try {
    const o = JSON.parse(localStorage.getItem(MSGS_LS) || 'null');
    return o && o.uid === uid && Array.isArray(o.msgs) ? o.msgs : null;
  } catch { return null; }
}
function saveCache() {
  if (!st.uid) return;
  try { localStorage.setItem(MSGS_LS, JSON.stringify({ uid: st.uid, msgs: st.msgs.slice(-COACH_MSGS_MAX) })); } catch { /* pieno */ }
}
function resetInternal() {
  if (F.abort) { try { F.abort.abort(); } catch { /* ignorato */ } }
  F.gen++;
  F.recv.clear(); F.seq = 0; F.abort = null; F.loading = null; F.loadedAt = 0;
}
function flowInitUser(uid) {
  uid = uid || null;
  if (st.uid === uid) return;
  resetInternal();
  const c = uid ? readCache(uid) : null;
  st = { ...blank(), uid, msgs: c ? mergeHistory([], c) : [] };
  flow.set(st);
}
// segue l'accesso/uscita di data.js (la cache dayflow_coach_msgs la toglie già logout())
session.subscribe(s => flowInitUser(s && s.status === 'in' && s.user ? s.user.id : null));

// ── Modello ──
function flowModelStored() { try { return coachModelValue(localStorage.getItem(MODEL_LS)); } catch { return ''; } }
function flowModel() {
  const m = flowModelStored();
  if (m) return m;
  try { return coachModelValue(localStorage.getItem(DISCOVER_MODEL_LS)); } catch { return ''; }
}
function setFlowModel(v) {
  const m = coachModelValue(v);
  try { if (m) localStorage.setItem(MODEL_LS, m); else localStorage.removeItem(MODEL_LS); } catch { /* ignorato */ }
  return m;
}

// ── Chiamata alla funzione (stesso formato di feedFnFetch in js/discover-state.js) ──
async function flowFetch(payload, signal) {
  let token = '';
  try { const { data } = await sb.auth.getSession(); token = data?.session?.access_token || ''; } catch { /* nessuna sessione */ }
  if (!token) throw Object.assign(new Error('auth'), { code: 'http', status: 401, detail: 'dayflow-auth' });
  try {
    return await fetch(SUPA_URL + FLOW_FN_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, apikey: SUPA_KEY },
      body: JSON.stringify(payload), signal,
    });
  } catch {
    throw signal && signal.aborted ? Object.assign(new Error('abort'), { code: 'abort' }) : Object.assign(new Error('network'), { code: 'network' });
  }
}
async function httpError(res) {
  const err = Object.assign(new Error('http ' + res.status), { code: 'http', status: res.status });
  try {
    const j = await res.json();
    err.detail = j?.error?.message || (Array.isArray(j?.errors) ? j.errors.join('; ') : '') || (typeof j?.error === 'string' ? j.error : '');
  } catch { /* corpo non JSON */ }
  return err;
}

// Errore → testo: i casi comuni hanno una chiave i18n; quelli di configurazione del server (chiave Gemini, funzione
// non pubblicata, modello…) restano il testo di coachErrorMessage (italiano, tecnico, raro).
function flowError(err, { online: on = true } = {}) {
  const e = err || {};
  const base = coachErrorMessage(e, { online: on });
  const status = Number(e.status) || 0;
  const out = (key, params) => ({ key, params, msg: base.msg, tech: base.tech, retry: base.retry });
  if (e.detail === 'dayflow-coach-off') return out('flow.err.off');
  if (e.detail === 'dayflow-rate') return out('flow.err.rate');
  if (e.detail === 'dayflow-auth') return out('flow.err.auth');
  if (on === false) return out('flow.err.offline');
  if (e.code === 'timeout') return out('flow.err.timeout');
  if (e.code === 'network') return out('flow.err.network');
  if (status === 429 && base.retry && /troppe richieste/.test(base.msg)) return out('flow.err.busy');
  if (status >= 500 && /^Errore del server/.test(base.msg)) return out('flow.err.server', { status: String(status) });
  if (/^Qualcosa è andato storto/.test(base.msg)) return out('flow.err.generic');
  return { key: null, params: undefined, msg: base.msg, tech: base.tech, retry: base.retry };
}

// ── Cronologia ──
function loadHistory(force = false) {
  if (!sb || !st.uid) return Promise.resolve(false);
  if (F.loading) return F.loading;
  if (!force && Date.now() - F.loadedAt < FLOW_LOAD_MIN_MS) return Promise.resolve(false);
  const gen = F.gen, uid = st.uid, seq0 = F.seq;
  const p = (async () => {
    let r;
    try {
      r = await sb.from('coach_messages').select('id, ruolo, testo, azioni, created_at').eq('user_id', uid)
        .order('created_at', { ascending: false }).limit(COACH_MSGS_MAX);
    } catch (e) { r = { error: e }; }
    if (gen !== F.gen || st.uid !== uid) return false;
    if (r && r.error) {
      if (isMissing(r.error)) patch({ off: true });
      else { console.warn('Flow: cronologia non caricata', r.error); patch({ loadErr: true }); }
      return false;
    }
    F.loadedAt = Date.now();
    const keep = new Set([...F.recv].filter(([, s]) => s > seq0).map(([id]) => id));
    patch({ off: false, loadErr: false, msgs: mergeHistory(st.msgs, (r.data || []).slice().reverse(), { keepIds: keep }) });
    saveCache();
    return true;
  })().finally(() => { if (F.loading === p) F.loading = null; });
  F.loading = p;
  return p;
}
function flowShow() { return loadHistory(false); }

// ── Invio ──
async function sendFlow(raw, { timeoutMs = FLOW_TIMEOUT_MS } = {}) {
  const text = String(raw || '').trim();
  if (!text) return { ok: false, reason: 'empty' };
  if (!st.uid) return { ok: false, reason: 'out' };
  if (st.sending) return { ok: false, reason: 'busy' };
  if (text.length > COACH_TEXT_MAX) return { ok: false, reason: 'tooLong', max: COACH_TEXT_MAX };
  if (!online()) {
    patch({ error: { ...flowError({ code: 'network' }, { online: false }), text } });
    return { ok: false, reason: 'error' };
  }
  const gen = F.gen;
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, timeoutMs);
  F.abort = ctrl;
  patch({ sending: true, pending: { testo: text }, error: null });
  let azioni = [];
  try {
    // prima le modifiche di Allenamenti in sospeso: un upload successivo non sovrascrive quello che scrive il server
    if (isOn('allenamenti') && WK.uid) { try { await wkFlushAll(FLOW_FLUSH_MS); } catch { /* si invia comunque */ } }
    if (gen !== F.gen) return { ok: false, reason: 'stale' };
    const model = flowModel();
    const res = await flowFetch({ mode: 'coach', text, ...(model ? { model } : {}) }, ctrl.signal);
    if (!res.ok) throw await httpError(res);
    const j = await res.json().catch(() => null);
    if (gen !== F.gen) return { ok: false, reason: 'stale' };
    if (!j || typeof j.testo !== 'string') {
      // funzione non ripubblicata: il mode 'coach' non esiste e il server ha eseguito 'more' (notizie)
      const old = j && typeof j === 'object' && ('inserted' in j || 'ok' in j || 'started' in j);
      throw Object.assign(new Error('bad'), { code: 'http', status: 200, detail: old ? 'dayflow-fn-old' : 'risposta senza testo: ' + JSON.stringify(j).slice(0, 150) });
    }
    let rows = (Array.isArray(j.messaggi) ? j.messaggi : []).map(normalizeMessage).filter(Boolean);
    if (!rows.some(m => m.ruolo === 'coach')) {
      const now = new Date().toISOString();
      rows = [
        { id: null, ruolo: 'utente', testo: text, azioni: [], created_at: now },
        { id: null, ruolo: 'coach', testo: j.testo, azioni: j.azioni, created_at: now },
      ].map(normalizeMessage);
    }
    F.seq++;
    rows.forEach(m => { if (m.id) F.recv.set(m.id, F.seq); });
    patch({ msgs: appendMessages(st.msgs, rows), off: false, sending: false, pending: null });
    saveCache();
    azioni = rows.filter(m => m.ruolo === 'coach').flatMap(m => m.azioni);
  } catch (e) {
    if (gen !== F.gen) return { ok: false, reason: 'stale' };
    const err = timedOut ? { code: 'timeout' } : e;
    console.warn('Flow: invio fallito', err && { code: err.code, status: err.status, detail: err.detail });
    patch({
      sending: false, pending: null,
      off: st.off || (err && err.detail === 'dayflow-coach-off'),
      error: { ...flowError(err, { online: online() }), text },
    });
    return { ok: false, reason: 'error' };
  } finally {
    clearTimeout(timer);
    if (F.abort === ctrl) F.abort = null;
  }
  afterActions(azioni);
  return { ok: true };
}
// azioni su Allenamenti → ricarica forzata delle tre tabelle dopo un caricamento in volo (Schede, giornata, %)
function afterActions(azioni) {
  if (!azioni.some(isWorkoutAction) || !isOn('allenamenti') || !WK.uid) return null;
  return Promise.resolve(WK.loading).catch(() => { }).then(() => wkLoadAll(true));
}
function retryText(input) {
  const v = String(input || '').trim();
  return v || (st.error && st.error.text) || '';
}
function clearFlowError() { if (st.error) patch({ error: null }); }

// ── Svuota (Nuova conversazione) ──
async function clearFlowChat() {
  if (!sb || !st.uid) return { ok: false, error: 'out' };
  if (st.sending) return { ok: false, error: 'err' };
  const uid = st.uid;
  let r;
  try { r = await sb.from('coach_messages').delete().eq('user_id', uid); } catch (e) { r = { error: e }; }
  if (st.uid !== uid) return { ok: false, error: 'out' };
  if (r && r.error) {
    if (isMissing(r.error)) { patch({ off: true }); return { ok: false, error: 'off' }; }
    return { ok: false, error: 'err' };
  }
  F.gen++;            // una lettura in volo non riporta i messaggi cancellati
  F.loading = null; F.recv.clear(); F.loadedAt = Date.now();
  patch({ msgs: [], error: null });
  saveCache();
  return { ok: true };
}

// ── Azione → card ──
// { kind: 'date'|'move'|'plan'|'note', kicker (chiave i18n), title ('' → titleKey), titleKey, ds?, from?, to?,
//   foot (chiave i18n), href (o null: modulo allenamenti spento) }
// Contratto con Allenamento: #/allenamento?d=YYYY-MM-DD apre il giorno, #/allenamento?vista=schede le Schede.
function actionCard(a, today, { allenamenti = isOn('allenamenti') } = {}) {
  if (!a) return null;
  const dayHref = ds => (allenamenti ? '#/allenamento?d=' + ds : null);
  const schedeHref = allenamenti ? '#/allenamento?vista=schede' : null;
  const title = a.titolo || '';
  if (a.tipo === 'proposta') return { kind: 'plan', kicker: 'flow.card.kProposta', title, titleKey: 'flow.card.tScheda', foot: 'flow.card.fProposta', href: schedeHref };
  if (a.tipo === 'scheda') {
    const arch = a.op === 'archiviata';
    return { kind: 'plan', kicker: arch ? 'flow.card.kSchedaArch' : 'flow.card.kSchedaMod', title, titleKey: 'flow.card.tScheda', foot: 'flow.card.fScheda', href: schedeHref };
  }
  if (a.tipo === 'nota') {
    const op = ['salvata', 'aggiornata', 'archiviata'].includes(a.op) ? a.op : 'salvata';
    return { kind: 'note', kicker: 'flow.card.kNota.' + op, title, titleKey: 'flow.card.tNota', foot: 'flow.card.fNota', href: '#/impostazioni' };
  }
  if (a.tipo === 'spostamento') {
    if (a.da && a.a) return { kind: 'move', kicker: 'flow.card.kMove', title, titleKey: 'flow.card.tAllenamento', from: a.da, to: a.a, ds: a.a, foot: 'flow.card.fMove', href: dayHref(a.a) };
    const ds = a.a || a.da || today;
    return { kind: 'date', kicker: 'flow.card.kMove', title, titleKey: 'flow.card.tAllenamento', ds, foot: 'flow.card.fMove', href: dayHref(ds) };
  }
  if (a.tipo === 'allenamento') {
    const del = a.op === 'eliminato', ds = a.data || today;
    return { kind: 'date', kicker: del ? 'flow.card.kAllenamentoDel' : 'flow.card.kAllenamento', title, titleKey: 'flow.card.tAllenamento', ds, foot: del ? 'flow.card.fAllenamentoDel' : 'flow.card.fAllenamento', href: dayHref(ds) };
  }
  if (a.tipo === 'cardio') {
    const prev = a.op === 'previsto', ds = a.data || today;
    return { kind: 'date', kicker: prev ? 'flow.card.kCardioPrev' : 'flow.card.kCardio', title, titleKey: 'flow.card.tCardio', ds, foot: prev ? 'flow.card.fCardioPrev' : 'flow.card.fCardio', href: dayHref(ds) };
  }
  return null;
}

export {
  flow, flowInitUser, flowShow, loadHistory, sendFlow, retryText, clearFlowError, clearFlowChat,
  flowModel, setFlowModel, flowFetch, flowError, actionCard, afterActions,
  MSGS_LS, MODEL_LS, FLOW_TIMEOUT_MS, COACH_TEXT_MAX,
};
