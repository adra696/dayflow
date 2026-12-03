// Strato dati della schermata Allenamento della nuova UI (rotta #/allenamento, modulo 'allenamenti' di features.js).
//
// Riusa la logica della vecchia app senza copiarla: @legacy/allenamenti-data.js (funzioni pure) e
// @legacy/allenamenti-sync.js (cache WK + sync delle tabelle workout_plans / workout_sessions / cardio_logs, già avviata da
// lib/data.js: wkInitUser, wkLoadAll e gli hook setWkSyncHooks stanno lì). Non importa allenamenti.js, allenamenti-schede.js
// né allenamenti-timer.js (toccano il DOM della vecchia app): le azioni sono riscritte qui, uguali a quelle della vecchia
// schermata, e il recupero usa la stessa chiave localStorage 'dayflow_wk_rest' con la stessa forma (le due app la condividono).
//
// Ridisegno: ogni azione chiama bump() di lib/data.js (dataVersion cresce: anche la % di Oggi e il Calendario si
// aggiornano); i caricamenti remoti degli allenamenti fanno già bump() tramite l'hook onRemote registrato in data.js.
// Le schermate leggono dentro un $derived che dipende da $dataVersion, es. let g = $derived(($dataVersion, dayInfo(ds))).
//
// ── API ─────────────────────────────────────────────────────────────────────────────────────────────────
// Lettura:   dayInfo(ds, today?, now?)  vista di un giorno (stato, esercizi compatti, cardio, cosa si può fare)
//            exerciseLast(ds, nome)     "ultima volta" di un esercizio prima di ds ('' se mai fatto)
//            liveDs(today?)             giorno con la sessione in corso (oggi o ieri dopo mezzanotte) o null
//            viewSession(ds)            { s, stored } riga salvata o bozza dalla scheda della settimana
//            moveTargets(ds, today?)    i 7 giorni dopo per "Sposta a…" ({ ds, ok, error, note })
//            planLists()                { proposals, active, archived }
//            historyList(today?), historyDetail(ds)
//            curSetIdx(e), groupRange(esercizi, i), nextTarget(s, i), firstTarget(s), setsSummary(serie)
//            wkStatus()                 { status, missing, pending, noStato, noSposta }
// Sessione:  startSession(ds), completeSet(ds, ei), toggleSet(ds, ei, si), setSetValues(ds, ei, si, kg, reps),
//            finishSession(ds), reopenSession(ds), setRestDay(ds, on), pickPlan(ds, id),
//            moveTo(ds, toDs), undoMoveDay(ds), deleteDay(ds)
// Cardio:    addCardio(ds, form, stato), cardioDone(id, form), delCardio(id), cardioForm(c)
// Schede:    newDraft(), draftFromPlan(p), newExercise(d), toggleDay(d, g), dayConflicts(d), moveExercise(d, i, dir),
//            removeExercise(d, i), toggleJoin(d, i), addSet(d, i, dup), delSet(d, i, j), saveDraft(d),
//            archivePlan(id), restorePlan(id), deletePlan(id), discardProposal(id), acceptProposal(id)
// Recupero:  restGet(), restStart(sec, label, ds, ei, si, target), restAdd(sec), restClear(), restTick(now?, visible?),
//            restSanity()  (via il recupero se la sua sessione non è più in corso, es. eliminata dal Coach)
import { todayStr, bump, refreshSync } from './data.js';
import {
  WK, WK_REST_LS, wkUuid, wkPref, wkPending, wkPutPlan, wkDeletePlan, wkAcceptProposal, wkPutSession, wkDeleteSession,
  wkAddCardio, wkUpdateCardio, wkDelCardio, wkProposals, wkActivePlans,
} from '@legacy/allenamenti-sync.js';
import {
  PLAN_LIMITS, toMs, parseNum, normReps, normKg, fmtKg, planForDay, normalizePlan, validatePlan, supersetMarks,
  lastTimeFor, formatLastTime, sessionFromPlan, effectiveEnd, sessionStatus, isSessionActive, sessionStats,
  MOVE_MAX_DAYS, addDays, isMovedAway, isMovedHere, moveSource, moveCheck, buildMove, undoMove, isMoveOrphan, moveOriginOf,
  isCardioDone, splitCardio, cardioPlanStatus, cardioFromForm, restRemaining,
} from '@legacy/allenamenti-data.js';

