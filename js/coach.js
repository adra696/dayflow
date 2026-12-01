import { showToast, settingsGroupHTML, todayStr } from './utils.js';
import { sb, curUser, curScreen, SETTINGS } from './state.js';
import { feedFnFetch, feedHttpError } from './discover-state.js';
import { feedModel } from './discover-gemini.js';
import { WK, wkLoadAll, wkFlushAll } from './allenamenti-sync.js';
import {
  COACH_TEXT_MAX, COACH_MSGS_MAX, COACH_NOTE_TITLE_MAX, COACH_NOTE_TEXT_MAX, COACH_AMBITI, COACH_SUGGESTIONS,
  escCoach, actionLabel, actionTarget, isWorkoutAction, normalizeMessage, mergeHistory, appendMessages, coachTextHTML, coachErrorMessage,
  ambitoLabel, normalizeNote, normalizeNotes, sortNotes, validateNoteDraft, coachModelValue
} from './coach-data.js';

// ── COACH · schermata secondaria (launcher.js) ─────────────
// Chat con il Coach di Allenamenti: Gemini nella Edge Function generate-feed (mode 'coach', JWT dell'utente,
// strumenti lato server: storico, schede, proposte, note e, dalla v39, scritture su schede, sessioni e cardio). Risposta tutta insieme, niente streaming.
// Cronologia: ultime COACH_MSGS_MAX righe di coach_messages (RLS) + cache localStorage dayflow_coach_msgs =
// { uid, msgs } per mostrarla subito. Note del Coach (coach_notes) in Impostazioni → Allenamenti.
// Click/tasti con delega (data-co sulla schermata, data-cs nella sezione delle impostazioni): niente handler
// inline, niente voci nel ponte window. Dipendenze verso l'alto (app.js) con setCoachHooks.

let openAppDialog = null, openSettings = null, openWorkoutSchede = null, openWorkoutDate = null;
function setCoachHooks(h) { ({ openAppDialog = null, openSettings = null, openWorkoutSchede = null, openWorkoutDate = null } = h || {}); }

const COACH_MSGS_LS = 'dayflow_coach_msgs';
const COACH_MODEL_LS = 'dayflow_coach_model';
const COACH_TIMEOUT_MS = 150000;   // il server si ferma prima (COACH_DEADLINE_MS): oltre è la rete
const COACH_FLUSH_MS = 5000;       // prima dell'invio: upload delle modifiche di Allenamenti in sospeso (non blocca)
const COACH_LOAD_MIN_MS = 5000;    // ricaricamenti della cronologia non forzati
const COACH_NOTES_TTL = 30000;     // note ricaricate al più ogni 30 s (Impostazioni)
const COACH_PRESETS = [
  { id: 'gemini-2.5-flash', label: 'Flash' },
  { id: 'gemini-2.5-flash-lite', label: 'Flash-Lite' },
  { id: 'gemini-2.5-pro', label: 'Pro' }
];

const COACH = {
  uid: null,
  gen: 0,              // alzato da logout / cambio utente / "Svuota chat": risposte e letture vecchie scartate
  msgs: [],
  loadedAt: 0, loading: null, off: false, loadErr: false,
  recv: new Map(),     // id → seq delle righe arrivate da un invio (mergeHistory keepIds)
  seq: 0,
  sending: false, pending: null, abort: null, error: null, // error = { msg, retry, text }
  // note (Impostazioni)
  notes: null, notesAt: 0, notesLoading: null, notesErr: null, // notesErr: 'missing' | 'err'
  noteEdit: null, noteErrs: [], showArchived: false, noteFocus: null, noteBusy: false
};

const $ = id => document.getElementById(id);
const isMissing = err => {
  const code = String((err && err.code) || ''), msg = String((err && err.message) || '');
  return code === '42P01' || code === 'PGRST205' || /relation .* does not exist|could not find the table/i.test(msg);
};

