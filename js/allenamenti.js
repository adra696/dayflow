import { todayStr, offsetDate, fmtHeaderDate, showToast, plural, p2, setSS, settingsGroupHTML } from './utils.js';
import { curScreen, selectedDate, calcPct, updateTopProgressBar } from './state.js';
import {
  WK, esc, wkPref, wkSetPref, wkPutSession, wkAddCardio, wkUpdateCardio, wkDelCardio, wkLoadAll, wkFlushAll,
  wkPending, wkReady, wkRetryNow, wkProposals, wkActivePlans, wkLogoutData, initWorkoutSync
} from './allenamenti-sync.js';
import {
  planForDay, sessionFromPlan, sessionStatus, isSessionActive, effectiveEnd, supersetMarks, lastTimeFor, formatLastTime,
  sessionStats, fmtClock, fmtKg, parseNum, normReps, normKg, toMs,
  CARDIO_LIMITS, cardioStato, isCardioDone, splitCardio, cardioPlanStatus, cardioFromForm
} from './allenamenti-data.js';
import { schedeHTML, schedeAction, schedeInput, resetSchede, daysHTML } from './allenamenti-schede.js';
import { restGet, restStart, restAdd, restClear, restPaint, audioUnlock, wakeSupported, wakeSync, timerReset } from './allenamenti-timer.js';

// ── ALLENAMENTI · schermata secondaria (launcher.js) ──────
// Segmenti Oggi · Schede · Storico. Render registrato nel launcher: renderAllenamenti(reason) con reason
// 'show' (apertura: ricarica e retry), 'remote' (dati cambiati: NON ridisegna mentre un campo ha il focus o
// un dito è appoggiato — rimanda; non tocca mai il timer di recupero, che vive in #wk-rest) o 'action'
// (dopo un tap). Click/input con delega su #screen-allenamenti (data-wk / data-ed / data-cf): niente
// handler inline, quindi niente voci nel ponte window tranne le azioni della pagina Impostazioni.
// Data propria (WKUI.date), indipendente da selectedDate; segue "oggi" finché non si naviga altrove.
// Giorni futuri: solo scheda/riposo, niente serie. Giorni passati: correzioni (serie segnabili) senza
// timer né Wake Lock. Recupero: ora di fine in localStorage (dayflow_wk_rest), quindi giusto anche dopo il
// background; a fine recupero con l'app aperta suono WebAudio (AudioContext sbloccato nel tap) + flash,
// al rientro tardi "Recupero finito da N s".

let openAppDialog = null; // app.js (setAllenamentiHooks): conferme con il dialog dell'app
function setAllenamentiHooks(h) { ({ openAppDialog = null } = h || {}); }
const wkConfirm = o => (openAppDialog ? openAppDialog(o) : Promise.resolve(false));

const $ = id => document.getElementById(id);
const WKUI = {
  seg: 'oggi', date: null, followToday: true, picker: false,
  // modulo cardio: false | 'add' (svolto) | 'plan' (Pianifica cardio) | 'done' (Fatto su un previsto, cardioEdit = id)
  cardioForm: false, cardioEdit: null, cardio: { tipo: '', min: '', km: '', kcal: '', nota: '' },
  hist: null,           // data aperta nel dettaglio dello Storico
  draft: null,          // { key, s }: sessione proposta dalla scheda del giorno, non ancora salvata
  pending: false, pendingT: 0, pointerDown: false, lastPointer: 0
};
const CARDIO_TIPI = ['Corsa', 'Camminata', 'Bici', 'Cyclette', 'Nuoto', 'Ellittica', 'Vogatore', 'Tapis roulant'];

const ctx = { render: () => rerender(), confirm: o => wkConfirm(o) };
function rerender() { renderAllenamenti('action'); }