const iso = () => new Date().toISOString();
const noonIso = ds => new Date(ds + 'T12:00:00').toISOString();
const history = () => Object.values(WK.sessions);
// stati di una sessione che contano come "allenamento fatto o iniziato" (Storico, Elimina)
const counts = st => st === 'in_corso' || st === 'finita' || st === 'abbandonata';

function changed() { bump(); refreshSync(); }
function put(ds, s) { wkPutSession(ds, s); changed(); }

// ── Sessione mostrata (come viewSession della vecchia schermata) ──
// Riga salvata, oppure (se manca o è vuota) la bozza dalla scheda del giorno con le serie precompilate dall'ultima volta.
// La bozza diventa una riga alla prima modifica (ensureStored + wkPutSession). Una partenza di spostamento si mostra sempre.
let DRAFT = null; // { key, s }
function viewSession(ds) {
  const st = WK.sessions[ds];
  const empty = st && !st.riposo && !st.inizio && !isMovedAway(st) && !(Array.isArray(st.esercizi) && st.esercizi.length);
  if (st && !empty) return { s: st, stored: true };
  const plan = planForDay(WK.plans, ds);
  if (!plan) return { s: null, stored: false };
  // la chiave cambia se cambia la scheda o lo storico (precompilazione "ultima volta")
  const key = `${WK.uid}|${ds}|${plan.id}|${plan.updated_at || ''}|${Object.keys(WK.sessions).length}`;
  if (!DRAFT || DRAFT.key !== key) DRAFT = { key, s: sessionFromPlan(plan, ds, history()) };
  return { s: DRAFT.s, stored: false };
}
function ensureStored(ds) {
  const v = viewSession(ds);
  if (v.s && !v.stored) DRAFT = null;
  return v.s;
}

// ── Superserie e serie ──
// Indice della prima serie non fatta di un esercizio (-1 = tutte fatte)
function curSetIdx(e) { return e && Array.isArray(e.serie) ? e.serie.findIndex(x => !x.fatto) : -1; }
// [inizio, fine] della superserie dell'esercizio i ([i, i] se è da solo)
function groupRange(esercizi, i) {
  const m = supersetMarks(esercizi);
  let a = i, b = i;
  if (!m[i]) return [i, i];
  while (a > 0 && (m[a] === 'centro' || m[a] === 'fine')) a--;
  while (b < m.length - 1 && (m[b] === 'inizio' || m[b] === 'centro')) b++;
  return [a, b];
}
const pending = (s, k) => curSetIdx(s.esercizi[k]) !== -1;
// Prossimo esercizio da fare dopo i: prima la sua superserie (dal primo con serie da fare), poi i successivi in giro.
function nextTarget(s, i) {
  const ex = s && Array.isArray(s.esercizi) ? s.esercizi : [];
  const n = ex.length;
  if (!n) return -1;
  const [a, b] = groupRange(ex, i);
  for (let k = a; k <= b; k++) if (pending(s, k)) return k;
  for (let d = 1; d <= n; d++) {
    const j = (b + d) % n;
    if (pending(s, j)) { const [ga] = groupRange(ex, j); for (let k = ga; k <= j; k++) if (pending(s, k)) return k; return j; }
  }
  return -1;
}
function firstTarget(s) {
  const ex = s && Array.isArray(s.esercizi) ? s.esercizi : [];
  for (let k = 0; k < ex.length; k++) if (pending(s, k)) return k;
  return ex.length ? 0 : -1;
}
// Serie di un esercizio in breve: uguali → { uniform: true, n, reps, kg }; diverse → { uniform: false, text: "50×12 · 55×10" }
function setsSummary(serie) {
  const list = Array.isArray(serie) ? serie : [];
  if (!list.length) return { uniform: true, n: 0, reps: 0, kg: 0 };
  const r0 = normReps(list[0].reps), k0 = normKg(list[0].kg);
  const uniform = list.every(x => normReps(x.reps) === r0 && normKg(x.kg) === k0);
  return uniform ? { uniform, n: list.length, reps: r0, kg: k0 } : { uniform, n: list.length, text: formatLastTime(list) };
}