// ── Utente e cache ──
function readCache(uid) {
  try { const o = JSON.parse(localStorage.getItem(COACH_MSGS_LS) || 'null'); return o && o.uid === uid && Array.isArray(o.msgs) ? o.msgs : null; } catch (e) { return null; }
}
function saveCache() {
  if (!COACH.uid) return;
  try { localStorage.setItem(COACH_MSGS_LS, JSON.stringify({ uid: COACH.uid, msgs: COACH.msgs.slice(-COACH_MSGS_MAX) })); } catch (e) { }
}
function resetState() {
  if (COACH.abort) { try { COACH.abort.abort(); } catch (e) { } }
  COACH.gen++;
  Object.assign(COACH, {
    uid: null, msgs: [], loadedAt: 0, loading: null, off: false, loadErr: false, seq: 0,
    sending: false, pending: null, abort: null, error: null,
    notes: null, notesAt: 0, notesLoading: null, notesErr: null, noteEdit: null, noteErrs: [], showArchived: false, noteFocus: null, noteBusy: false
  });
  COACH.recv.clear();
}
// initApp (e, per sicurezza, ogni render): cronologia dell'utente dalla cache, subito
function coachInitUser(uid) {
  if (COACH.uid === uid) return;
  const other = COACH.uid !== null;
  resetState();
  COACH.uid = uid || null;
  if (other) { const inp = $('coach-input'); if (inp) { inp.value = ''; autosize(inp); } }
  const c = uid ? readCache(uid) : null;
  if (c) COACH.msgs = mergeHistory([], c.map(normalizeMessage).filter(Boolean));
}
function ensureUser() { coachInitUser(curUser ? curUser.id : null); }
// Logout (catena onLogout di app.js). keepCache: uscita non chiesta (sessione scaduta), la cache resta.
function coachOnLogout({ keepCache = false } = {}) {
  resetState();
  try { if (!keepCache) localStorage.removeItem(COACH_MSGS_LS); } catch (e) { }
  const log = $('coach-log'); if (log) log.innerHTML = '';
  const inp = $('coach-input'); if (inp) { inp.value = ''; autosize(inp); }
}

// ── Modello ──
function coachModelStored() { try { return coachModelValue(localStorage.getItem(COACH_MODEL_LS)); } catch (e) { return ''; } }
function coachModel() { return coachModelStored() || feedModel(); }
function setCoachModel(v) {
  const m = coachModelValue(v);
  try { if (m) localStorage.setItem(COACH_MODEL_LS, m); else localStorage.removeItem(COACH_MODEL_LS); } catch (e) { }
  showToast(m ? `Modello del Coach: ${m}` : 'Il Coach usa il modello di Discover', 'info', 2000);
}
function storedModels() {
  try {
    const o = JSON.parse(localStorage.getItem('dayflow_gemini_models') || 'null'); // elenco di Discover (discover-settings.js)
    return o && Array.isArray(o.models) ? o.models.filter(m => m && coachModelValue(m.id)).map(m => ({ id: m.id, label: String(m.label || m.id) })) : [];
  } catch (e) { return []; }
}

// ── Cronologia dal cloud ──
function loadHistory(force = false) {
  if (!sb || !curUser || COACH.uid !== curUser.id) return Promise.resolve(false);
  if (COACH.loading) return COACH.loading;
  if (!force && Date.now() - COACH.loadedAt < COACH_LOAD_MIN_MS) return Promise.resolve(false);
  const gen = COACH.gen, uid = COACH.uid, seq0 = COACH.seq;
  const p = (async () => {
    let r;
    try {
      r = await sb.from('coach_messages').select('id, ruolo, testo, azioni, created_at').eq('user_id', uid)
        .order('created_at', { ascending: false }).limit(COACH_MSGS_MAX);
    } catch (e) { r = { error: e }; }
    if (gen !== COACH.gen || COACH.uid !== uid) return false;
    if (r && r.error) {
      if (isMissing(r.error)) COACH.off = true;
      else { COACH.loadErr = true; console.warn('Coach: cronologia non caricata', r.error); }
      return false;
    }
    COACH.off = false; COACH.loadErr = false; COACH.loadedAt = Date.now();
    const keep = new Set([...COACH.recv].filter(([, s]) => s > seq0).map(([id]) => id));
    COACH.msgs = mergeHistory(COACH.msgs, (r.data || []).slice().reverse(), { keepIds: keep });
    saveCache();
    return true;
  })().finally(() => { if (COACH.loading === p) COACH.loading = null; });
  COACH.loading = p;
  return p;
}

