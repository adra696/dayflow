// Strato dati dell'agente Flow (screens/Flow.svelte). Edge Function flow (supabase/functions/flow; risposta { testo, azioni,
// messaggi, model }, stesse tabelle del Coach: coach_messages con la colonna conversazione dello SQL 09, coach_notes).
// Le azioni sulle giornate (impegno, compito, abitudine, allenamento_sposta) le applica il client con lib/flow-actions.js.
// Logica ricopiata da js/coach.js (che tocca il DOM e non si può importare); le funzioni pure vengono da
// @legacy/coach-data.js. Mai importare qui js/coach.js, discover-*.js, app.js.
//
// ── API ────────────────────────────────────────────────────────────────────────────────────────────────
// Store:
//   flow   { uid, msgs, pending: { testo } | null, sending, error, off, loadErr, conv, convOff, inline, live }
//          msgs = righe normalizzate (normalizeMessage: { id|null, ruolo 'utente'|'coach', testo, azioni, created_at });
//          error = { key, params, msg, tech, retry, text } (key = chiave i18n o null → msg, testo tecnico della
//          vecchia app per i casi di configurazione); off = SQL del Coach mancante (503 dayflow-coach-off o tabella
//          assente); loadErr = cronologia non letta (si vede la cache); conv = id della conversazione attiva (null = quella
//          di prima, righe senza conversazione); convOff = SQL 09 mancante (niente filtro, niente "+"); inline = { key,
//          params } messaggio sotto il campo (al posto dei toast); live = { [idAzione]: { undo|null, result, results?,
//          undone? } } solo in memoria (Annulla delle azioni applicate in questa sessione).
// Utente: segue da solo lo store session di data.js (accesso, uscita, cambio utente → contatore di generazione,
//   risposte e letture vecchie scartate). flowInitUser(uid) resta esportata per i test.
// flowShow()                 schermata aperta: cronologia dal cloud (al più ogni 5 s) → Promise<bool cambiata>
// loadHistory(force)         ultime 50 righe di coach_messages + cache dayflow_coach_msgs { uid, msgs } (stessa della
//                            vecchia app) con mergeHistory
// sendFlow(text, { timeoutMs }) → Promise<{ ok, reason? }>  reason: 'empty'|'busy'|'out'|'tooLong'|'error'|'stale'
//                            bolla ottimistica (pending), prima wkFlushAll(5000) se il modulo allenamenti è acceso,
//                            poi { text, model?, lang, oggi, allenamenti, conversazione?, contesto } (timeout
//                            150 s); prima del fetch segna dayflow_flow_pending { uid, conv, text, at } (tolto a risposta
//                            gestita o errore HTTP, resta su timeout/rete); azioni immediate applicate (id in
//                            dayflow_flow_applied { uid, ids }, ultime 200); azioni su allenamenti → wkLoadAll(true)
// loadHistory: filtro conversazione (eq / is null; 42703 → senza filtro + convOff); poi il recupero: un pending di
//                            questo utente, < 24 h, il cui testo è un messaggio utente (≥ at − 60 s) seguito da una
//                            risposta → le sue azioni immediate non ancora applicate, senza Annulla; > 24 h → via
// newConversation()          → Promise<{ ok, error?: 'off'|'busy'|'out' }> non cancella nulla: conv nuovo in
//                            dayflow_flow_conv { uid, id }, chat vuota a schermo; SQL 09 mancante → 'off' + inline
// undoLive(id) → 'done'|'changed'|'gone'   applyProposal(id, rows) → { results }   undoProposal(id) → { ok, changed }
// retryText(input)           testo da rinviare con "Riprova" (campo se pieno, altrimenti quello dell'errore)
// clearFlowError()
// clearFlowChat()            → Promise<{ ok, error?: 'off'|'err'|'out' }> delete con filtro user_id (non più usata dalla UI)
// flowModel(), setFlowModel(v)   dayflow_coach_model (vuoto = modello di Discover se salvato, altrimenti quello del server)
// flowError(err, { online }) errore di rete/HTTP → { key, params, msg, tech, retry }
// actionCard(a, today, { allenamenti }) azione normalizzata → modello della card (vedi sotto)
import { writable, get } from 'svelte/store';
import { lang as uiLang } from '../i18n/index.js';
import { sb, SUPA_URL, SUPA_KEY } from '@legacy/state.js';
import { WK, wkFlushAll, wkLoadAll } from '@legacy/allenamenti-sync.js';
import {
  COACH_TEXT_MAX, COACH_MSGS_MAX, normalizeMessage as normalizeCoachMessage, sortMessages, isWorkoutAction,
  coachErrorMessage, coachModelValue,
} from '@legacy/coach-data.js';
import { session, todayStr } from './data.js';
import { isOn } from './features.js';
import { buildFlowContext, normalizeFlowActions, isImmediate, applyAction, undoAction, applyRows, undoRows } from './flow-actions.js';