// ── Vista di un giorno ──
function dayMode(ds, today) { return ds < today ? 'past' : ds > today ? 'future' : 'today'; }
function startMsOf(s) {
  const t = toMs(s && s.inizio);
  if (t != null) return t;
  let first = null;
  for (const e of (s && s.esercizi) || []) for (const x of e.serie || []) {
    const v = x.fatto ? toMs(x.ts) : null; if (v != null && (first == null || v < first)) first = v;
  }
  return first;
}
// Ultima sessione finita prima di ds con la stessa scheda (id o nome) → { ds, stats } o null
function lastSameSession(ds, s) {
  let best = null;
  for (const x of Object.values(WK.sessions)) {
    if (!x || typeof x.data !== 'string' || !(x.data < ds) || (best && x.data <= best.data)) continue;
    const same = (s.scheda_id && x.scheda_id === s.scheda_id) || (s.scheda_nome && x.scheda_nome === s.scheda_nome);
    if (same && sessionStatus(x) === 'finita') best = x;
  }
  return best ? { ds: best.data, stats: sessionStats(best) } : null;
}
function exerciseRows(s, ds, withLast) {
  const ex = Array.isArray(s.esercizi) ? s.esercizi : [];
  const marks = supersetMarks(ex);
  const hist = withLast ? history() : null;
  return ex.map((e, i) => {
    const serie = Array.isArray(e.serie) ? e.serie : [];
    const plan = setsSummary(serie);
    let last = '';
    if (withLast) {
      // "ultima volta" solo se dice qualcosa di diverso da quello che c'è già scritto
      const lt = lastTimeFor(e.nome, hist, ds);
      const txt = lt ? formatLastTime(lt) : '';
      if (txt && txt !== formatLastTime(serie)) last = txt;
    }
    return {
      i, nome: e.nome || '', mark: marks[i], sets: plan, last,
      done: serie.filter(x => x.fatto).length, total: serie.length,
    };
  });
}
function dayInfo(ds, today = todayStr(), now = Date.now()) {
  const { s, stored } = viewSession(ds);
  const mode = dayMode(ds, today);
  const st = sessionStatus(s, now);
  let state;
  if (!s) state = 'none';
  else if (st === 'riposo') state = 'rest';
  else if (st === 'spostata') state = 'moved';
  else if (st === 'in_corso') state = 'live';
  else if (st === 'finita') state = 'done';
  else if (st === 'abbandonata') state = 'abandoned';
  else state = mode === 'future' ? 'planned' : mode === 'past' ? 'missed' : 'todo';
  const notStarted = state === 'todo' || state === 'planned' || state === 'missed';
  const exercises = s && !s.riposo && !isMovedAway(s) ? exerciseRows(s, ds, notStarted) : [];
  const active = wkActivePlans();
  const targets = (notStarted || state === 'none') && mode !== 'past' ? moveTargets(ds, today) : [];
  return {
    ds, mode, state, stored, session: s,
    name: (s && s.scheda_nome) || '',
    exercises,
    nSets: exercises.reduce((n, e) => n + e.total, 0),
    supersets: exercises.filter(e => e.mark === 'inizio').length,
    stats: s ? sessionStats(s, now) : null,
    start: s ? startMsOf(s) : null,
    last: notStarted && s ? lastSameSession(ds, s) : null,
    movedTo: state === 'moved' ? s.spostata_a : null,
    movedFrom: s && isMovedHere(s) ? s.spostata_da : null,
    orphan: state === 'moved' && isMoveOrphan(ds, WK.sessions),
    moveOrigin: moveOriginOf(ds, WK.sessions),
    cardio: splitCardio(WK.cardio, ds),
    canMove: targets.some(x => x.ok),
    canPick: (notStarted || state === 'none' || state === 'rest') && active.length > 0,
    canRest: notStarted || state === 'none',
    canDelete: stored && counts(st),
    canStart: state === 'todo' && exercises.length > 0,
    canCardioDone: mode !== 'future',
    canCardioPlan: mode !== 'past',
  };
}
// "Ultima volta" di un esercizio prima di ds ("50×12 · 55×10") o ''
function exerciseLast(ds, nome) {
  const lt = nome ? lastTimeFor(nome, history(), ds) : null;
  return lt ? formatLastTime(lt) : '';
}
function liveDs(today = todayStr()) {
  for (const ds of [today, addDays(today, -1)]) { const s = WK.sessions[ds]; if (s && isSessionActive(s)) return ds; }
  return null;
}