// ── Render ──
// reason: 'show' = aperta (carica la cronologia, scorre in fondo), 'remote' = dati cambiati (non distruttivo:
// il campo di testo non viene toccato, lo scroll resta dov'era o in fondo se era in fondo), 'action' = dopo un tap.
function renderCoach(reason = 'show') {
  ensureUser();
  const log = $('coach-log'); if (!log) return;
  const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
  const top = log.scrollTop;
  log.innerHTML = logHTML();
  paintComposer();
  if (reason === 'show' || atBottom) scrollBottom();
  else log.scrollTop = top;
  if (reason === 'show' && curUser) {
    loadHistory(false).then(changed => { if (changed !== false || COACH.off || COACH.loadErr) { if (curScreen === 'coach') renderCoach('remote'); } });
  }
}
function scrollBottom() {
  const log = $('coach-log'); if (!log) return;
  log.scrollTop = log.scrollHeight;
  requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });
}
function paintComposer() {
  const inp = $('coach-input'), send = $('coach-send'), clear = $('coach-clear');
  const on = !!curUser;
  if (inp) inp.disabled = !on;
  if (send) send.disabled = !on || COACH.sending || !(inp && inp.value.trim());
  if (clear) clear.disabled = !on || COACH.sending || !COACH.msgs.length;
}
function msgHTML(m) {
  if (m.ruolo === 'utente') return `<div class="coach-msg user"><div class="coach-bubble">${escCoach(m.testo)}</div></div>`;
  const today = todayStr();
  const acts = m.azioni.filter(a => actionTarget(a)).map(a =>
    `<button class="coach-act" type="button" data-co="act" data-tipo="${escCoach(a.tipo)}" data-id="${escCoach(a.id)}" data-data="${escCoach(a.data || '')}">${escCoach(actionLabel(a, today))}</button>`).join('');
  return `<div class="coach-msg coach"><div class="coach-bubble coach-rich">${coachTextHTML(m.testo)}</div>${acts ? `<div class="coach-acts">${acts}</div>` : ''}</div>`;
}
function logHTML() {
  if (!curUser) {
    return `<div class="coach-empty"><div class="coach-empty-ico" aria-hidden="true">💬</div>
      <p class="coach-empty-title">Il Coach richiede l'accesso</p>
      <p class="coach-empty-txt">Entra con il tuo account DayFlow: il Coach legge i tuoi allenamenti e le sue note dal cloud.</p></div>`;
  }
  let h = '';
  if (COACH.off) h += `<div class="coach-notice" role="note">Il Coach non è ancora attivo: esegui supabase/sql/06-coach.sql su Supabase.</div>`;
  if (!COACH.msgs.length && !COACH.pending) {
    h += `<div class="coach-empty"><div class="coach-empty-ico" aria-hidden="true">💬</div>
      <p class="coach-empty-title">Il tuo Coach</p>
      <p class="coach-empty-txt">Conosce le tue schede e il tuo storico. Può proporti una scheda nuova (la approvi tu in Schede), modificare le tue schede, registrare allenamenti e cardio, pianificare il cardio e ricordare quello che gli dici.</p>
      <div class="coach-suggs">${COACH_SUGGESTIONS.map((s, i) => `<button class="coach-sugg" type="button" data-co="sugg" data-i="${i}">${escCoach(s)}</button>`).join('')}</div></div>`;
  }
  h += COACH.msgs.map(msgHTML).join('');
  if (COACH.pending) {
    h += `<div class="coach-msg user pending"><div class="coach-bubble">${escCoach(COACH.pending.testo)}</div></div>
      <div class="coach-msg coach"><div class="coach-bubble coach-typing"><span class="coach-dots" aria-hidden="true"><i></i><i></i><i></i></span><span>Il Coach sta pensando…</span></div></div>`;
  }
  if (COACH.error) {
    h += `<div class="coach-err" role="alert"><span>${escCoach(COACH.error.msg)}${COACH.error.tech ? `<small class="coach-err-tech">${escCoach(COACH.error.tech)}</small>` : ''}</span>${COACH.error.retry ? '<button class="btn-sec coach-retry" type="button" data-co="retry">Riprova</button>' : ''}</div>`;
  }
  return h;
}