const FLOW_FN_PATH = '/functions/v1/flow';
const MSGS_LS = 'dayflow_coach_msgs';     // condivisa con la vecchia app (js/coach.js), stesso formato
const MODEL_LS = 'dayflow_coach_model';
const DISCOVER_MODEL_LS = 'dayflow_gemini_model';
const FLOW_TIMEOUT_MS = 150000;           // il server si ferma prima: oltre è la rete
const FLOW_FLUSH_MS = 5000;               // upload delle modifiche di Allenamenti prima dell'invio (non blocca)
const FLOW_LOAD_MIN_MS = 5000;
const PENDING_LS = 'dayflow_flow_pending';  // { uid, conv, text, at }: invio di cui non si è vista la risposta
const APPLIED_LS = 'dayflow_flow_applied';  // { uid, ids }: azioni già applicate su questo dispositivo
const CONV_LS = 'dayflow_flow_conv';        // { uid, id }: conversazione attiva
const APPLIED_MAX = 200;
const PENDING_TTL_MS = 24 * 3600000;
const PENDING_SLACK_MS = 10 * 60000;  // orologio del telefono avanti rispetto al server: si tollerano 10 minuti
const MSG_COLS = 'id, ruolo, testo, azioni, created_at';

const blank = () => ({
  uid: null, msgs: [], pending: null, sending: false, error: null, off: false, loadErr: false,
  conv: null, convOff: false, inline: null, live: {},
});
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
const isNoConv = err => {
  const code = String((err && err.code) || ''), msg = String((err && err.message) || '');
  return (code === '42703' || code === 'PGRST204') && /conversazione/.test(msg);
};

// ── Messaggi (come @legacy/coach-data.js, ma con i tipi di azione di Flow: quelli del Coach scartano i nuovi) ──
function normalizeMessage(r) {
  const m = normalizeCoachMessage(r);
  if (m && m.ruolo === 'coach') m.azioni = normalizeFlowActions(r.azioni);
  // vocale: riga salvata dal server con azioni [{ tipo: 'vocale', ms }], o riga della cache già normalizzata (vocale = ms)
  if (m && m.ruolo === 'utente') {
    const v = Number.isFinite(r.vocale) ? r.vocale
      : (Array.isArray(r.azioni) ? r.azioni.find(a => a && a.tipo === 'vocale') : null)?.ms;
    if (v != null) m.vocale = Math.max(0, Number(v) || 0);
  }
  return m;
}
function mergeHistory(cache, remote, { keepIds = null, max = COACH_MSGS_MAX } = {}) {
  const keep = keepIds instanceof Set ? keepIds : new Set(keepIds || []);
  const out = [], seen = new Set();
  for (const r of Array.isArray(remote) ? remote : []) {
    const m = normalizeMessage(r);
    if (!m || (m.id && seen.has(m.id))) continue;
    if (m.id) seen.add(m.id);
    out.push(m);
  }
  for (const r of Array.isArray(cache) ? cache : []) {
    const m = normalizeMessage(r);
    if (!m || (m.id && (seen.has(m.id) || !keep.has(m.id)))) continue;
    if (m.id) seen.add(m.id);
    out.push(m);
  }
  return sortMessages(out).slice(-max);
}
function appendMessages(list, add, max = COACH_MSGS_MAX) {
  const out = (Array.isArray(list) ? list : []).map(normalizeMessage).filter(Boolean);
  const ids = new Set(out.filter(m => m.id).map(m => m.id));
  for (const r of Array.isArray(add) ? add : []) {
    const m = normalizeMessage(r);
    if (!m || (m.id && ids.has(m.id))) continue;
    if (m.id) ids.add(m.id);
    out.push(m);
  }
  return out.slice(-max);
}