// ── Sessione: azioni ──
function startSession(ds) {
  if (ds !== todayStr()) return false;
  const s = ensureStored(ds);
  if (!s || !Array.isArray(s.esercizi) || !s.esercizi.length) return false;
  if (!isSessionActive(s)) s.inizio = iso(); // "Riprendi" su una sessione in corso tiene il suo inizio
  s.fine = null; s.riposo = false;
  put(ds, s);
  return true;
}
// Segna/toglie una serie (come toggleSet della vecchia schermata). Oggi o sessione in corso: con l'orario vero, il primo
// tap avvia la sessione. Giorno passato: correzione senza orari, la sessione risulta chiusa (fine esplicita).
// Il recupero NON parte qui: lo decide completeSet (vista in corso). Ritorna true se la serie ora è fatta.
function toggleSet(ds, ei, si) {
  const today = todayStr();
  if (ds > today) return false;
  const s = ensureStored(ds); if (!s) return false;
  const e = s.esercizi[ei], x = e && Array.isArray(e.serie) ? e.serie[si] : null;
  if (!x) return false;
  const live = isSessionActive(s) || ds === today;
  if (!x.fatto) {
    if (!live) {
      const end = effectiveEnd(s);
      x.fatto = true; x.ts = null;
      if (!s.inizio) s.inizio = noonIso(ds);
      if (!s.fine) s.fine = typeof end === 'number' ? new Date(end).toISOString() : s.inizio;
    } else {
      const now = iso();
      x.fatto = true; x.ts = now;
      if (!s.inizio) s.inizio = now;
      s.riposo = false;
    }
  } else {
    x.fatto = false; x.ts = null;
    const r = restGet();
    if (r && r.ds === ds && r.e === ei && r.s === si) restClear();
  }
  put(ds, s);
  return x.fatto;
}
// "Fatta ✓": segna la serie corrente dell'esercizio ei e dice cosa viene dopo.
//   { kind: 'all' }                       tutte le serie fatte
//   { kind: 'partner', goto }             superserie: subito il prossimo esercizio del gruppo, niente recupero
//   { kind: 'rest', sec, target }         recupero avviato (dayflow_wk_rest), poi target
//   { kind: 'next', target }              recupero 0 s o giorno passato: si va avanti
function completeSet(ds, ei) {
  const { s } = viewSession(ds);
  if (!s) return null;
  const si = curSetIdx(s.esercizi[ei]);
  if (si === -1) return null;
  if (!toggleSet(ds, ei, si)) return null;
  const cur = WK.sessions[ds];
  const ex = cur.esercizi;
  if (ex.every(e => curSetIdx(e) === -1)) return { kind: 'all' };
  const [, b] = groupRange(ex, ei);
  for (let k = ei + 1; k <= b; k++) if (curSetIdx(ex[k]) !== -1) return { kind: 'partner', goto: k };
  const target = nextTarget(cur, ei);
  const rec = Number(ex[ei].recupero) || 0;
  if (ds === todayStr() && isSessionActive(cur) && rec > 0) {
    restStart(rec, ex[ei].nome || '', ds, ei, si, target);
    return { kind: 'rest', sec: rec, target };
  }
  return { kind: 'next', target };
}
// Carico/ripetizioni della serie si e delle successive non fatte dello stesso esercizio (kg 0 = corpo libero)
function setSetValues(ds, ei, si, kg, reps) {
  if (ds > todayStr()) return false;
  const s = ensureStored(ds); if (!s) return false;
  const e = s.esercizi[ei]; if (!e) return false;
  const k = normKg(kg, NaN), r = normReps(reps, NaN);
  if (!Number.isFinite(k) || !Number.isFinite(r)) return false;
  e.serie.forEach((x, j) => { if (j >= si && !x.fatto) { x.kg = k; x.reps = r; } });
  put(ds, s);
  return true;
}
function finishSession(ds) {
  const s = WK.sessions[ds]; if (!s) return false;
  s.fine = iso();
  const r = restGet(); if (r && r.ds === ds) restClear();
  put(ds, s);
  return true;
}
function reopenSession(ds) {
  const s = WK.sessions[ds]; if (!s) return false;
  s.fine = null;
  put(ds, s);
  return true;
}
// Riposo sì/no. Sull'arrivo di uno spostamento (la UI chiede conferma prima) si annulla lo spostamento: via la riga della
// partenza (torna alla sua scheda) e l'arrivo diventa una riga di riposo pulita.
function setRestDay(ds, on) {
  let s = WK.sessions[ds];
  if (on) {
    const from = moveOriginOf(ds, WK.sessions);
    if (from) { wkDeleteSession(from); s = null; }
    if (!s) s = { data: ds, scheda_id: null, scheda_nome: '', inizio: null, fine: null, riposo: true, nota: '', esercizi: [], spostata_a: null, spostata_da: null };
    else s.riposo = true;
  } else { if (!s) return false; s.riposo = false; }
  DRAFT = null;
  put(ds, s);
  return true;
}
// "Cambia scheda": la scheda id solo per quel giorno (non se la sessione ha già serie fatte)
function pickPlan(ds, id) {
  const plan = WK.plans.find(p => p.id === id);
  if (!plan) return false;
  const cur = WK.sessions[ds];
  if (cur && counts(sessionStatus(cur)) && sessionStats(cur).serieFatte) return false;
  const next = sessionFromPlan(plan, ds, history());
  if (isMovedHere(cur)) next.spostata_da = cur.spostata_da;
  DRAFT = null;
  put(ds, next);
  return true;
}
// "Sposta a…": i 7 giorni dopo (non nel passato). note = { kind: 'free' | 'rest' | 'replace', name }
function moveTargets(ds, today = todayStr()) {
  const out = [];
  for (let i = 1; i <= MOVE_MAX_DAYS; i++) {
    const to = addDays(ds, i);
    if (to < today) continue;
    const check = moveCheck(ds, to, today, WK.sessions, WK.plans);
    let note = null;
    if (check.ok) {
      const t = WK.sessions[to];
      if (t && t.riposo) note = { kind: 'rest', name: '' };
      else {
        const src = moveSource(to, WK.sessions, WK.plans);
        const nm = src ? (src.kind === 'plan' ? src.plan.nome : src.row.scheda_nome) : '';
        note = src ? { kind: 'replace', name: nm } : { kind: 'free', name: '' };
      }
    }
    out.push({ ds: to, ok: check.ok, error: check.error, note });
  }
  return out;
}
function moveTo(ds, toDs) {
  const r = buildMove(ds, toDs, todayStr(), WK.sessions, WK.plans, history());
  if (!r) return false;
  wkPutSession(ds, r.from);
  wkPutSession(toDs, r.to);
  DRAFT = null;
  changed();
  return true;
}
// "Annulla spostamento" dalla partenza: { ok, both } (both = anche l'arrivo è stato tolto)
function undoMoveDay(ds) {
  const u = undoMove(ds, WK.sessions);
  if (!u) return { ok: false, both: false };
  const orphan = isMoveOrphan(ds, WK.sessions);
  u.del.forEach(d => wkDeleteSession(d));
  DRAFT = null;
  changed();
  return { ok: true, both: u.del.length > 1 || orphan, to: u.to };
}
// "Elimina allenamento": la riga del giorno (il cardio resta); su un arrivo anche la partenza, che torna alla sua scheda
function deleteDay(ds) {
  const s = WK.sessions[ds]; if (!s) return false;
  const from = moveOriginOf(ds, WK.sessions);
  const r = restGet();
  if (r && r.ds === ds) restClear();
  if (from) wkDeleteSession(from);
  wkDeleteSession(ds);
  DRAFT = null;
  changed();
  return true;
}