// ── Invio ──
async function sendCoach(raw) {
  ensureUser();
  const text = String(raw || '').trim();
  if (!text || COACH.sending || !curUser) return;
  if (text.length > COACH_TEXT_MAX) { showToast(`Messaggio troppo lungo (massimo ${COACH_TEXT_MAX} caratteri)`, 'warn'); return; }
  const inp = $('coach-input');
  if (navigator.onLine === false) {
    COACH.error = { ...coachErrorMessage({ code: 'network' }, { online: false }), text };
    renderCoach('action'); scrollBottom();
    return;
  }
  const gen = COACH.gen;
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, COACH_TIMEOUT_MS);
  Object.assign(COACH, { sending: true, pending: { testo: text }, error: null, abort: ctrl });
  if (inp && inp.value.trim() === text) { inp.value = ''; autosize(inp); }
  renderCoach('action'); scrollBottom();
  let ok = false, azioni = [];
  try {
    // Prima le modifiche di Allenamenti ancora in sospeso: un upload successivo non sovrascrive quello che scrive
    // il Coach (sessione del giorno, schede). Al massimo COACH_FLUSH_MS; se fallisce si invia comunque.
    try { await wkFlushAll(COACH_FLUSH_MS); } catch (e) { }
    if (gen !== COACH.gen) return;
    const res = await feedFnFetch({ mode: 'coach', text, model: coachModel() }, ctrl.signal);
    if (!res.ok) throw await feedHttpError(res);
    const j = await res.json().catch(() => null);
    if (gen !== COACH.gen) return;
    if (!j || typeof j.testo !== 'string') {
      // Funzione non ripubblicata: il mode 'coach' non esiste e il server ha eseguito 'more' (notizie).
      const old = j && typeof j === 'object' && ('inserted' in j || 'ok' in j || 'started' in j);
      throw Object.assign(new Error('bad'), { code: 'http', status: 200, detail: old ? 'dayflow-fn-old' : 'risposta senza testo: ' + JSON.stringify(j).slice(0, 150) });
    }
    let rows = (Array.isArray(j.messaggi) ? j.messaggi : []).map(normalizeMessage).filter(Boolean);
    if (!rows.some(m => m.ruolo === 'coach')) {
      const now = new Date().toISOString();
      rows = [{ id: null, ruolo: 'utente', testo: text, azioni: [], created_at: now }, { id: null, ruolo: 'coach', testo: j.testo, azioni: j.azioni, created_at: now }].map(normalizeMessage);
    }
    COACH.seq++;
    rows.forEach(m => { if (m.id) COACH.recv.set(m.id, COACH.seq); });
    COACH.msgs = appendMessages(COACH.msgs, rows);
    COACH.off = false;
    saveCache();
    azioni = rows.filter(m => m.ruolo === 'coach').flatMap(m => m.azioni);
    ok = true;
  } catch (e) {
    if (gen !== COACH.gen) return;
    const err = timedOut ? { code: 'timeout' } : e;
    if (err && err.detail === 'dayflow-coach-off') COACH.off = true;
    console.warn('Coach: invio fallito', err && { code: err.code, status: err.status, detail: err.detail, message: err.message });
    COACH.error = { ...coachErrorMessage(err, { online: navigator.onLine !== false }), text };
    const cur = $('coach-input');
    if (cur && !cur.value.trim()) { cur.value = text; autosize(cur); }
  } finally {
    clearTimeout(timer);
    if (gen === COACH.gen) {
      COACH.sending = false; COACH.pending = null; COACH.abort = null;
      if (curScreen === 'coach') { renderCoach('action'); scrollBottom(); focusInput(); }
    }
  }
  if (ok && azioni.length) afterActions(azioni);
}
// Azioni su Allenamenti (proposta, scheda, allenamento, cardio) → ricarica forzata delle tre tabelle dopo un
// eventuale caricamento in volo (badge, Schede, Oggi); note → cache delle note invalidata
function afterActions(azioni) {
  if (azioni.some(isWorkoutAction)) {
    Promise.resolve(WK.loading).catch(() => { }).then(() => wkLoadAll(true));
  }
  if (azioni.some(a => a.tipo === 'nota')) {
    COACH.notesAt = 0;
    if (SETTINGS.open && SETTINGS.page === 'allenamenti') loadNotes(true).then(() => refreshCoachSettings(true));
  }
}
function focusInput() {
  const inp = $('coach-input'), sc = $('screen-coach');
  const a = document.activeElement;
  if (!inp || inp.disabled || !sc || sc.hidden) return;
  if (!a || a === document.body || sc.contains(a)) inp.focus({ preventScroll: true });
}
function autosize(inp) {
  if (!inp) return;
  inp.style.height = 'auto';
  inp.style.height = Math.min(inp.scrollHeight + 2, 160) + 'px';
}