// ── Chiavi locali legate all'utente ──
function readLS(key, uid) {
  try { const o = JSON.parse(localStorage.getItem(key) || 'null'); return o && o.uid === uid ? o : null; } catch { return null; }
}
function writeLS(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* pieno */ } }
function dropLS(...keys) { for (const k of keys) { try { localStorage.removeItem(k); } catch { /* ignorato */ } } }
function appliedIds(uid) { const o = readLS(APPLIED_LS, uid); return new Set(o && Array.isArray(o.ids) ? o.ids : []); }
function markApplied(uid, ids) {
  if (!ids.length) return;
  const all = [...appliedIds(uid), ...ids];
  writeLS(APPLIED_LS, { uid, ids: [...new Set(all)].slice(-APPLIED_MAX) });
}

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
  // uscita o cambio utente: via le chiavi di Flow dell'utente di prima (come dayflow_coach_msgs)
  if (st.uid) dropLS(PENDING_LS, APPLIED_LS, CONV_LS);
  resetInternal();
  const c = uid ? readCache(uid) : null;
  const conv = uid ? readLS(CONV_LS, uid) : null;
  st = { ...blank(), uid, msgs: c ? mergeHistory([], c) : [], conv: conv && typeof conv.id === 'string' ? conv.id : null };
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
  // coachErrorMessage parla di generate-feed (il Coach): Flow ha la sua funzione
  if (/^Funzione generate-feed non trovata/.test(base.msg)) base.msg = 'Funzione flow non trovata su Supabase: è stata pubblicata?';
  const out = (key, params) => ({ key, params, msg: base.msg, tech: base.tech, retry: base.retry });
  if (e.detail === 'dayflow-coach-off') return out('flow.err.off');
  if (e.detail === 'dayflow-rate') return out('flow.err.rate');
  if (e.detail === 'dayflow-cap') return out('flow.err.cap');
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
    const read = async filtered => {
      try {
        let q = sb.from('coach_messages').select(MSG_COLS).eq('user_id', uid);
        if (filtered) q = st.conv ? q.eq('conversazione', st.conv) : q.is('conversazione', null);
        return await q.order('created_at', { ascending: false }).limit(COACH_MSGS_MAX);
      } catch (e) { return { error: e }; }
    };
    let r = await read(!st.convOff);
    if (gen !== F.gen || st.uid !== uid) return false;
    if (r && r.error && isNoConv(r.error)) {
      patch({ convOff: true });
      r = await read(false);
      if (gen !== F.gen || st.uid !== uid) return false;
    }
    if (r && r.error) {
      if (isMissing(r.error)) patch({ off: true });
      else { console.warn('Flow: cronologia non caricata', r.error); patch({ loadErr: true }); }
      return false;
    }
    F.loadedAt = Date.now();
    const keep = new Set([...F.recv].filter(([, s]) => s > seq0).map(([id]) => id));
    patch({ off: false, loadErr: false, msgs: mergeHistory(st.msgs, (r.data || []).slice().reverse(), { keepIds: keep }) });
    saveCache();
    recoverPending(uid);
    return true;
  })().finally(() => { if (F.loading === p) F.loading = null; });
  F.loading = p;
  return p;
}
function flowShow() { return loadHistory(false); }

// ── Azioni sulle giornate ──
// applica le azioni immediate non ancora applicate su questo dispositivo; withUndo = risposta vista dal vivo
function applyLive(uid, azioni, withUndo) {
  const done = appliedIds(uid);
  const live = { ...st.live }, ids = [];
  for (const a of azioni) {
    if (!isImmediate(a) || !a.id || done.has(a.id)) continue;
    const res = applyAction(a);
    live[a.id] = { at: Date.now(), undo: withUndo && res.ok ? res.undo : null, result: res.ok ? { ok: true } : { ok: false, reason: res.reason } };
    ids.push(a.id); done.add(a.id);
  }
  if (!ids.length) return;
  markApplied(uid, ids);
  patch({ live });
}
// risposta mai vista (app chiusa, timeout dopo il salvataggio sul server): applicata una volta sola, senza Annulla
function recoverPending(uid) {
  const p = readLS(PENDING_LS, uid);
  if (!p) return;
  const at = Number(p.at) || 0;
  if (Date.now() - at > PENDING_TTL_MS) { dropLS(PENDING_LS); return; }
  const msgs = st.msgs;
  // vocale: il testo non si conosceva all'invio, vale il primo messaggio vocale arrivato dopo
  const i = msgs.findLastIndex(m => m.ruolo === 'utente' && (p.audio ? m.vocale != null : m.testo === p.text) && Date.parse(m.created_at) >= at - PENDING_SLACK_MS);
  if (i < 0) return;
  const reply = msgs.slice(i + 1).find(m => m.ruolo === 'coach');
  if (!reply) return;
  applyLive(uid, reply.azioni, false);
  dropLS(PENDING_LS);
  // l'errore di quell'invio (rete caduta in background) non vale più: niente "Riprova" che rimanderebbe il messaggio
  if (st.error && (p.audio ? st.error.audio : st.error.text === p.text)) patch({ error: null });
}
function undoLive(id) {
  const rec = st.live[id];
  if (!rec || !rec.undo) return 'gone';
  const r = undoAction(rec.undo);
  patch({ live: { ...st.live, [id]: { ...rec, undo: null, undone: r.ok ? 'done' : 'changed' } } });
  return r.ok ? 'done' : 'changed';
}
function applyProposal(id, rows) {
  const { results, undo } = applyRows(rows, todayStr());
  if (st.uid && id) markApplied(st.uid, [id]);
  patch({ live: { ...st.live, [id]: { at: Date.now(), undo, result: { ok: results.some(x => x.ok) }, results } } });
  return { results };
}
function undoProposal(id) {
  const rec = st.live[id];
  if (!rec || !Array.isArray(rec.undo) || !rec.undo.length) return { ok: false, changed: 0 };
  const r = undoRows(rec.undo);
  patch({ live: { ...st.live, [id]: { ...rec, undo: null, undone: r.ok ? 'done' : 'changed' } } });
  return r;
}
// proposta già applicata su questo dispositivo (anche prima di un ricaricamento): niente più "Applica"
function wasApplied(id) { return !!(id && st.uid && appliedIds(st.uid).has(id)); }
function clearInline() { if (st.inline) patch({ inline: null }); }