// ── Cardio ──
const CARDIO_TIPI = ['Corsa', 'Camminata', 'Bici', 'Cyclette', 'Nuoto', 'Ellittica', 'Vogatore', 'Tapis roulant'];
// Riga cardio → campi del modulo (testi)
function cardioForm(c) {
  return c
    ? { tipo: c.tipo || '', min: c.min != null ? String(c.min) : '', km: c.km != null && c.km !== '' ? fmtKg(c.km) : '', kcal: c.kcal != null ? String(c.kcal) : '', nota: c.nota || '' }
    : { tipo: '', min: '', km: '', kcal: '', nota: '' };
}
// stato 'fatto' (oggi/passato) | 'previsto' (oggi/futuro) → 'ok' | 'empty' | 'date'
function addCardio(ds, form, stato = 'fatto') {
  const today = todayStr();
  if (stato === 'previsto' ? ds < today : ds > today) return 'date';
  const row = cardioFromForm(form, stato);
  if (!row) return 'empty';
  wkAddCardio(Object.assign({ data: ds }, row));
  changed();
  return 'ok';
}
// Un previsto diventa fatto con i valori del modulo (stessa riga, upsert su id) → 'ok' | 'empty' | 'missing' | 'date'
function cardioDone(id, form) {
  const c = WK.cardio.find(x => x.id === id);
  if (!c) return 'missing';
  if (c.data > todayStr()) return 'date';
  const row = cardioFromForm(form, 'fatto');
  if (!row) return 'empty';
  if (!wkUpdateCardio(id, row)) return 'missing';
  changed();
  return 'ok';
}
function delCardio(id) { wkDelCardio(id); changed(); return true; }