// ── Svuota chat ──
async function clearCoachChat() {
  ensureUser();
  if (!curUser || COACH.sending || !openAppDialog) return;
  const go = await openAppDialog({
    title: 'Svuotare la chat?',
    msg: 'I messaggi con il Coach vengono cancellati su tutti i dispositivi. Le note del Coach restano: le trovi in Impostazioni → Allenamenti.',
    okLabel: 'Svuota'
  });
  if (!go || !curUser || COACH.uid !== curUser.id) return;
  const uid = COACH.uid;
  let r;
  try { r = await sb.from('coach_messages').delete().eq('user_id', uid); } catch (e) { r = { error: e }; }
  if (COACH.uid !== uid) return;
  if (r && r.error) {
    showToast(isMissing(r.error) ? 'Il Coach non è ancora attivo: esegui supabase/sql/06-coach.sql' : 'Chat non svuotata: riprova', 'error');
    return;
  }
  COACH.gen++; // una lettura in volo non riporta i messaggi cancellati
  COACH.loading = null;
  COACH.msgs = []; COACH.recv.clear(); COACH.error = null; COACH.loadedAt = Date.now();
  saveCache();
  showToast('Chat svuotata', 'info', 2000);
  if (curScreen === 'coach') renderCoach('action');
  const inp = $('coach-input'); if (inp && !inp.disabled) inp.focus({ preventScroll: true });
}

// ── Azioni ──
function openAction(tipo, id, ds) {
  const target = actionTarget({ tipo });
  if (target === 'schede') { if (openWorkoutSchede) openWorkoutSchede(id); return; }
  if (target === 'giorno') { if (openWorkoutDate) openWorkoutDate(ds || ''); return; }
  if (tipo === 'nota' && openSettings) {
    COACH.noteFocus = id || null;
    openSettings('allenamenti');
    requestAnimationFrame(() => { const el = $('coach-set-notes'); if (el) el.scrollIntoView({ block: 'start' }); });
  }
}
function onClick(e) {
  const b = e.target.closest ? e.target.closest('[data-co]') : null;
  const sc = $('screen-coach');
  if (!b || b.disabled || !sc || !sc.contains(b)) return;
  const act = b.dataset.co;
  if (act === 'clear') clearCoachChat();
  else if (act === 'sugg') {
    const s = COACH_SUGGESTIONS[+b.dataset.i];
    if (s) sendCoach(s);
  } else if (act === 'retry') {
    const inp = $('coach-input');
    const text = (inp && inp.value.trim()) || (COACH.error && COACH.error.text) || '';
    if (inp && inp.value.trim() === text) { inp.value = ''; autosize(inp); }
    sendCoach(text);
  } else if (act === 'act') openAction(b.dataset.tipo, b.dataset.id, b.dataset.data);
}
const fineDevice = () => !!(window.matchMedia && matchMedia('(hover: hover) and (pointer: fine)').matches);
function onKey(e) {
  if (e.target.id !== 'coach-input' || e.key !== 'Enter' || e.isComposing) return;
  // desktop: Enter invia, Shift+Enter va a capo; mobile: Enter va sempre a capo (si invia col pulsante)
  if (!fineDevice() || e.shiftKey || e.altKey) return;
  e.preventDefault();
  if (!COACH.sending) sendCoach(e.target.value);
}