// ── Nuova conversazione ("+": non cancella nulla) ──
async function newConversation() {
  if (!sb || !st.uid) return { ok: false, error: 'out' };
  if (st.sending) return { ok: false, error: 'busy' };
  const uid = st.uid;
  if (!st.convOff) {
    // la colonna c'è? (SQL 09) — una lettura minima con il filtro
    let r;
    try { r = await sb.from('coach_messages').select('id').eq('user_id', uid).is('conversazione', null).limit(1); } catch (e) { r = { error: e }; }
    if (st.uid !== uid) return { ok: false, error: 'out' };
    if (r && r.error && isNoConv(r.error)) patch({ convOff: true });
  }
  if (st.convOff) { patch({ inline: { key: 'flow.convOff' } }); return { ok: false, error: 'off' }; }
  const id = globalThis.crypto.randomUUID();
  writeLS(CONV_LS, { uid, id });
  F.gen++;            // una lettura in volo della conversazione di prima non torna a schermo
  F.loading = null; F.recv.clear(); F.loadedAt = Date.now();
  patch({ conv: id, msgs: [], live: {}, inline: null, error: null });
  saveCache();
  return { ok: true };
}

// ── Invio ──
// audio = messaggio vocale { mime, data (base64), ms } (lib/flow-voice.js): va al posto del testo, il server lo passa a
// Gemini e restituisce la trascrizione come testo del messaggio utente
async function sendFlow(raw, { timeoutMs = FLOW_TIMEOUT_MS, audio = null } = {}) {
  const text = audio ? '' : String(raw || '').trim();
  if (!text && !audio) return { ok: false, reason: 'empty' };
  if (!st.uid) return { ok: false, reason: 'out' };
  if (st.sending) return { ok: false, reason: 'busy' };
  if (text.length > COACH_TEXT_MAX) return { ok: false, reason: 'tooLong', max: COACH_TEXT_MAX };
  if (!online()) {
    patch({ error: { ...flowError({ code: 'network' }, { online: false }), text, audio } });
    return { ok: false, reason: 'error' };
  }
  const gen = F.gen;
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, timeoutMs);
  F.abort = ctrl;
  patch({ sending: true, pending: { testo: text, ...(audio ? { vocale: audio.ms } : {}) }, error: null });
  let azioni = [];
  try {
    // prima le modifiche di Allenamenti in sospeso: un upload successivo non sovrascrive quello che scrive il server
    if (isOn('allenamenti') && WK.uid) { try { await wkFlushAll(FLOW_FLUSH_MS); } catch { /* si invia comunque */ } }
    if (gen !== F.gen) return { ok: false, reason: 'stale' };
    const model = flowModel();
    const oggi = todayStr();
    const contesto = buildFlowContext(oggi, { allenamenti: isOn('allenamenti') });
    const conv = st.convOff ? null : st.conv;
    writeLS(PENDING_LS, { uid: st.uid, conv, text, at: Date.now(), ...(audio ? { audio: true } : {}) });
    const res = await flowFetch({
      ...(audio ? { audio: { mime: audio.mime, data: audio.data, ms: audio.ms } } : { text }), ...(model ? { model } : {}), lang: get(uiLang), oggi, allenamenti: contesto.allenamenti,
      ...(conv ? { conversazione: conv } : {}), contesto,
    }, ctrl.signal);
    if (!res.ok) { dropLS(PENDING_LS); throw await httpError(res); }
    const j = await res.json().catch(() => null);
    if (gen !== F.gen) return { ok: false, reason: 'stale' };
    if (!j || typeof j.testo !== 'string') {
      dropLS(PENDING_LS);
      // funzione non ripubblicata: il mode 'coach' non esiste e il server ha eseguito 'more' (notizie)
      const old = j && typeof j === 'object' && ('inserted' in j || 'ok' in j || 'started' in j);
      throw Object.assign(new Error('bad'), { code: 'http', status: 200, detail: old ? 'dayflow-fn-old' : 'risposta senza testo: ' + JSON.stringify(j).slice(0, 150) });
    }
    let rows = (Array.isArray(j.messaggi) ? j.messaggi : []).map(normalizeMessage).filter(Boolean);
    if (!rows.some(m => m.ruolo === 'coach')) {
      const now = new Date().toISOString();
      rows = [
        audio
          ? { id: null, ruolo: 'utente', testo: j.trascrizione || '🎤', azioni: [], vocale: audio.ms, created_at: now }
          : { id: null, ruolo: 'utente', testo: text, azioni: [], created_at: now },
        { id: null, ruolo: 'coach', testo: j.testo, azioni: j.azioni, created_at: now },
      ].map(normalizeMessage);
    }
    F.seq++;
    rows.forEach(m => { if (m.id) F.recv.set(m.id, F.seq); });
    patch({ msgs: appendMessages(st.msgs, rows), off: false, sending: false, pending: null, inline: null });
    saveCache();
    azioni = rows.filter(m => m.ruolo === 'coach').flatMap(m => m.azioni);
    applyLive(st.uid, azioni, true);
    dropLS(PENDING_LS);
  } catch (e) {
    if (gen !== F.gen) return { ok: false, reason: 'stale' };
    const err = timedOut ? { code: 'timeout' } : e;
    console.warn('Flow: invio fallito', err && { code: err.code, status: err.status, detail: err.detail });
    patch({
      sending: false, pending: null,
      off: st.off || (err && err.detail === 'dayflow-coach-off'),
      error: { ...flowError(err, { online: online() }), text, audio },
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
// { kind: 'date'|'move'|'plan'|'note'|'task'|'habit', kicker (chiave i18n), title ('' → titleKey), titleKey, ds?, from?, to?,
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
  // Flow sulle giornate: compito e abitudine portano a Oggi; lo spostamento applicato dal client è la card 'move'
  if (a.tipo === 'compito') return { kind: 'task', kicker: 'flow.card.kCompito', title: a.testo || '', titleKey: 'flow.card.tCompito', ds: a.data || today, foot: 'flow.card.fCompito', href: '#/oggi' };
  if (a.tipo === 'abitudine') {
    const skip = a.stato === 'saltata';
    return { kind: 'habit', kicker: skip ? 'flow.card.kAbitudineSaltata' : 'flow.card.kAbitudine', title: a.nome || '', titleKey: 'flow.card.tAbitudine', ds: a.data || today, foot: skip ? 'flow.card.fAbitudineSaltata' : 'flow.card.fAbitudine', href: '#/oggi' };
  }
  if (a.tipo === 'allenamento_sposta' && a.da && a.a) return { kind: 'move', kicker: 'flow.card.kMove', title, titleKey: 'flow.card.tAllenamento', from: a.da, to: a.a, ds: a.a, foot: 'flow.card.fMove', href: dayHref(a.a) };
  if (a.tipo === 'cardio') {
    const prev = a.op === 'previsto', ds = a.data || today;
    return { kind: 'date', kicker: prev ? 'flow.card.kCardioPrev' : 'flow.card.kCardio', title, titleKey: 'flow.card.tCardio', ds, foot: prev ? 'flow.card.fCardioPrev' : 'flow.card.fCardio', href: dayHref(ds) };
  }
  return null;
}

export {
  flow, flowInitUser, flowShow, loadHistory, sendFlow, retryText, clearFlowError, clearFlowChat,
  flowModel, setFlowModel, flowFetch, flowError, actionCard, afterActions,
  newConversation, undoLive, applyProposal, undoProposal, wasApplied, clearInline, normalizeMessage,
  MSGS_LS, MODEL_LS, PENDING_LS, APPLIED_LS, CONV_LS, FLOW_TIMEOUT_MS, COACH_TEXT_MAX,
};