// ── Schede ──
const byCreated = (a, b) => String(a.created_at || '').localeCompare(String(b.created_at || ''));
function planLists() {
  return {
    proposals: wkProposals().sort(byCreated),
    active: wkActivePlans().sort(byCreated),
    archived: WK.plans.filter(p => p.stato === 'archiviata').sort(byCreated).reverse(),
  };
}
const nSerie = p => (p.esercizi || []).reduce((n, e) => n + (Array.isArray(e.serie) ? e.serie.length : 0), 0);

// Bozza dell'editor: i numeri restano testo finché non si salva ("62,5", campi vuoti); validatePlan li controlla.
function newExercise(d) {
  const used = new Set(d.esercizi.map(e => e.id));
  let k = 1; while (used.has('e' + k)) k++;
  return { id: 'e' + k, nome: '', gruppo: null, recupero: String(wkPref('restDefault')), nota: '', serie: [{ reps: '', kg: '' }] };
}
function newDraft() {
  const d = { id: wkUuid(), isNew: true, nome: '', giorni: [], stato: 'attiva', fonte: 'app', nota_coach: null, created_at: null, esercizi: [] };
  d.esercizi.push(newExercise(d));
  return d;
}
function draftFromPlan(p) {
  return {
    id: p.id, isNew: false, nome: p.nome, giorni: [...p.giorni], stato: p.stato, fonte: p.fonte, nota_coach: p.nota_coach, created_at: p.created_at,
    esercizi: p.esercizi.map(e => ({
      id: e.id, nome: e.nome, gruppo: e.gruppo, recupero: String(e.recupero ?? ''), nota: e.nota || '',
      serie: e.serie.map(s => ({ reps: String(s.reps ?? ''), kg: s.kg ? fmtKg(s.kg) : '' })),
    })),
  };
}
function toggleDay(d, g) {
  d.giorni = d.giorni.includes(g) ? d.giorni.filter(x => x !== g) : [...d.giorni, g].sort((a, b) => a - b);
}
// Giorni scelti già usati da un'altra scheda attiva: [{ g, plan }]
function dayConflicts(d) {
  if (d.stato !== 'attiva') return [];
  const out = [];
  for (const g of d.giorni) {
    const other = wkActivePlans().find(p => p.id !== d.id && p.giorni.includes(g));
    if (other) out.push({ g, plan: other });
  }
  return out;
}
function nextGroup(d) {
  const used = new Set(d.esercizi.map(e => e.gruppo).filter(Boolean));
  for (let i = 0; i < 26; i++) { const g = String.fromCharCode(65 + i); if (!used.has(g)) return g; }
  return 'S' + Date.now().toString(36).slice(-4);
}
// un gruppo che nessun vicino condivide non è più superserie
function cleanupGroups(d) {
  const marks = supersetMarks(d.esercizi);
  d.esercizi.forEach((x, k) => { if (x.gruppo && !marks[k]) x.gruppo = null; });
}
// "Unisci al precedente" / "Separa dal precedente" (come toggleJoin della vecchia app)
function toggleJoin(d, i) {
  const e = d.esercizi[i], prev = d.esercizi[i - 1];
  if (!e || !prev) return;
  if (e.gruppo && e.gruppo === prev.gruppo) {
    const old = e.gruppo;
    const next = d.esercizi[i + 1] && d.esercizi[i + 1].gruppo === old ? nextGroup(d) : null;
    for (let k = i; k < d.esercizi.length && d.esercizi[k].gruppo === old; k++) d.esercizi[k].gruppo = next;
    if (!next) e.gruppo = null;
  } else {
    if (!prev.gruppo) prev.gruppo = nextGroup(d);
    e.gruppo = prev.gruppo;
  }
  const count = {};
  d.esercizi.forEach(x => { if (x.gruppo) count[x.gruppo] = (count[x.gruppo] || 0) + 1; });
  d.esercizi.forEach(x => { if (x.gruppo && count[x.gruppo] < 2) x.gruppo = null; });
}
function joinedToPrev(d, i) { return i > 0 && !!d.esercizi[i].gruppo && d.esercizi[i].gruppo === d.esercizi[i - 1].gruppo; }
function addExercise(d) { if (d.esercizi.length >= PLAN_LIMITS.esercizi) return false; d.esercizi.push(newExercise(d)); return true; }
function moveExercise(d, i, dir) {
  const k = i + dir;
  if (k < 0 || k >= d.esercizi.length) return false;
  [d.esercizi[i], d.esercizi[k]] = [d.esercizi[k], d.esercizi[i]];
  cleanupGroups(d);
  return true;
}
function removeExercise(d, i) { if (!d.esercizi[i]) return false; d.esercizi.splice(i, 1); cleanupGroups(d); return true; }
function addSet(d, i, dup = false) {
  const e = d.esercizi[i]; if (!e || e.serie.length >= PLAN_LIMITS.serie) return false;
  const last = e.serie[e.serie.length - 1];
  e.serie.push(dup && last ? { reps: last.reps, kg: last.kg } : { reps: '', kg: last ? last.kg : '' });
  return true;
}
function delSet(d, i, j) { const e = d.esercizi[i]; if (!e || e.serie.length <= 1) return false; e.serie.splice(j, 1); return true; }
function draftToPlan(d) {
  return {
    id: d.id, nome: d.nome, giorni: d.giorni, stato: d.stato, fonte: d.fonte, nota_coach: d.nota_coach, created_at: d.created_at || undefined,
    esercizi: d.esercizi.map(e => ({
      id: e.id, nome: e.nome, gruppo: e.gruppo || null, recupero: String(e.recupero).trim() === '' ? null : String(e.recupero).trim(), nota: e.nota,
      serie: e.serie.map(s => ({ reps: String(s.reps).trim(), kg: String(s.kg).trim() === '' ? null : String(s.kg).trim() })),
    })),
  };
}
// Toglie i giorni di plan dalle altre schede attive ("una sola scheda per giorno") → quante schede cambiate
function moveDaysFrom(plan) {
  if (plan.stato !== 'attiva' || !plan.giorni.length) return 0;
  let n = 0;
  wkActivePlans().forEach(o => {
    if (o.id === plan.id || !o.giorni.some(g => plan.giorni.includes(g))) return;
    wkPutPlan(Object.assign({}, o, { giorni: o.giorni.filter(g => !plan.giorni.includes(g)) }));
    n++;
  });
  return n;
}
// → { ok, errors (testi di validatePlan, in italiano), moved }
function saveDraft(d) {
  const raw = draftToPlan(d);
  const v = validatePlan(raw);
  if (!v.ok) return { ok: false, errors: v.errors, moved: 0 };
  const plan = normalizePlan(raw);
  const moved = moveDaysFrom(plan);
  wkPutPlan(plan);
  changed();
  return { ok: true, errors: [], moved, id: plan.id };
}
function findPlan(id) { return WK.plans.find(p => p.id === id) || null; }
function archivePlan(id) { const p = findPlan(id); if (!p) return false; wkPutPlan(Object.assign({}, p, { stato: 'archiviata' })); changed(); return true; }
function discardProposal(id) { return archivePlan(id); }
// → numero di schede da cui sono stati tolti giorni, o -1 se non trovata
function restorePlan(id) {
  const p0 = findPlan(id); if (!p0) return -1;
  const p = Object.assign({}, p0, { stato: 'attiva' });
  const moved = moveDaysFrom(p);
  wkPutPlan(p);
  changed();
  return moved;
}
function deletePlan(id) { if (!findPlan(id)) return false; wkDeletePlan(id); changed(); return true; }
// → Promise<{ ok, error?: 'offline' | 'pending' | 'server' }>
async function acceptProposal(id) {
  const r = await wkAcceptProposal(id);
  changed();
  return r;
}