// ── Formati ──
function fmtDay(ds) {
  const d = new Date(ds + 'T12:00:00');
  const o = { weekday: 'short', day: 'numeric', month: 'short' };
  if (d.getFullYear() !== new Date().getFullYear()) o.year = 'numeric';
  return d.toLocaleDateString('it-IT', o).replace(/\./g, '');
}
const weekdayName = ds => new Date(ds + 'T12:00:00').toLocaleDateString('it-IT', { weekday: 'long' });
function fmtDur(ms) {
  if (!ms || ms < 60000) return '';
  const m = Math.round(ms / 60000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${p2(m % 60)}`;
}
const fmtVol = v => (v > 0 ? `${Math.round(v).toLocaleString('it-IT')} kg` : '');
function startMs(s) {
  const t = toMs(s.inizio);
  if (t != null) return t;
  let first = null;
  (s.esercizi || []).forEach(e => (e.serie || []).forEach(x => { const v = x.fatto ? toMs(x.ts) : null; if (v != null && (first == null || v < first)) first = v; }));
  return first ?? Date.now();
}
const noonIso = ds => new Date(ds + 'T12:00:00').toISOString();
const history = () => Object.values(WK.sessions);

// ── Sessione mostrata ──
// Riga salvata, oppure (se non c'è o è vuota) la bozza dalla scheda del giorno con serie precompilate
// dall'ultima volta. La bozza diventa una riga alla prima modifica (ensureStored + wkPutSession).
function viewSession(ds) {
  const st = WK.sessions[ds];
  const empty = st && !st.riposo && !st.inizio && !(Array.isArray(st.esercizi) && st.esercizi.length);
  if (st && !empty) return { s: st, stored: true };
  const plan = planForDay(WK.plans, ds);
  if (!plan) return { s: null, stored: false };
  const key = `${ds}|${plan.id}|${plan.updated_at || ''}`;
  if (!WKUI.draft || WKUI.draft.key !== key) WKUI.draft = { key, s: sessionFromPlan(plan, ds, history()) };
  return { s: WKUI.draft.s, stored: false };
}
function ensureStored(ds) {
  const v = viewSession(ds);
  if (v.s && !v.stored) WKUI.draft = null;
  return v.s;
}

// ── Render ──
function renderAllenamenti(reason = 'show') {
  const body = $('allenamenti-body'); if (!body) return;
  if (reason === 'show') {
    WKUI.picker = false;
    // prima l'upload di quello che è in sospeso, poi la lettura (come wkRetryNow)
    if (wkReady()) wkFlushAll(15000).then(() => wkLoadAll(false));
  } else if (reason === 'remote' && !safeToRebuild()) { schedulePending(); return; }
  if (!WKUI.date || WKUI.followToday) WKUI.date = todayStr();
  WKUI.pending = false;
  const sc = $('screen-allenamenti'), top = sc ? sc.scrollTop : 0;
  body.innerHTML = segHTML() + `<div class="wk-seg-body">${WKUI.seg === 'schede' ? schedeHTML() : WKUI.seg === 'storico' ? storicoHTML() : oggiHTML()}</div>`;
  if (sc && reason !== 'show') sc.scrollTop = top;
  restPaint(true);
  tickEnsure();
  wakeSync();
  wkUpdateBadge();
  wkSyncDot();
  topBar();
}
function typing() {
  const a = document.activeElement, sc = $('screen-allenamenti');
  return !!(a && sc && sc.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
}
function safeToRebuild() { return !typing() && !WKUI.pointerDown && performance.now() - WKUI.lastPointer > 350; }
function schedulePending() {
  WKUI.pending = true;
  clearTimeout(WKUI.pendingT);
  WKUI.pendingT = setTimeout(() => { if (WKUI.pending && curScreen === 'allenamenti') renderAllenamenti('remote'); }, 600);
}
function topBar() {
  if (curScreen === 'allenamenti' || curScreen === 'recap') updateTopProgressBar(calcPct(todayStr()) || 0);
  else updateTopProgressBar(calcPct(selectedDate) || 0);
}

function segHTML() {
  const np = wkProposals().length;
  const b = (id, lbl) => `<button class="wk-seg-btn${WKUI.seg === id ? ' on' : ''}" type="button" role="tab" aria-selected="${WKUI.seg === id}" data-wk="seg" data-seg="${id}">${lbl}${id === 'schede' && np ? `<span class="wk-badge" aria-label="${plural(np, 'proposta', 'proposte')}">${np}</span>` : ''}</button>`;
  return `<div class="wk-seg" role="tablist" aria-label="Sezioni">${b('oggi', 'Oggi')}${b('schede', 'Schede')}${b('storico', 'Storico')}</div>`;
}

// ── Oggi ──
function oggiHTML() {
  const ds = WKUI.date;
  const v = viewSession(ds), s = v.s;
  const st = v.stored ? sessionStatus(s) : s ? 'da_iniziare' : 'nessuna';
  const mode = (v.stored && isSessionActive(s)) || ds === todayStr() ? 'live' : ds > todayStr() ? 'future' : 'past';
  let h = dateNavHTML(ds) + headHTML(ds, s, st, mode);
  if (WKUI.picker) h += pickerHTML(ds, s);
  if (s && st !== 'riposo' && s.esercizi.length) h += exercisesHTML(ds, s, mode);
  return h + cardioHTML(ds);
}
function dateNavHTML(ds) {
  const today = todayStr();
  const arrow = (d, pts, lbl) => `<button class="date-nav-arrow" type="button" data-wk="date" data-d="${d}" aria-label="${lbl}"><svg viewBox="0 0 24 24"><polyline points="${pts}" /></svg></button>`;
  return `<div class="wk-datebar"><div class="date-nav">${arrow(-1, '15,18 9,12 15,6', 'Giorno precedente')}
    <div class="date-nav-label"><span class="date-nav-txt">${fmtHeaderDate(ds)}</span>${ds === today ? '<span class="today-badge">Oggi</span>' : ''}</div>
    ${arrow(1, '9,18 15,12 9,6', 'Giorno successivo')}</div>
    ${ds !== today ? '<button class="cal-today-btn" type="button" data-wk="today">oggi</button>' : ''}</div>`;
}
function wakeBtnHTML() {
  if (!wakeSupported()) return '';
  const on = wkPref('wake');
  return `<button class="wk-wake${on ? ' on' : ''}" type="button" data-wk="wake" aria-pressed="${on}" aria-label="Schermo sempre acceso" title="Schermo sempre acceso">🔆</button>`;
}
function headHTML(ds, s, st, mode) {
  const today = ds === todayStr();
  const restLbl = today ? 'Riposo oggi' : 'Giorno di riposo';
  if (st === 'riposo') {
    return `<div class="wk-card wk-head"><div class="wk-h-title">😌 Giorno di riposo</div>
      <div class="wk-h-meta">Il riposo non pesa sulla percentuale del giorno.</div>
      <div class="form-btns"><button class="btn-sec" type="button" data-wk="rest-day-undo">Annulla riposo</button></div></div>`;
  }
  if (!s) {
    const any = WK.plans.some(p => p.stato !== 'proposta');
    return `<div class="wk-card wk-head"><div class="wk-h-title">Nessuna scheda per ${esc(weekdayName(ds))}</div>
      <div class="wk-h-meta">${any ? 'Scegli una scheda per questo giorno o segna il riposo.' : 'Crea la tua prima scheda: esercizi, serie, carichi e giorni della settimana.'}</div>
      <div class="form-btns">${any ? `<button class="btn-sec" type="button" data-wk="picker">Scegli scheda</button><button class="btn-sec" type="button" data-wk="rest-day">${restLbl}</button>`
        : '<button class="btn-pri" type="button" data-wk="goto-new">Crea una scheda</button>'}</div></div>`;
  }
  const stats = sessionStats(s);
  const title = `<div class="wk-h-title">${esc(s.scheda_nome || 'Allenamento')}</div>`;
  const count = `${plural(s.esercizi.length, 'esercizio', 'esercizi')} · <span class="wk-mono">${stats.serieFatte}/${stats.serieTotali}</span> serie`;
  if (st === 'in_corso') {
    return `<div class="wk-card wk-head live">
      <div class="wk-h-row"><div>${title}<div class="wk-h-meta">${count} · in corso</div></div>${wakeBtnHTML()}</div>
      <div class="wk-chrono" id="wk-chrono" data-ds="${ds}" role="timer" aria-label="Durata dell'allenamento">${fmtClock(Date.now() - startMs(s))}</div>
      <button class="btn-pri wk-wide" type="button" data-wk="finish">Termina allenamento</button></div>`;
  }
  if (st === 'finita') {
    const reopen = s.fine && today && sessionStatus(Object.assign({}, s, { fine: null })) === 'in_corso';
    const dur = fmtDur(stats.durataMs), vol = fmtVol(stats.volumeKg);
    return `<div class="wk-card wk-head done">${title}
      <div class="wk-done-line">✓ Allenamento fatto</div>
      <div class="wk-h-stats">${dur ? `<span><b class="wk-mono">${dur}</b></span>` : ''}<span><b class="wk-mono">${stats.serieFatte}/${stats.serieTotali}</b> serie</span>${vol ? `<span><b class="wk-mono">${vol}</b></span>` : ''}</div>
      ${reopen ? '<div class="form-btns"><button class="btn-sec" type="button" data-wk="reopen">Riapri l\'allenamento</button></div>' : ''}</div>`;
  }
  // da_iniziare (bozza o riga senza serie) / abbandonata
  const change = `<button class="btn-sec" type="button" data-wk="picker" aria-expanded="${WKUI.picker}">Cambia scheda</button>`;
  const rest = `<button class="btn-sec" type="button" data-wk="rest-day">${restLbl}</button>`;
  if (st === 'abbandonata') {
    return `<div class="wk-card wk-head">${title}<div class="wk-h-meta">${count}</div>
      <div class="wk-hint">${mode === 'live' ? 'Iniziato ma senza serie segnate: segna una serie per riprendere.' : 'Iniziato ma senza serie segnate: non conta come fatto.'}</div>
      ${mode !== 'future' ? `<div class="form-btns">${change}</div>` : ''}</div>`;
  }
  let main = '';
  if (mode === 'live') main = '<button class="btn-pri wk-wide wk-start" type="button" data-wk="start">Inizia allenamento</button>';
  else if (mode === 'future') main = '<div class="wk-hint">Potrai segnare le serie quel giorno.</div>';
  else main = '<div class="wk-hint">Giorno passato: puoi segnare le serie fatte per correggere lo storico.</div>';
  return `<div class="wk-card wk-head">${title}<div class="wk-h-meta">${count}</div>${main}<div class="form-btns">${change}${rest}</div></div>`;
}
function pickerHTML(ds, s) {
  const plans = WK.plans.filter(p => p.stato !== 'proposta')
    .sort((a, b) => (a.stato === b.stato ? a.nome.localeCompare(b.nome, 'it') : a.stato === 'attiva' ? -1 : 1));
  const cur = s && s.scheda_id;
  if (!plans.length) {
    return `<div class="wk-card wk-picker"><div class="wk-h-meta">Non hai ancora schede.</div>
      <div class="form-btns"><button class="btn-sec" type="button" data-wk="picker">Annulla</button><button class="btn-pri" type="button" data-wk="goto-new">Crea una scheda</button></div></div>`;
  }
  return `<div class="wk-card wk-picker"><div class="wk-h-meta">Scheda per ${esc(weekdayName(ds))}</div>
    ${plans.map(p => `<button class="wk-pick${p.id === cur ? ' on' : ''}" type="button" data-wk="pick" data-id="${esc(p.id)}"><span class="wk-pick-name">${esc(p.nome)}${p.stato === 'archiviata' ? ' <span class="wk-muted">· archiviata</span>' : ''}</span>${daysHTML(p.giorni)}</button>`).join('')}
    <div class="form-btns"><button class="btn-sec" type="button" data-wk="picker">Annulla</button></div></div>`;
}
function exercisesHTML(ds, s, mode) {
  const marks = supersetMarks(s.esercizi);
  const hist = history();
  const ro = mode === 'future';
  return '<div class="wk-exlist">' + s.esercizi.map((e, i) => {
    const m = marks[i];
    const last = e.nome ? lastTimeFor(e.nome, hist, ds) : null;
    const rec = Number(e.recupero) || 0;
    return `<div class="wk-card wk-ex${m ? ' ss ss-' + m : ''}">
      ${m === 'inizio' ? '<div class="wk-ss-tag">Superserie</div>' : ''}
      <div class="wk-ex-head"><span class="wk-ex-name">${esc(e.nome || `Esercizio ${i + 1}`)}</span>${rec ? `<span class="wk-ex-rec" title="Recupero">⏱ <span class="wk-mono">${fmtClock(rec * 1000)}</span></span>` : ''}</div>
      ${last ? `<div class="wk-last">Ultima volta: <span class="wk-mono">${esc(formatLastTime(last))}</span></div>` : ''}
      ${e.nota ? `<div class="wk-ex-note">${esc(e.nota)}</div>` : ''}
      <div class="wk-sets">${(e.serie || []).map((x, j) => setRowHTML(i, j, x, ro)).join('')}</div>
    </div>`;
  }).join('') + '</div>';
}
function setRowHTML(i, j, x, ro) {
  const done = !!x.fatto, dis = ro ? ' disabled' : '';
  return `<div class="wk-set${done ? ' done' : ''}">
    <span class="wk-set-n">${j + 1}</span>
    <input class="wk-num kg" type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" data-e="${i}" data-s="${j}" data-f="kg" value="${esc(fmtKg(x.kg))}" aria-label="Chili, serie ${j + 1}"${dis}>
    <span class="wk-x" aria-hidden="true">kg ×</span>
    <input class="wk-num reps" type="text" inputmode="numeric" enterkeyhint="done" autocomplete="off" data-e="${i}" data-s="${j}" data-f="reps" value="${esc(normReps(x.reps))}" aria-label="Ripetizioni, serie ${j + 1}"${dis}>
    <button class="wk-done${done ? ' on' : ''}" type="button" data-wk="set" data-e="${i}" data-s="${j}" aria-pressed="${done}" aria-label="Serie ${j + 1} fatta"${dis}><svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="20 6 9 17 4 12" /></svg></button>
  </div>`;
}
function cardioLine(c) {
  return [c.min ? `${c.min} min` : '', c.km != null && c.km !== '' ? `${fmtKg(c.km)} km` : '', c.kcal ? `${c.kcal} kcal` : ''].filter(Boolean).join(' · ');
}
function cardioItemHTML(c, del) {
  return `<div class="wk-cardio"><div class="wk-cardio-main"><span class="wk-cardio-tipo">${esc(c.tipo || 'Cardio')}</span>${cardioLine(c) ? `<span class="wk-cardio-data wk-mono">${esc(cardioLine(c))}</span>` : ''}${c.nota ? `<span class="wk-cardio-nota">${esc(c.nota)}</span>` : ''}</div>
    ${del ? `<button class="wk-tool del" type="button" data-wk="cardio-del" data-id="${esc(c.id)}" aria-label="Elimina ${esc(c.tipo || 'cardio')}">✕</button>` : ''}</div>`;
}
// Cardio previsto (stato 'previsto'): tipo · km · min · nota, "non fatto" se il giorno è passato.
// Fatto (solo oggi/passato) apre il modulo precompilato; ✕ elimina con conferma.
function cardioPlanHTML(c, ds, today) {
  const miss = cardioPlanStatus(c, today) === 'non_fatto';
  const line = [c.km != null && c.km !== '' ? `${fmtKg(c.km)} km` : '', c.min ? `${c.min} min` : ''].filter(Boolean).join(' · ');
  const name = esc(c.tipo || 'Cardio');
  return `<div class="wk-cardio plan${miss ? ' miss' : ''}"><div class="wk-cardio-main"><span class="wk-cardio-tipo">${name}${miss ? ' <span class="wk-cardio-miss">non fatto</span>' : ''}</span>${line ? `<span class="wk-cardio-data wk-mono">${esc(line)}</span>` : ''}${c.nota ? `<span class="wk-cardio-nota">${esc(c.nota)}</span>` : ''}</div>
    ${ds <= today ? `<button class="wk-tool wk-cardio-ok" type="button" data-wk="cardio-done" data-id="${esc(c.id)}" aria-label="Segna come fatto: ${name}">Fatto</button>` : ''}
    <button class="wk-tool del" type="button" data-wk="cardio-del" data-id="${esc(c.id)}" aria-label="Elimina ${name} previsto">✕</button></div>`;
}
// Modulo cardio: kind 'add' (svolto), 'plan' (previsto: niente kcal), 'done' (previsto → fatto, stessa riga)
function cardioFormHTML(kind) {
  const c = WKUI.cardio;
  const num = (f, lbl, mode2) => `<label class="wk-c-field"><span class="form-label">${lbl}</span><input class="form-input" type="text" inputmode="${mode2}" data-cf="${f}" value="${esc(c[f])}" autocomplete="off"></label>`;
  const head = kind === 'plan' ? 'Pianifica cardio' : kind === 'done' ? 'Com\'è andata? Correggi i valori se serve' : '';
  return `<div class="wk-card wk-cardio-form">
    ${head ? `<div class="wk-c-head">${head}</div>` : ''}
    <label class="form-label" for="wk-c-tipo">Tipo</label>
    <input class="form-input" id="wk-c-tipo" type="text" list="wk-c-tipi" maxlength="${CARDIO_LIMITS.tipo}" data-cf="tipo" value="${esc(c.tipo)}" placeholder="Corsa, bici, camminata…" autocomplete="off">
    <datalist id="wk-c-tipi">${CARDIO_TIPI.map(t => `<option value="${t}"></option>`).join('')}</datalist>
    <div class="wk-c-grid${kind === 'plan' ? ' two' : ''}">${num('min', 'Minuti', 'numeric')}${num('km', 'Km', 'decimal')}${kind === 'plan' ? '' : num('kcal', 'Kcal', 'numeric')}</div>
    <label class="form-label" for="wk-c-nota">Nota</label>
    <input class="form-input" id="wk-c-nota" type="text" maxlength="${CARDIO_LIMITS.nota}" data-cf="nota" value="${esc(c.nota)}" placeholder="Facoltativa" autocomplete="off">
    <div class="form-btns"><button class="btn-sec" type="button" data-wk="cardio-cancel">Annulla</button><button class="btn-pri" type="button" data-wk="cardio-save">${kind === 'plan' ? 'Pianifica' : 'Salva'}</button></div>
  </div>`;
}
// Svolti in elenco (✕); previsti nella sottosezione "Previsto". "Aggiungi cardio" (svolto) su oggi e passato,
// "Pianifica cardio" su oggi e futuro (sui giorni futuri è l'unico comando attivo della sezione).
function cardioHTML(ds) {
  const today = todayStr();
  const { fatti, previsti } = splitCardio(WK.cardio, ds);
  // il previsto in modifica non c'è più (eliminato altrove, già fatto, altro giorno): modulo chiuso
  if (WKUI.cardioForm === 'done' && !previsti.some(c => c.id === WKUI.cardioEdit)) closeCardioForm();
  const form = WKUI.cardioForm;
  let h = '<div class="section-head"><span class="section-label">Cardio</span></div><div class="wk-pad">';
  h += fatti.map(c => cardioItemHTML(c, true)).join('');
  if (previsti.length) {
    h += '<div class="wk-c-sub">Previsto</div>' + previsti.map(c => (form === 'done' && WKUI.cardioEdit === c.id ? cardioFormHTML('done') : cardioPlanHTML(c, ds, today))).join('');
  }
  if (form === 'add' || form === 'plan') return h + cardioFormHTML(form) + '</div>';
  if (form === 'done') return h + '</div>';
  const canAdd = ds <= today, canPlan = ds >= today;
  if (!canAdd && !fatti.length && !previsti.length) h += '<p class="wk-empty">Il cardio svolto si segna il giorno stesso; intanto puoi pianificarlo.</p>';
  const btns = (canAdd ? '<button class="btn-sec" type="button" data-wk="cardio-open">+ Aggiungi cardio</button>' : '')
    + (canPlan ? '<button class="btn-sec" type="button" data-wk="cardio-plan">Pianifica cardio</button>' : '');
  return h + `<div class="wk-cardio-btns">${btns}</div></div>`;
}

// ── Storico ──
const counts = st => st === 'in_corso' || st === 'finita' || st === 'abbandonata';
function storicoHTML() {
  if (WKUI.hist) return histDetailHTML(WKUI.hist);
  const today = todayStr();
  const dates = new Set();
  for (const [ds, s] of Object.entries(WK.sessions)) if (counts(sessionStatus(s))) dates.add(ds);
  WK.cardio.forEach(c => { if (c.data && isCardioDone(c)) dates.add(c.data); }); // i previsti non sono storico
  const list = [...dates].filter(ds => ds <= today).sort().reverse();
  if (!list.length) return '<p class="wk-empty">Ancora nessun allenamento registrato. Le sessioni che fai in «Oggi» e il cardio compaiono qui.</p>';
  return '<div class="wk-hist-list">' + list.map(ds => {
    const s = WK.sessions[ds], st = s ? sessionStatus(s) : 'nessuna';
    const cardio = splitCardio(WK.cardio, ds).fatti;
    let name = 'Cardio', meta = [];
    if (counts(st)) {
      const x = sessionStats(s);
      name = s.scheda_nome || 'Allenamento';
      meta = [fmtDur(x.durataMs), `${x.serieFatte}/${x.serieTotali} serie`, fmtVol(x.volumeKg),
        st === 'in_corso' ? 'in corso' : st === 'abbandonata' ? 'non completato' : ''];
    }
    if (cardio.length) meta.push(cardio.map(c => c.tipo || 'cardio').join(', '));
    return `<button class="wk-hist" type="button" data-wk="hist" data-d="${esc(ds)}">
      <span class="wk-hist-date">${esc(fmtDay(ds))}</span>
      <span class="wk-hist-main"><span class="wk-hist-name">${esc(name)}</span><span class="wk-hist-meta">${esc(meta.filter(Boolean).join(' · '))}</span></span>
      <span class="wk-chev" aria-hidden="true">›</span></button>`;
  }).join('') + '</div>';
}
function histDetailHTML(ds) {
  const s = WK.sessions[ds], st = s ? sessionStatus(s) : 'nessuna';
  const cardio = splitCardio(WK.cardio, ds).fatti;
  let h = `<div class="wk-pad"><button class="wk-back" type="button" data-wk="hist-back">‹ Storico</button></div>
    <div class="wk-card wk-head"><div class="wk-hd-date">${esc(fmtDay(ds))}</div>`;
  if (counts(st)) {
    const x = sessionStats(s);
    h += `<div class="wk-h-title">${esc(s.scheda_nome || 'Allenamento')}</div>
      <div class="wk-h-stats">${fmtDur(x.durataMs) ? `<span><b class="wk-mono">${fmtDur(x.durataMs)}</b></span>` : ''}<span><b class="wk-mono">${x.serieFatte}/${x.serieTotali}</b> serie</span>${fmtVol(x.volumeKg) ? `<span><b class="wk-mono">${fmtVol(x.volumeKg)}</b></span>` : ''}</div>
      ${st !== 'finita' ? `<div class="wk-hint">${st === 'in_corso' ? 'In corso' : 'Iniziato senza serie: non completato'}</div>` : ''}`;
  } else h += '<div class="wk-h-title">Solo cardio</div>';
  h += `<div class="form-btns"><button class="btn-sec" type="button" data-wk="hist-open" data-d="${esc(ds)}">Apri il giorno</button></div></div>`;
  if (counts(st)) {
    const marks = supersetMarks(s.esercizi);
    h += s.esercizi.map((e, i) => `<div class="wk-card wk-ex${marks[i] ? ' ss ss-' + marks[i] : ''}">
      ${marks[i] === 'inizio' ? '<div class="wk-ss-tag">Superserie</div>' : ''}
      <div class="wk-ex-head"><span class="wk-ex-name">${esc(e.nome || `Esercizio ${i + 1}`)}</span></div>
      <ol class="wk-hd-sets">${(e.serie || []).map((x, j) => `<li class="${x.fatto ? 'on' : ''}"><span class="wk-set-n">${j + 1}</span><span class="wk-mono">${parseNum(x.kg) > 0 ? `${esc(fmtKg(x.kg))} kg × ` : ''}${esc(normReps(x.reps))}</span><span class="wk-hd-ok" aria-label="${x.fatto ? 'fatta' : 'non fatta'}">${x.fatto ? '✓' : '—'}</span></li>`).join('')}</ol>
    </div>`).join('');
  }
  if (cardio.length) h += '<div class="section-head"><span class="section-label">Cardio</span></div><div class="wk-pad">' + cardio.map(c => cardioItemHTML(c, false)).join('') + '</div>';
  return h;
}

// ── Azioni ──
function setDate(ds) {
  WKUI.date = ds; WKUI.followToday = ds === todayStr();
  WKUI.picker = false; WKUI.cardioForm = false; WKUI.cardioEdit = null;
  rerender();
  const sc = $('screen-allenamenti'); if (sc) sc.scrollTop = 0;
}
function startSession() {
  const ds = WKUI.date; if (ds !== todayStr()) return;
  audioUnlock();
  const s = ensureStored(ds); if (!s) return;
  s.inizio = new Date().toISOString(); s.fine = null; s.riposo = false;
  wkPutSession(ds, s);
  WKUI.picker = false;
  rerender();
}
async function finishSession() {
  const ds = WKUI.date, s = WK.sessions[ds]; if (!s) return;
  const x = sessionStats(s);
  if (x.serieFatte < x.serieTotali) {
    const ok = await wkConfirm({ title: 'Terminare l\'allenamento?', msg: `Hai fatto ${x.serieFatte} serie su ${x.serieTotali}: le altre restano non fatte.`, okLabel: 'Termina' });
    if (!ok || WK.sessions[ds] !== s) return;
  }
  s.fine = new Date().toISOString();
  wkPutSession(ds, s);
  restClear();
  showToast('Allenamento salvato 💪', 'info', 2200);
  rerender();
}
function reopenSession() {
  const ds = WKUI.date, s = WK.sessions[ds]; if (!s) return;
  s.fine = null;
  wkPutSession(ds, s);
  rerender();
}
function toggleSet(ei, si) {
  const ds = WKUI.date, today = todayStr();
  if (ds > today) return;
  audioUnlock();
  const s = ensureStored(ds); if (!s) return;
  const e = s.esercizi[ei], x = e && Array.isArray(e.serie) ? e.serie[si] : null;
  if (!x) return;
  const live = isSessionActive(s) || ds === today;
  if (!x.fatto) {
    if (!live) {
      // correzione di un giorno passato: niente orari veri, la sessione risulta chiusa (fine esplicita)
      const end = effectiveEnd(s);
      x.fatto = true; x.ts = null;
      if (!s.inizio) s.inizio = noonIso(ds);
      if (!s.fine) s.fine = typeof end === 'number' ? new Date(end).toISOString() : s.inizio;
    } else {
      const now = new Date().toISOString();
      x.fatto = true; x.ts = now;
      if (!s.inizio) s.inizio = now; // il primo tap avvia la sessione
      s.riposo = false;
      const m = supersetMarks(s.esercizi)[ei];
      const rec = Number(e.recupero) || 0;
      // in superserie si recupera solo dopo l'ultimo esercizio del gruppo
      if (isSessionActive(s) && rec > 0 && m !== 'inizio' && m !== 'centro') restStart(rec, e.nome || '', ds, ei, si);
    }
  } else {
    x.fatto = false; x.ts = null;
    const r = restGet();
    if (r && r.ds === ds && r.e === ei && r.s === si) restClear();
  }
  wkPutSession(ds, s);
  rerender();
}
function pickPlan(id) {
  const ds = WKUI.date, plan = WK.plans.find(p => p.id === id);
  if (!plan) return;
  const cur = WK.sessions[ds];
  if (cur && counts(sessionStatus(cur)) && sessionStats(cur).serieFatte) return; // già iniziata con serie: non si cambia
  wkPutSession(ds, sessionFromPlan(plan, ds, history()));
  WKUI.draft = null; WKUI.picker = false;
  rerender();
}
function setRestDay(on) {
  const ds = WKUI.date;
  let s = WK.sessions[ds];
  if (on) {
    if (!s) s = { data: ds, scheda_id: null, scheda_nome: '', inizio: null, fine: null, riposo: true, nota: '', esercizi: [] };
    else s.riposo = true;
  } else { if (!s) return; s.riposo = false; }
  WKUI.draft = null; WKUI.picker = false;
  wkPutSession(ds, s);
  rerender();
}
const emptyCardioForm = () => ({ tipo: '', min: '', km: '', kcal: '', nota: '' });
function closeCardioForm() { WKUI.cardioForm = false; WKUI.cardioEdit = null; WKUI.cardio = emptyCardioForm(); }
function openCardioForm(kind, c) {
  WKUI.cardioForm = kind; WKUI.cardioEdit = c ? c.id : null;
  WKUI.cardio = c
    ? { tipo: c.tipo || '', min: c.min != null ? String(c.min) : '', km: c.km != null && c.km !== '' ? fmtKg(c.km) : '', kcal: c.kcal != null ? String(c.kcal) : '', nota: c.nota || '' }
    : emptyCardioForm();
  rerender();
  const t = $('wk-c-tipo'); if (t) { t.focus({ preventScroll: true }); t.scrollIntoView({ block: 'nearest' }); }
}
// 'add' → nuova riga fatta (oggi/passato); 'plan' → nuova riga prevista (oggi/futuro, fonte 'app');
// 'done' → la riga prevista WKUI.cardioEdit diventa 'fatto' con i valori del modulo (stessa riga, upsert su id)
function saveCardio() {
  const kind = WKUI.cardioForm, ds = WKUI.date, today = todayStr();
  const row = cardioFromForm(WKUI.cardio, kind === 'plan' ? 'previsto' : 'fatto');
  if (!row) { showToast('Scrivi almeno il tipo o la durata', 'warn'); return; }
  if (kind === 'done') {
    if (ds > today) return;
    if (!wkUpdateCardio(WKUI.cardioEdit, row)) showToast('Cardio previsto non trovato: forse è stato eliminato', 'warn');
    else showToast('Cardio fatto 💪', 'info', 2000);
  } else if (kind === 'plan') {
    if (ds < today) return;
    wkAddCardio(Object.assign({ data: ds }, row));
  } else {
    if (ds > today) return;
    wkAddCardio(Object.assign({ data: ds }, row));
  }
  closeCardioForm();
  rerender();
}

async function onClick(e) {
  const b = e.target.closest ? e.target.closest('[data-wk]') : null;
  const sc = $('screen-allenamenti');
  if (!b || b.disabled || !sc || !sc.contains(b)) return;
  const act = b.dataset.wk;
  if (act.startsWith('pl-')) { await schedeAction(act, b, ctx); return; }
  switch (act) {
    case 'seg': WKUI.seg = b.dataset.seg; WKUI.hist = null; WKUI.picker = false; rerender(); sc.scrollTop = 0; break;
    case 'date': setDate(offsetDate(WKUI.date, +b.dataset.d)); break;
    case 'today': setDate(todayStr()); break;
    case 'start': startSession(); break;
    case 'finish': await finishSession(); break;
    case 'reopen': reopenSession(); break;
    case 'set': toggleSet(+b.dataset.e, +b.dataset.s); break;
    case 'picker': WKUI.picker = !WKUI.picker; rerender(); break;
    case 'pick': pickPlan(b.dataset.id); break;
    case 'rest-day': setRestDay(true); break;
    case 'rest-day-undo': setRestDay(false); break;
    case 'wake':
      wkSetPref('wake', !wkPref('wake'));
      showToast(wkPref('wake') ? 'Schermo sempre acceso durante l\'allenamento' : 'Schermo: spegnimento normale', 'info', 2000);
      rerender();
      break;
    case 'rest-add': restAdd(15); tickEnsure(); break;
    case 'rest-skip': case 'rest-ok': restClear(); break;
    case 'cardio-open': openCardioForm('add'); break;
    case 'cardio-plan': openCardioForm('plan'); break;
    case 'cardio-done': {
      const c = WK.cardio.find(x => x.id === b.dataset.id);
      if (c && cardioStato(c) === 'previsto') openCardioForm('done', c);
      break;
    }
    case 'cardio-cancel': closeCardioForm(); rerender(); break;
    case 'cardio-save': saveCardio(); break;
    case 'cardio-del': {
      const c = WK.cardio.find(x => x.id === b.dataset.id); if (!c) return;
      const prev = cardioStato(c) === 'previsto';
      if (!(await wkConfirm({ title: prev ? 'Eliminare il cardio previsto?' : 'Eliminare il cardio?', msg: `${c.tipo || 'Cardio'}${cardioLine(c) ? ' · ' + cardioLine(c) : ''}`, okLabel: 'Elimina' }))) return;
      wkDelCardio(c.id);
      if (WKUI.cardioEdit === c.id) closeCardioForm();
      rerender();
      break;
    }
    case 'hist': WKUI.hist = b.dataset.d; rerender(); sc.scrollTop = 0; break;
    case 'hist-back': WKUI.hist = null; rerender(); break;
    case 'hist-open': WKUI.seg = 'oggi'; WKUI.hist = null; setDate(b.dataset.d); break;
    case 'goto-new': WKUI.seg = 'schede'; WKUI.picker = false; await schedeAction('pl-new', b, ctx); sc.scrollTop = 0; break;
    default: break;
  }
}
// reps/kg: il modello cambia a ogni carattere valido (salvataggio con debounce), senza ridisegnare
function onInput(e) {
  const t = e.target;
  if (t.dataset.ed) { schedeInput(t); return; }
  if (t.dataset.cf) { WKUI.cardio[t.dataset.cf] = t.value; return; }
  if (!t.classList.contains('wk-num')) return;
  const ds = WKUI.date;
  if (ds > todayStr()) return;
  const n = parseNum(t.value);
  if (!Number.isFinite(n)) return;
  const s = ensureStored(ds); if (!s) return;
  const x = s.esercizi[+t.dataset.e] && s.esercizi[+t.dataset.e].serie[+t.dataset.s];
  if (!x) return;
  x[t.dataset.f] = t.dataset.f === 'kg' ? normKg(n) : normReps(n);
  wkPutSession(ds, s);
}
// uscendo dal campo si mostra il valore normalizzato (62,5 → 62,5; 12.7 reps → 13; vuoto → valore di prima)
function onChange(e) {
  const t = e.target;
  if (!t.classList.contains('wk-num')) return;
  const s = WK.sessions[WKUI.date] || (WKUI.draft && WKUI.draft.s);
  const x = s && s.esercizi[+t.dataset.e] && s.esercizi[+t.dataset.e].serie[+t.dataset.s];
  if (x) t.value = t.dataset.f === 'kg' ? fmtKg(x.kg) : String(normReps(x.reps));
}

// ── Ticker (cronometro + recupero): gira solo con l'app visibile e qualcosa da aggiornare ──
let TICK = 0;
function tickEnsure() {
  const need = document.visibilityState === 'visible' && (!!restGet() || (curScreen === 'allenamenti' && !!$('wk-chrono')));
  if (need && !TICK) TICK = setInterval(tick, 250);
  else if (!need && TICK) { clearInterval(TICK); TICK = 0; }
}
function tick() {
  const c = $('wk-chrono');
  if (c && curScreen === 'allenamenti') {
    const s = WK.sessions[c.dataset.ds];
    if (s && isSessionActive(s)) c.textContent = fmtClock(Date.now() - startMs(s));
    else if (safeToRebuild()) renderAllenamenti('remote'); // chiusa da sola (2 h dopo l'ultima serie)
  }
  restPaint(false);
  tickEnsure();
}

// ── Indicatori ──
// Proposte del Coach: puntino su maniglia, voce sidebar e icona del menu schermate (classe .wk-has-prop su #shell)
function wkUpdateBadge() {
  const n = wkProposals().length;
  const shell = $('shell'); if (shell) shell.classList.toggle('wk-has-prop', n > 0);
  const nav = $('nav-allenamenti');
  if (nav) { if (n) nav.setAttribute('aria-label', `Allenamenti, ${plural(n, 'proposta', 'proposte')} da vedere`); else nav.removeAttribute('aria-label'); }
}
function wkSyncInfo() {
  const n = wkPending();
  const time = WK.sync.at ? new Date(WK.sync.at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : '';
  if (!WK.uid) return ['offline', 'non connesso'];
  if (WK.missing) return ['offline', 'solo su questo dispositivo'];
  if (WK.noStato && n) return ['err', `${n} da salvare · serve lo SQL 07`];
  if (WK.sync.status === 'err') return ['err', n ? `errore · ${n} da salvare` : 'errore di sincronizzazione'];
  if (WK.sync.status === 'syncing' || n) return ['syncing', n ? `${n} da salvare` : 'sincronizzazione…'];
  if (WK.sync.status === 'ok') return ['ok', 'sincronizzato' + (time ? ' · ' + time : '')];
  return ['offline', 'non ancora sincronizzato'];
}
function wkSyncDot() { const [st, msg] = wkSyncInfo(); setSS('sd-wk', 'st-wk', st, msg); }
// hook di allenamenti-sync.js (registrati da app.js)
function wkOnStatus() {
  wkSyncDot();
  const el = $('wk-set-sync');
  if (el) { const [st, msg] = wkSyncInfo(); el.innerHTML = `<span class="sync-dot ${st}" aria-hidden="true"></span>${esc(msg)}`; }
}
function wkOnRemote(kinds) {
  if (kinds.includes('plans') || kinds.includes('sessions')) WKUI.draft = null;
  wkUpdateBadge();
  topBar();
  if (curScreen === 'allenamenti') renderAllenamenti('remote');
  wakeSync(); tickEnsure();
  refreshWkSettings();
}
// Segmento da mostrare all'apertura (Coach: "📋 Proposta scheda" → Schede, tramite hook di app.js che poi
// chiama goScreen('allenamenti')). Se la schermata è già aperta la ridisegna subito, in cima.
function wkOpenSegment(seg) {
  if (!['oggi', 'schede', 'storico'].includes(seg)) return;
  WKUI.seg = seg; WKUI.hist = null; WKUI.picker = false;
  if (curScreen === 'allenamenti') {
    rerender();
    const sc = $('screen-allenamenti'); if (sc) sc.scrollTop = 0;
  }
}
// Segmento Oggi su una data (Coach: "🏋️ Allenamento registrato" / "🏃 Cardio …" → quel giorno, via hook di app.js
// che poi chiama goScreen('allenamenti')). Data non valida → oggi.
function wkOpenDate(ds) {
  const d = typeof ds === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ds) ? ds : todayStr();
  WKUI.seg = 'oggi'; WKUI.hist = null; WKUI.picker = false;
  closeCardioForm();
  WKUI.date = d; WKUI.followToday = d === todayStr();
  if (curScreen === 'allenamenti') {
    rerender();
    const sc = $('screen-allenamenti'); if (sc) sc.scrollTop = 0;
  }
}
// app.js a ogni cambio di schermata (goScreen, swipe del carosello)
function wkScreenChanged() {
  if (curScreen !== 'allenamenti') { WKUI.picker = false; clearTimeout(WKUI.pendingT); WKUI.pending = false; }
  wakeSync(); tickEnsure();
}
function onVisibility() {
  tickEnsure();
  if (document.visibilityState === 'visible') {
    restPaint(false);
    if (curScreen === 'allenamenti' && WKUI.followToday && WKUI.date !== todayStr()) renderAllenamenti('remote');
  }
  wakeSync();
}

// ── Stato della schermata a zero (segmento, data, bozze di sessione/scheda, form cardio, recupero, ticker) ──
// Al logout (wkOnLogout) e quando wkInitUser passa a un altro utente (hook onUserReset di allenamenti-sync.js).
function wkResetUI() {
  clearTimeout(WKUI.pendingT);
  if (TICK) { clearInterval(TICK); TICK = 0; }
  timerReset();
  Object.assign(WKUI, { seg: 'oggi', date: null, followToday: true, picker: false, cardioForm: false, cardioEdit: null, cardio: emptyCardioForm(), hist: null, draft: null, pending: false });
  resetSchede();
  const body = $('allenamenti-body'); if (body) body.innerHTML = '';
  restPaint(true); // recupero già azzerato: barra #wk-rest nascosta e vuota
  const shell = $('shell'); if (shell) shell.classList.remove('wk-has-prop');
}
// ── Logout: niente più scritture (epoca già alzata da doLogout), cache e stato a zero ──
// Idempotente. keepCache: uscita non chiesta (SIGNED_OUT esterno, app.js), le cache dayflow_wk_* restano.
function wkOnLogout({ keepCache = false } = {}) {
  wkResetUI();
  wkLogoutData(keepCache);
}

// ── Impostazioni → Allenamenti (settings.js; azioni nel ponte window di app.js) ──
function wkSettingsRootVal() { return plural(wkActivePlans().length, 'scheda', 'schede'); }
function restOptLabel(v) { return !v ? 'Nessuno' : v < 60 ? `${v} s` : `${Math.floor(v / 60)}:${p2(v % 60)} min`; }
function wkSettingsHTML() {
  const rd = wkPref('restDefault');
  const vals = [0, 30, 45, 60, 75, 90, 105, 120, 150, 180, 240, 300];
  if (!vals.includes(rd)) vals.push(rd);
  vals.sort((a, b) => a - b);
  const [st, msg] = wkSyncInfo();
  const wake = wakeSupported()
    ? `<div class="settings-row"><div class="settings-inline"><span class="settings-inline-txt" id="wk-set-wake-lbl">Schermo acceso durante l'allenamento</span>
        <button class="set-switch" id="wk-set-wake" type="button" role="switch" aria-checked="${wkPref('wake')}" aria-labelledby="wk-set-wake-lbl" onclick="wkToggleWakeDefault()"></button></div></div>`
    : '<div class="settings-row"><div class="settings-val">Schermo sempre acceso: non supportato da questo browser.</div></div>';
  return settingsGroupHTML('Recupero', `
      <div class="settings-row">
        <label class="settings-lbl" for="wk-set-rest">Recupero di default</label>
        <select class="form-select" id="wk-set-rest" onchange="wkSetDefaultRest(this.value)">${vals.map(v => `<option value="${v}"${v === rd ? ' selected' : ''}>${restOptLabel(v)}</option>`).join('')}</select>
      </div>`, 'Per gli esercizi nuovi che aggiungi a una scheda; ogni esercizio può avere il suo.')
    + settingsGroupHTML('Durante l\'allenamento', `
      <div class="settings-row"><div class="settings-inline"><span class="settings-inline-txt" id="wk-set-sound-lbl">Suono a fine recupero</span>
        <button class="set-switch" id="wk-set-sound" type="button" role="switch" aria-checked="${wkPref('sound')}" aria-labelledby="wk-set-sound-lbl" onclick="wkToggleSound()"></button></div></div>${wake}`,
      'Con lo schermo bloccato iOS non suona: al rientro DayFlow ti dice da quanto è finito il recupero. Lo schermo acceso si cambia anche con 🔆 durante la sessione.')
    + settingsGroupHTML('Sincronizzazione', `
      <div class="settings-row">
        <div class="settings-val" id="wk-set-sync" role="status"><span class="sync-dot ${st}" aria-hidden="true"></span>${esc(msg)}</div>
        <div class="form-btns" style="margin-top:0"><button class="btn-sec" id="wk-set-sync-btn" type="button" onclick="wkSyncNow()">Riprova ora</button></div>
      </div>`, WK.missing
      ? 'Le tabelle degli allenamenti non ci sono ancora su Supabase: esegui supabase/sql/05-allenamenti.sql nello SQL Editor, poi tocca «Riprova ora». Fino ad allora schede, sessioni e cardio restano solo su questo dispositivo.'
      : WK.noStato
        ? 'Su Supabase manca la colonna del cardio previsto: esegui supabase/sql/07-coach-poteri.sql nello SQL Editor, poi tocca «Riprova ora». Fino ad allora il cardio previsto resta solo su questo dispositivo (quello svolto si salva normalmente).'
        : 'Schede, sessioni e cardio hanno tabelle proprie su Supabase e si salvano da soli.');
}
// Solo la parte allenamenti della pagina (#wk-set-main, settings.js): la sezione del Coach (#coach-set) resta
function refreshWkSettings() {
  const pg = $('settings-pg-allenamenti'), el = $('wk-set-main');
  if (pg && el && !pg.hidden && !(document.activeElement && el.contains(document.activeElement) && document.activeElement.tagName === 'SELECT')) el.innerHTML = wkSettingsHTML();
}
function wkSetDefaultRest(v) { const n = parseInt(v, 10); if (Number.isFinite(n)) wkSetPref('restDefault', Math.max(0, Math.min(600, n))); }
function wkToggleSound() { wkSetPref('sound', !wkPref('sound')); refreshWkSettings(); }
function wkToggleWakeDefault() {
  wkSetPref('wake', !wkPref('wake'));
  refreshWkSettings();
  wakeSync();
  if (curScreen === 'allenamenti') rerender();
}
async function wkSyncNow() {
  const b = $('wk-set-sync-btn'); if (b) { b.disabled = true; b.textContent = 'Sincronizzazione…'; }
  const ok = await wkRetryNow();
  showToast(ok ? 'Allenamenti sincronizzati' : WK.missing ? 'Tabelle allenamenti non trovate su Supabase' : 'Sincronizzazione non riuscita: i dati restano in locale', ok ? 'info' : 'error');
  refreshWkSettings();
  if (curScreen === 'allenamenti') renderAllenamenti('remote');
}

// Da chiamare una volta da app.js (bootstrap): listener della schermata e della sync allenamenti
let inited = false;
function initAllenamenti() {
  if (inited) return;
  inited = true;
  initWorkoutSync();
  document.addEventListener('visibilitychange', onVisibility);
  const sc = $('screen-allenamenti'); if (!sc) return;
  sc.addEventListener('click', onClick);
  sc.addEventListener('input', onInput);
  sc.addEventListener('change', onChange);
  sc.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('wk-num')) e.target.blur(); });
  sc.addEventListener('focusin', e => {
    const t = e.target;
    if (t.classList && t.classList.contains('wk-num')) setTimeout(() => { try { if (document.activeElement === t) t.select(); } catch (x) { } }, 0);
  });
  sc.addEventListener('focusout', () => { if (WKUI.pending) schedulePending(); });
  const down = () => { WKUI.pointerDown = true; WKUI.lastPointer = performance.now(); };
  const up = () => { WKUI.pointerDown = false; WKUI.lastPointer = performance.now(); };
  sc.addEventListener('pointerdown', down, { passive: true });
  sc.addEventListener('pointerup', up, { passive: true });
  sc.addEventListener('pointercancel', up, { passive: true });
}

export {
  setAllenamentiHooks, initAllenamenti, renderAllenamenti, wkOnRemote, wkOnStatus, wkScreenChanged, wkOnLogout, wkResetUI,
  wkUpdateBadge, wkSettingsHTML, wkSettingsRootVal, wkSetDefaultRest, wkToggleSound, wkToggleWakeDefault, wkSyncNow,
  wkOpenSegment, wkOpenDate
};