// ── Impostazioni → Allenamenti: modello del Coach + Note del Coach ──
// Sezione #coach-set dentro la pagina Allenamenti (settings.js), ridisegnata solo qui (la parte allenamenti
// sta in #wk-set-main e si ridisegna da sola). Delega su document per [data-cs] dentro #coach-set.
function loadNotes(force = false) {
  if (!sb || !curUser || COACH.uid !== curUser.id) return Promise.resolve(false);
  if (COACH.notesLoading) return COACH.notesLoading;
  if (!force && COACH.notes && Date.now() - COACH.notesAt < COACH_NOTES_TTL) return Promise.resolve(false);
  const gen = COACH.gen, uid = COACH.uid;
  const p = (async () => {
    let r;
    try {
      r = await sb.from('coach_notes').select('id, ambito, titolo, testo, archiviata, created_at, updated_at').eq('user_id', uid)
        .order('updated_at', { ascending: false }).limit(200);
    } catch (e) { r = { error: e }; }
    if (gen !== COACH.gen || COACH.uid !== uid) return false;
    if (r && r.error) { COACH.notesErr = isMissing(r.error) ? 'missing' : 'err'; return true; }
    COACH.notesErr = null; COACH.notesAt = Date.now();
    COACH.notes = normalizeNotes(r.data);
    if (COACH.noteEdit && !COACH.notes.some(n => n.id === COACH.noteEdit.id)) COACH.noteEdit = null;
    return true;
  })().finally(() => { if (COACH.notesLoading === p) COACH.notesLoading = null; });
  COACH.notesLoading = p;
  return p;
}
function renderCoachSettings(el) {
  ensureUser();
  if (!el) return;
  el.innerHTML = coachSettingsHTML();
  if (!curUser) return;
  if (!COACH.notes || Date.now() - COACH.notesAt >= COACH_NOTES_TTL) {
    loadNotes(false).then(changed => { if (changed) refreshCoachSettings(true); });
  } else focusNote();
}
// Ridisegna la sezione se è visibile. soft (dopo un caricamento in background): non la tocca mentre un campo
// ha il focus. Le azioni dell'utente ridisegnano sempre (su iOS il tap su un pulsante non sposta il focus dal
// campo: con la guardia "Salva" non aggiornerebbe nulla); la bozza dell'editor vive in COACH.noteEdit.
function refreshCoachSettings(soft = false) {
  const el = $('coach-set'), pg = $('settings-pg-allenamenti');
  if (!el || !pg || pg.hidden || !SETTINGS.open) return;
  const a = document.activeElement;
  if (soft && a && el.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
  el.innerHTML = coachSettingsHTML();
  focusNote();
}
function focusNote() {
  const id = COACH.noteFocus; if (!id || !COACH.notes) return;
  COACH.noteFocus = null;
  const n = COACH.notes.find(x => x.id === id);
  if (n && n.archiviata && !COACH.showArchived) { COACH.showArchived = true; refreshCoachSettings(); }
  const row = document.querySelector(`#coach-set [data-note="${CSS.escape(id)}"]`);
  if (row) { row.classList.add('coach-note-flash'); row.scrollIntoView({ block: 'center' }); }
}
function modelRowHTML() {
  const cur = coachModelStored();
  const opts = [{ id: '', label: `Come Discover (modello attuale: ${feedModel()})` }, ...COACH_PRESETS];
  storedModels().forEach(m => { if (!opts.some(o => o.id === m.id)) opts.push(m); });
  if (cur && !opts.some(o => o.id === cur)) opts.push({ id: cur, label: cur });
  return `<div class="settings-row">
      <label class="settings-lbl" for="coach-set-model">Modello del Coach</label>
      <select class="form-select" id="coach-set-model" data-cs="model">${opts.map(o => `<option value="${escCoach(o.id)}"${o.id === cur ? ' selected' : ''}>${escCoach(o.label)}</option>`).join('')}</select>
    </div>`;
}
function noteViewHTML(n) {
  const busy = COACH.noteBusy ? ' disabled' : '';
  const btns = n.archiviata
    ? `<button class="btn-sec" type="button" data-cs="restore" data-id="${escCoach(n.id)}"${busy}>Ripristina</button><button class="btn-sec coach-danger" type="button" data-cs="delete" data-id="${escCoach(n.id)}"${busy}>Elimina</button>`
    : `<button class="btn-sec" type="button" data-cs="edit" data-id="${escCoach(n.id)}"${busy}>Modifica</button><button class="btn-sec" type="button" data-cs="archive" data-id="${escCoach(n.id)}"${busy}>Archivia</button>`;
  return `<div class="settings-row coach-note${n.archiviata ? ' archived' : ''}" data-note="${escCoach(n.id)}">
      <div class="coach-note-head"><span class="coach-note-amb">${escCoach(ambitoLabel(n.ambito))}</span><span class="coach-note-title">${escCoach(n.titolo)}</span></div>
      ${n.testo ? `<div class="coach-note-text">${escCoach(n.testo)}</div>` : ''}
      <div class="form-btns coach-note-btns">${btns}</div>
    </div>`;
}
function noteEditHTML(n) {
  const d = COACH.noteEdit;
  const busy = COACH.noteBusy ? ' disabled' : '';
  return `<div class="settings-row coach-note editing" data-note="${escCoach(n.id)}">
      <label class="form-label" for="coach-ed-titolo">Titolo</label>
      <input class="form-input" id="coach-ed-titolo" type="text" maxlength="${COACH_NOTE_TITLE_MAX}" data-cs-f="titolo" value="${escCoach(d.titolo)}" autocomplete="off">
      <label class="form-label" for="coach-ed-ambito">Ambito</label>
      <select class="form-select" id="coach-ed-ambito" data-cs-f="ambito">${COACH_AMBITI.map(a => `<option value="${a.id}"${a.id === d.ambito ? ' selected' : ''}>${a.label}</option>`).join('')}</select>
      <label class="form-label" for="coach-ed-testo">Testo</label>
      <textarea class="form-input coach-ed-testo" id="coach-ed-testo" rows="5" maxlength="${COACH_NOTE_TEXT_MAX}" data-cs-f="testo">${escCoach(d.testo)}</textarea>
      ${COACH.noteErrs.length ? `<ul class="coach-note-errs" role="alert">${COACH.noteErrs.map(x => `<li>${escCoach(x)}</li>`).join('')}</ul>` : ''}
      <div class="form-btns coach-note-btns"><button class="btn-sec" type="button" data-cs="cancel"${busy}>Annulla</button><button class="btn-pri" type="button" data-cs="save"${busy}>${COACH.noteBusy ? 'Salvo…' : 'Salva'}</button></div>
    </div>`;
}
function notesBodyHTML() {
  if (!curUser) return { rows: '<div class="settings-row"><div class="settings-val">Le note del Coach richiedono l\'accesso.</div></div>', foot: '' };
  if (COACH.notesErr === 'missing') {
    return { rows: '<div class="settings-row"><div class="settings-val">Il Coach non è ancora attivo.</div></div>', foot: 'Esegui supabase/sql/06-coach.sql nello SQL Editor di Supabase: crea le tabelle delle note e della chat.' };
  }
  if (!COACH.notes) {
    if (COACH.notesErr) return { rows: '<div class="settings-row"><div class="settings-val">Note non caricate.</div><div class="form-btns" style="margin-top:0"><button class="btn-sec" type="button" data-cs="reload">Riprova</button></div></div>', foot: '' };
    return { rows: '<div class="settings-row"><div class="settings-val">Carico le note…</div></div>', foot: '' };
  }
  const row = n => (COACH.noteEdit && COACH.noteEdit.id === n.id ? noteEditHTML(n) : noteViewHTML(n));
  const active = COACH.notes.filter(n => !n.archiviata), arch = COACH.notes.filter(n => n.archiviata);
  let rows = active.length ? active.map(row).join('')
    : '<div class="settings-row"><div class="settings-val">Nessuna nota. Il Coach ne salva una quando gli chiedi di ricordare qualcosa.</div></div>';
  if (arch.length) {
    rows += `<div class="settings-row"><button class="coach-arch-toggle" type="button" data-cs="toggle-arch" aria-expanded="${COACH.showArchived}">
        <span>Archiviate (${arch.length})</span><span class="coach-chev" aria-hidden="true">${COACH.showArchived ? '▾' : '▸'}</span></button></div>`;
    if (COACH.showArchived) rows += arch.map(row).join('');
  }
  return { rows, foot: 'Il Coach legge le note attive prima di rispondere. Archiviare una nota la nasconde al Coach senza cancellarla.' + (COACH.notesErr ? ' Ultimo aggiornamento non riuscito.' : '') };
}
function coachSettingsHTML() {
  const nb = notesBodyHTML();
  return settingsGroupHTML('Coach', modelRowHTML(), 'Vuoto = lo stesso modello di Discover. Se un modello viene ritirato, il server ne sceglie uno simile.')
    + `<div id="coach-set-notes">${settingsGroupHTML('Note del Coach', nb.rows, nb.foot)}</div>`;
}
async function noteUpdate(id, patch, okMsg) {
  if (!sb || !curUser || COACH.noteBusy) return false;
  const uid = COACH.uid, gen = COACH.gen;
  COACH.noteBusy = true; refreshCoachSettings();
  let r;
  try { r = await sb.from('coach_notes').update(patch).eq('id', id).select('id, ambito, titolo, testo, archiviata, created_at, updated_at'); } catch (e) { r = { error: e }; }
  if (gen !== COACH.gen || COACH.uid !== uid) return false;
  COACH.noteBusy = false;
  const row = r && !r.error && Array.isArray(r.data) ? normalizeNote(r.data[0]) : null;
  if (!row) {
    if (r && r.error && isMissing(r.error)) COACH.notesErr = 'missing';
    showToast(r && r.error ? 'Nota non salvata: riprova' : 'Nota non trovata (forse cancellata altrove)', 'error');
    if (r && !r.error) loadNotes(true).then(() => refreshCoachSettings(true));
    refreshCoachSettings();
    return false;
  }
  COACH.notes = sortNotes((COACH.notes || []).filter(n => n.id !== id).concat(row));
  if (okMsg) showToast(okMsg, 'info', 2000);
  refreshCoachSettings();
  return true;
}
async function noteDelete(id) {
  const n = (COACH.notes || []).find(x => x.id === id);
  if (!n || !sb || !curUser || COACH.noteBusy || !openAppDialog) return;
  const go = await openAppDialog({ title: 'Eliminare la nota?', msg: `«${n.titolo}» viene cancellata per sempre.`, okLabel: 'Elimina' });
  if (!go || !COACH.notes) return;
  const uid = COACH.uid, gen = COACH.gen;
  COACH.noteBusy = true; refreshCoachSettings();
  let r;
  try { r = await sb.from('coach_notes').delete().eq('id', id); } catch (e) { r = { error: e }; }
  if (gen !== COACH.gen || COACH.uid !== uid) return;
  COACH.noteBusy = false;
  if (r && r.error) showToast('Nota non eliminata: riprova', 'error');
  else { COACH.notes = COACH.notes.filter(x => x.id !== id); showToast('Nota eliminata', 'info', 2000); }
  refreshCoachSettings();
}
async function onSettingsClick(e) {
  const b = e.target.closest ? e.target.closest('[data-cs]') : null;
  if (!b || b.disabled || !b.closest('#coach-set') || b.tagName === 'SELECT') return;
  const id = b.dataset.id, act = b.dataset.cs;
  const note = id && COACH.notes ? COACH.notes.find(n => n.id === id) : null;
  switch (act) {
    case 'edit':
      if (!note) return;
      COACH.noteEdit = { id, titolo: note.titolo, testo: note.testo, ambito: note.ambito }; COACH.noteErrs = [];
      refreshCoachSettings();
      { const t = $('coach-ed-titolo'); if (t) t.focus({ preventScroll: true }); }
      break;
    case 'cancel': {
      const nid = COACH.noteEdit && COACH.noteEdit.id;
      COACH.noteEdit = null; COACH.noteErrs = []; refreshCoachSettings();
      const btn = nid && document.querySelector(`#coach-set [data-note="${CSS.escape(nid)}"] [data-cs="edit"]`); if (btn) btn.focus({ preventScroll: true });
      break;
    }
    case 'save': {
      const d = COACH.noteEdit; if (!d) return;
      const v = validateNoteDraft(d);
      COACH.noteErrs = v.errors;
      if (!v.ok) { refreshCoachSettings(); return; }
      if (await noteUpdate(d.id, v.value, 'Nota salvata')) { COACH.noteEdit = null; COACH.noteErrs = []; refreshCoachSettings(); }
      break;
    }
    case 'archive': if (note) await noteUpdate(id, { archiviata: true }, 'Nota archiviata: il Coach non la legge più'); break;
    case 'restore': if (note) await noteUpdate(id, { archiviata: false }, 'Nota ripristinata'); break;
    case 'delete': await noteDelete(id); break;
    case 'toggle-arch': COACH.showArchived = !COACH.showArchived; refreshCoachSettings(); { const t = document.querySelector('#coach-set [data-cs="toggle-arch"]'); if (t) t.focus({ preventScroll: true }); } break;
    case 'reload': loadNotes(true).then(() => refreshCoachSettings()); break;
    default: break;
  }
}
function onSettingsInput(e) {
  const t = e.target;
  if (!t.closest || !t.closest('#coach-set')) return;
  if (t.dataset.csF && COACH.noteEdit) COACH.noteEdit[t.dataset.csF] = t.value;
}
function onSettingsChange(e) {
  const t = e.target;
  if (!t.closest || !t.closest('#coach-set')) return;
  if (t.dataset.cs === 'model') setCoachModel(t.value);
  else if (t.dataset.csF && COACH.noteEdit) COACH.noteEdit[t.dataset.csF] = t.value;
}

// Da chiamare una volta da app.js (bootstrap): delega su schermata e impostazioni
let inited = false;
function initCoach() {
  if (inited) return;
  inited = true;
  const sc = $('screen-coach');
  if (sc) {
    sc.addEventListener('click', onClick);
    sc.addEventListener('keydown', onKey);
    sc.addEventListener('input', e => { if (e.target.id === 'coach-input') { autosize(e.target); paintComposer(); } });
    const form = $('coach-form');
    if (form) form.addEventListener('submit', e => { e.preventDefault(); const inp = $('coach-input'); if (inp) sendCoach(inp.value); });
    const inp = $('coach-input');
    if (inp) inp.addEventListener('focus', () => setTimeout(scrollBottom, 300)); // tastiera iOS aperta: ultimo messaggio in vista
  }
  document.addEventListener('click', onSettingsClick);
  document.addEventListener('input', onSettingsInput);
  document.addEventListener('change', onSettingsChange);
}

export {
  COACH, COACH_MSGS_LS, COACH_MODEL_LS, setCoachHooks, initCoach, coachInitUser, coachOnLogout,
  renderCoach, sendCoach, clearCoachChat, loadHistory, coachModel, setCoachModel,
  renderCoachSettings, refreshCoachSettings, loadNotes
};