// ── Storico ──
// Giorni con una sessione iniziata o cardio fatto, fino a oggi, più recenti in alto
function historyList(today = todayStr()) {
  const dates = new Set();
  for (const [ds, s] of Object.entries(WK.sessions)) if (counts(sessionStatus(s))) dates.add(ds);
  WK.cardio.forEach(c => { if (c.data && isCardioDone(c)) dates.add(c.data); });
  return [...dates].filter(ds => ds <= today).sort().reverse().map(ds => {
    const s = WK.sessions[ds], st = s ? sessionStatus(s) : 'nessuna';
    const cardio = splitCardio(WK.cardio, ds).fatti;
    const has = counts(st);
    return {
      ds, session: has, status: st, name: has ? s.scheda_nome || '' : '',
      stats: has ? sessionStats(s) : null,
      cardio: cardio.map(c => c.tipo || ''),
    };
  });
}
function historyDetail(ds) {
  const s = WK.sessions[ds], st = s ? sessionStatus(s) : 'nessuna';
  const has = counts(st);
  return {
    ds, session: has, status: st, name: has ? s.scheda_nome || '' : '',
    stats: has ? sessionStats(s) : null,
    exercises: has ? s.esercizi.map((e, i) => ({ i, nome: e.nome || '', mark: supersetMarks(s.esercizi)[i], serie: (e.serie || []).map(x => ({ kg: normKg(x.kg), reps: normReps(x.reps), fatto: !!x.fatto })) })) : [],
    cardio: splitCardio(WK.cardio, ds).fatti,
  };
}

// ── Recupero (stessa chiave e forma della vecchia app: { endsAt, dur, label, ds, e, s, notified, doneAt } + target) ──
// Letto ogni volta da localStorage: il logout (wkLogoutData) o l'altra app possono toglierlo in qualunque momento.
function restGet() {
  try { const r = JSON.parse(localStorage.getItem(WK_REST_LS) || 'null'); return r && typeof r.endsAt === 'number' ? r : null; } catch { return null; }
}
function restSave(r) { try { if (r) localStorage.setItem(WK_REST_LS, JSON.stringify(r)); else localStorage.removeItem(WK_REST_LS); } catch { /* pieno */ } }
function restStart(sec, label, ds, ei, si, target = -1) {
  const r = { endsAt: Date.now() + sec * 1000, dur: sec, label, ds, e: ei, s: si, notified: null, doneAt: 0, target };
  restSave(r);
  return r;
}
function restAdd(sec) {
  const r = restGet(); if (!r) return null;
  const now = Date.now();
  if (r.endsAt <= now) { r.endsAt = now + sec * 1000; r.dur = sec; r.notified = null; }
  else { r.endsAt += sec * 1000; r.dur += sec; }
  restSave(r);
  return r;
}
function restClear() { restSave(null); }
// Stato del recupero a ogni tick → { mode: 'off'|'run'|'done'|'late', secs, frac, overSecs, r, alarm }
// Fine vista con l'app aperta (≤2 s di ritardo) → 'done' (alarm = true una volta sola: suono + flash), dura 1,9 s.
// Fine scoperta al rientro → 'late' ("Recupero finito da N s") finché non si tocca OK (max 10 min).
const REST_DONE_MS = 1900;
function restTick(now = Date.now(), visible = true) {
  const r = restGet();
  if (!r) return { mode: 'off', secs: 0, frac: 0, overSecs: 0, r: null, alarm: false };
  const rem = restRemaining(r.endsAt, now);
  if (!rem.done) return { mode: 'run', secs: rem.secs, frac: Math.max(0, Math.min(1, rem.ms / ((r.dur || 1) * 1000))), overSecs: 0, r, alarm: false };
  let alarm = false;
  if (!r.notified) {
    r.notified = visible && rem.overSecs <= 2 ? 'live' : 'late';
    r.doneAt = now;
    restSave(r);
    alarm = r.notified === 'live';
  }
  let mode = r.notified === 'live' ? (now - r.doneAt > REST_DONE_MS ? 'off' : 'done') : (rem.overSecs > 600 ? 'off' : 'late');
  if (mode === 'off') restClear();
  return { mode, secs: 0, frac: 0, overSecs: rem.overSecs, r, alarm };
}
// Dopo un caricamento remoto: la sessione del recupero non è più in corso (eliminata o chiusa altrove) → via il recupero
function restSanity() {
  const r = restGet();
  if (r && !isSessionActive(WK.sessions[r.ds] || null)) { restClear(); return true; }
  return false;
}

// ── Stato della sync delle tabelle allenamenti ──
function wkStatus() {
  return { status: WK.sync.status, missing: !!WK.missing, pending: WK.uid ? wkPending() : 0, noStato: !!WK.noStato, noSposta: !!WK.noSposta };
}

export {
  CARDIO_TIPI, PLAN_LIMITS, REST_DONE_MS,
  viewSession, dayInfo, liveDs, exerciseLast, moveTargets, planLists, nSerie, historyList, historyDetail, wkStatus,
  curSetIdx, groupRange, nextTarget, firstTarget, setsSummary, startMsOf,
  startSession, toggleSet, completeSet, setSetValues, finishSession, reopenSession, setRestDay, pickPlan, moveTo, undoMoveDay, deleteDay,
  cardioForm, addCardio, cardioDone, delCardio, cardioPlanStatus, parseNum, fmtKg, normKg, normReps,
  newDraft, draftFromPlan, newExercise, toggleDay, dayConflicts, toggleJoin, joinedToPrev, addExercise, moveExercise, removeExercise,
  addSet, delSet, saveDraft, archivePlan, restorePlan, deletePlan, discardProposal, acceptProposal, findPlan,
  restGet, restStart, restAdd, restClear, restTick, restSanity,
};
