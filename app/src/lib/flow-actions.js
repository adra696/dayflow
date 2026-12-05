// Logica pura (senza rete) di Flow sulle giornate: cosa l'app manda a Flow, i numeri della settimana, le azioni che
// Flow propone e che l'app esegue con le stesse funzioni dei tocchi dell'utente (stessa coda di sincronizzazione),
// con il loro Annulla. Design: docs/superpowers/specs/2026-12-05-flow-giornate-design.md.
//
// ── API ────────────────────────────────────────────────────────────────────────────────────────────────
// buildFlowContext(today, { allenamenti }) → { oggi, allenamenti, abitudini, giorni, settimana }
//   abitudini [{ id, nome, freq, obiettivo? }]; giorni = da ieri a oggi+7, solo quelli con qualcosa (oggi sempre):
//   [{ data, impegni: [{ id, titolo, tipo, ora|null, durata, tutto, fatto }], compiti: [{ t, fatto }],
//   abitudini: { id: 'fatta'|'saltata' }, allenamento?: { stato, nome } }]; settimana = i 7 giorni prima di oggi
//   [{ data, pct|null, fatte, totali }]. Testi tagliati a 80 caratteri.
// weekStats(today, { allenamenti }) → [{ n, l }] (l = chiave i18n) per la WeekCard
//
// Azioni (come le manda il server e come restano in coach_messages.azioni):
//   { tipo: 'impegno', id, data, titolo, ora: 'HH:MM'|null, durata, tuttoIlGiorno, tipoEvento: 'impegno'|'scadenza' }
//   { tipo: 'compito', id, data, testo }   { tipo: 'abitudine', id, data, abitudine_id, nome, stato: 'fatta'|'saltata' }
//   { tipo: 'allenamento_sposta', id, da, a, titolo }   { tipo: 'proposta_giornata', id, data, titolo, righe }
//   { tipo: 'settimana', id, consiglio }   + i tipi del Coach (proposta, nota, scheda, allenamento, spostamento, cardio)
// normalizeFlowAction(a) → azione|null (tipo sconosciuto → null); normalizeFlowActions(list) → azione[]
// isImmediate(a) → true per impegno, compito, abitudine, allenamento_sposta (applicate subito, con Annulla)
// applyAction(a) → { ok: true, undo } | { ok: false, reason: 'habit'|'full'|'date'|'workout'|'bad' }
// undoAction(undo) → { ok: true } | { ok: false, reason: 'changed' } (annulla solo se è ancora come l'ha lasciato Flow)
//
// Proposta della giornata: righe (Riga) =
//   { op: 'compito_aggiungi', data, testo } | { op: 'compito_sposta', da, a, testo } (testo confrontato senza spazi e maiuscole)
//   | { op: 'abitudine_salta', data, abitudine_id, nome } | { op: 'impegno_sposta', evento_id, da, a, ora|null }
//   | { op: 'allenamento_sposta', da, a, titolo }
// rowLabel(r) → { key, params } (chiave i18n flow.row.*; le date restano YYYY-MM-DD, le formatta la card)
// checkRow(r) → { ok, reason? } sui dati di adesso: reason 'gone'|'done'|'habit'|'full'|'workout'|'date'|'bad'
// applyRows(rows) → { results: [{ ok, reason? }], undo: [] } (righe non più valide saltate; max 3 compiti nuovi → 'limit')
// undoRows(undo) → { ok, changed } (al contrario; le righe cambiate nel frattempo restano e si contano)
// isProposalLive(msg, msgs, today) → true solo se msg è l'ultima risposta di Flow ed è di oggi
import { getS, getDay, calcPct, offsetDate, activeHabits, saveEvento, deleteEvento, toggleHabit, toggleHabitSkip } from './data.js';
import { carryIn, removeTask, setTask, BASE_TASKS, moveWorkout, undoMoveWorkout } from './pianifica-data.js';
import { dayInfo, moveTargets } from './allenamento-data.js';
import { normalizeAction } from '@legacy/coach-data.js';
import { isOn } from './features.js';
import { WK } from '@legacy/allenamenti-sync.js';

const TXT_MAX = 80;
const cut = (s, n = TXT_MAX) => String(s ?? '').slice(0, n);
const filled = s => String(s ?? '').trim() !== '';
const workoutsOn = on => !!on && isOn('allenamenti') && !!WK.uid;

const WK_STATE = { rest: 'riposo', moved: 'spostato', live: 'in_corso', done: 'fatto', todo: 'scheda', planned: 'scheda', missed: 'scheda' };
function workoutOf(ds, today) {
  let info;
  try { info = dayInfo(ds, today); } catch { return null; }
  const stato = WK_STATE[info.state];
  return stato ? { stato, nome: cut(info.name) } : null;
}

function dayCtx(ds, today, withWk) {
  const day = getS().days[ds];
  const out = { data: ds, impegni: [], compiti: [], abitudini: {} };
  if (day) {
    getDay(ds); // normalizza (eventi, array dei compiti) senza toccare il timestamp
    out.impegni = (day.eventi || []).map(e => ({
      id: e.id, titolo: cut(e.titolo), tipo: e.tipo, ora: e.tuttoIlGiorno ? null : e.ora || null,
      durata: e.durata, tutto: !!e.tuttoIlGiorno, fatto: !!e.completato,
    }));
    const a = day.attivitaDelGiorno;
    out.compiti = a.compiti.map((t, i) => ({ t: cut(t.trim()), fatto: !!a.completatiTask[i] })).filter(x => x.t);
    for (const h of activeHabits()) {
      const r = day.abitudini[h.id] || {};
      if (r.saltato) out.abitudini[h.id] = 'saltata';
      else if (r.completato) out.abitudini[h.id] = 'fatta';
    }
  }
  if (withWk) { const w = workoutOf(ds, today); if (w) out.allenamento = w; }
  return out;
}
const hasContent = g => g.impegni.length || g.compiti.length || Object.keys(g.abitudini).length || g.allenamento;

function weekDay(ds) {
  const day = getS().days[ds];
  let fatte = 0, totali = 0;
  if (day) {
    for (const h of activeHabits()) {
      const r = day.abitudini[h.id] || {};
      if (r.saltato) continue;
      totali++; if (r.completato) fatte++;
    }
  }
  return { data: ds, pct: calcPct(ds), fatte, totali };
}

function buildFlowContext(today, { allenamenti = false } = {}) {
  const withWk = workoutsOn(allenamenti);
  const giorni = [];
  for (let n = -1; n <= 7; n++) {
    const ds = offsetDate(today, n);
    const g = dayCtx(ds, today, withWk);
    if (ds === today || hasContent(g)) giorni.push(g);
  }
  const settimana = [];
  for (let n = -7; n <= -1; n++) settimana.push(weekDay(offsetDate(today, n)));
  return {
    oggi: today,
    allenamenti: withWk,
    abitudini: activeHabits().map(h => ({
      id: h.id, nome: cut(h.nome), freq: h.frequenza,
      ...(h.frequenza === 'settimanale' && h.targetSettimanale ? { obiettivo: h.targetSettimanale } : {}),
    })),
    giorni,
    settimana,
  };
}

function weekStats(today, { allenamenti = false } = {}) {
  let pctSum = 0, pctN = 0, hDone = 0, hTot = 0, tDone = 0, tTot = 0, wDone = 0;
  const withWk = workoutsOn(allenamenti);
  for (let n = -7; n <= -1; n++) {
    const ds = offsetDate(today, n);
    const w = weekDay(ds);
    if (w.pct !== null) { pctSum += w.pct; pctN++; }
    hDone += w.fatte; hTot += w.totali;
    const day = getS().days[ds];
    if (day) {
      const a = day.attivitaDelGiorno;
      a.compiti.forEach((t, i) => { if (filled(t)) { tTot++; if (a.completatiTask[i]) tDone++; } });
    }
    if (withWk) { const wk = workoutOf(ds, today); if (wk && wk.stato === 'fatto') wDone++; }
  }
  const stats = [
    { n: pctN ? Math.round(pctSum / pctN) + '%' : '–', l: 'flow.week.pct' },
    { n: `${hDone}/${hTot}`, l: 'flow.week.habits' },
    { n: `${tDone}/${tTot}`, l: 'flow.week.tasks' },
  ];
  if (withWk) stats.push({ n: String(wDone), l: 'flow.week.workouts' });
  return stats;
}

// ── Azioni immediate ──
const DS_RE = /^\d{4}-\d{2}-\d{2}$/;
const ORA_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const TITLE_MAX = 120;
const IMMEDIATE = ['impegno', 'compito', 'abitudine', 'allenamento_sposta'];
const str = v => (typeof v === 'string' ? v : v == null ? '' : String(v));
const okDs = v => DS_RE.test(str(v)) ? str(v) : '';

function normalizeFlowAction(a) {
  if (!a || typeof a !== 'object') return null;
  const id = str(a.id).trim();
  switch (a.tipo) {
    case 'impegno': {
      const ora = ORA_RE.test(str(a.ora)) ? str(a.ora) : null;
      const durata = Number.isFinite(+a.durata) && +a.durata > 0 ? Math.min(Math.round(+a.durata), 24 * 60) : 60;
      return { tipo: 'impegno', id, data: okDs(a.data), titolo: str(a.titolo).trim().slice(0, TITLE_MAX), ora, durata,
        tuttoIlGiorno: !ora || !!a.tuttoIlGiorno, tipoEvento: a.tipoEvento === 'scadenza' ? 'scadenza' : 'impegno' };
    }
    case 'compito': return { tipo: 'compito', id, data: okDs(a.data), testo: str(a.testo).trim().slice(0, TITLE_MAX) };
    case 'abitudine': return { tipo: 'abitudine', id, data: okDs(a.data), abitudine_id: str(a.abitudine_id), nome: str(a.nome).trim().slice(0, TITLE_MAX),
      stato: a.stato === 'saltata' ? 'saltata' : 'fatta' };
    case 'allenamento_sposta': return { tipo: 'allenamento_sposta', id, da: okDs(a.da), a: okDs(a.a), titolo: str(a.titolo).trim().slice(0, TITLE_MAX) };
    case 'proposta_giornata': return { tipo: 'proposta_giornata', id, data: okDs(a.data), titolo: str(a.titolo).trim().slice(0, TITLE_MAX),
      righe: Array.isArray(a.righe) ? a.righe.filter(r => r && typeof r === 'object') : [] };
    case 'settimana': return { tipo: 'settimana', id, consiglio: str(a.consiglio).trim().slice(0, 400) };
    default: return normalizeAction(a);
  }
}
function normalizeFlowActions(list) { return Array.isArray(list) ? list.map(normalizeFlowAction).filter(Boolean) : []; }
function isImmediate(a) { return !!a && IMMEDIATE.includes(a.tipo); }

function habitRecOf(ds, hid) {
  const r = (getS().days[ds] && getS().days[ds].abitudini[hid]) || {};
  return { completato: !!r.completato, saltato: !!r.saltato };
}

function applyAction(raw) {
  const a = normalizeFlowAction(raw);
  if (!a || !isImmediate(a)) return { ok: false, reason: 'bad' };
  if (a.tipo === 'allenamento_sposta') {
    if (!a.da || !a.a) return { ok: false, reason: 'date' };
    return moveWorkout(a.da, a.a) ? { ok: true, undo: { kind: 'move', ds: a.da, to: a.a } } : { ok: false, reason: 'workout' };
  }
  const ds = a.data;
  if (!ds) return { ok: false, reason: 'date' };
  if (a.tipo === 'impegno') {
    if (!a.titolo) return { ok: false, reason: 'bad' };
    const r = saveEvento(ds, { titolo: a.titolo, tipo: a.tipoEvento, tuttoIlGiorno: a.tuttoIlGiorno, ora: a.ora || '09:00', durata: a.durata, completato: false });
    if (!r.ok) return { ok: false, reason: 'bad' };
    const e = r.evento;
    return { ok: true, undo: { kind: 'evento', ds, id: e.id, titolo: e.titolo, ora: e.ora, durata: e.durata, tuttoIlGiorno: !!e.tuttoIlGiorno } };
  }
  if (a.tipo === 'compito') {
    if (!a.testo) return { ok: false, reason: 'bad' };
    const i = carryIn(ds, a.testo);
    if (i < 0) return { ok: false, reason: 'full' };
    return { ok: true, undo: { kind: 'compito', ds, i, testo: a.testo } };
  }
  // abitudine
  const h = activeHabits().find(x => x.id === a.abitudine_id);
  if (!h || (a.stato === 'saltata' && h.frequenza !== 'settimanale')) return { ok: false, reason: 'habit' };
  const prev = habitRecOf(ds, h.id);
  if (a.stato === 'saltata') toggleHabitSkip(ds, h.id, true);
  else {
    if (prev.saltato) toggleHabitSkip(ds, h.id, false);
    toggleHabit(ds, h.id, true);
  }
  return { ok: true, undo: { kind: 'abitudine', ds, hid: h.id, stato: a.stato, prev } };
}

function undoAction(u) {
  const changed = { ok: false, reason: 'changed' };
  if (!u || typeof u !== 'object') return changed;
  const day = getS().days[u.ds];
  if (u.kind === 'move') return undoMoveWorkout(u.ds) ? { ok: true } : changed;
  if (!day) return changed;
  if (u.kind === 'evento') {
    const e = (getDay(u.ds).eventi || []).find(x => x.id === u.id);
    if (!e || e.titolo !== u.titolo || !!e.tuttoIlGiorno !== u.tuttoIlGiorno || e.durata !== u.durata || (!u.tuttoIlGiorno && e.ora !== u.ora)) return changed;
    return deleteEvento(u.ds, u.id) ? { ok: true } : changed;
  }
  if (u.kind === 'compito') {
    const at = day.attivitaDelGiorno;
    if (at.compiti[u.i] !== u.testo || at.completatiTask[u.i]) return changed;
    const done = u.i >= BASE_TASKS ? removeTask(u.ds, u.i) : setTask(u.ds, u.i, '');
    return done ? { ok: true } : changed;
  }
  if (u.kind === 'abitudine') {
    const now = habitRecOf(u.ds, u.hid);
    const still = u.stato === 'saltata' ? now.saltato : now.completato && !now.saltato;
    if (!still) return changed;
    if (u.stato === 'saltata') toggleHabitSkip(u.ds, u.hid, u.prev.saltato);
    else {
      toggleHabit(u.ds, u.hid, u.prev.completato);
      if (u.prev.saltato) toggleHabitSkip(u.ds, u.hid, true);
    }
    if (u.stato === 'saltata' && u.prev.completato) toggleHabit(u.ds, u.hid, true);
    return { ok: true };
  }
  return changed;
}

// ── Proposta della giornata ──
const ROW_ADD_MAX = 3;
const norm = t => str(t).trim().toLowerCase();
const taskIndex = (ds, testo) => {
  const day = getS().days[ds];
  if (!day) return -1;
  return getDay(ds).attivitaDelGiorno.compiti.findIndex(x => filled(x) && norm(x) === norm(testo));
};
const eventOf = (ds, id) => (getS().days[ds] ? (getDay(ds).eventi || []).find(e => e.id === id) : null) || null;
const clearTask = (ds, i) => (i >= BASE_TASKS ? removeTask(ds, i) : setTask(ds, i, ''));
const fail = reason => ({ ok: false, reason });

function rowLabel(r) {
  if (!r) return { key: '', params: {} };
  switch (r.op) {
    case 'compito_aggiungi': return { key: 'flow.row.add', params: { testo: str(r.testo), data: str(r.data) } };
    case 'compito_sposta': return { key: 'flow.row.move', params: { testo: str(r.testo), da: str(r.da), a: str(r.a) } };
    case 'abitudine_salta': return { key: 'flow.row.skip', params: { nome: str(r.nome), data: str(r.data) } };
    case 'impegno_sposta': {
      const e = eventOf(r.da, r.evento_id);
      return { key: r.ora ? 'flow.row.eventAt' : 'flow.row.event', params: { titolo: e ? e.titolo : '', da: str(r.da), a: str(r.a), ora: str(r.ora) } };
    }
    case 'allenamento_sposta': return { key: 'flow.row.workout', params: { titolo: str(r.titolo), da: str(r.da), a: str(r.a) } };
    case 'compito_rimuovi': return { key: 'flow.row.removeTask', params: { testo: str(r.testo), data: str(r.data) } };
    case 'impegno_rimuovi': {
      const e = eventOf(r.data, r.evento_id);
      return { key: 'flow.row.removeEvent', params: { titolo: e ? e.titolo : '', data: str(r.data) } };
    }
    default: return { key: '', params: {} };
  }
}

function checkRow(r, today = todayLocal()) {
  if (!r || typeof r !== 'object') return fail('bad');
  switch (r.op) {
    case 'compito_aggiungi':
      if (!okDs(r.data)) return fail('date');
      return filled(r.testo) ? { ok: true } : fail('bad');
    case 'compito_sposta': {
      if (!okDs(r.da) || !okDs(r.a) || r.da === r.a) return fail('date');
      const i = taskIndex(r.da, r.testo);
      if (i < 0) return fail('gone');
      return getS().days[r.da].attivitaDelGiorno.completatiTask[i] ? fail('done') : { ok: true };
    }
    case 'abitudine_salta': {
      if (!okDs(r.data)) return fail('date');
      const h = activeHabits().find(x => x.id === r.abitudine_id);
      if (!h || h.frequenza !== 'settimanale') return fail('habit');
      return habitRecOf(r.data, h.id).completato ? fail('done') : { ok: true };
    }
    case 'impegno_sposta': {
      if (!okDs(r.da) || !okDs(r.a)) return fail('date');
      if (r.ora != null && !ORA_RE.test(str(r.ora))) return fail('bad');
      const e = eventOf(r.da, r.evento_id);
      if (!e) return fail('gone');
      return e.completato ? fail('done') : { ok: true };
    }
    case 'allenamento_sposta': {
      if (!okDs(r.da) || !okDs(r.a)) return fail('date');
      let t = [];
      try { t = moveTargets(r.da, today); } catch { return fail('workout'); }
      return t.some(x => x.ds === r.a && x.ok) ? { ok: true } : fail('workout');
    }
    // togliere: mai una cosa già fatta
    case 'compito_rimuovi': {
      if (!okDs(r.data)) return fail('date');
      const i = taskIndex(r.data, r.testo);
      if (i < 0) return fail('gone');
      return getS().days[r.data].attivitaDelGiorno.completatiTask[i] ? fail('done') : { ok: true };
    }
    case 'impegno_rimuovi': {
      if (!okDs(r.data)) return fail('date');
      const e = eventOf(r.data, r.evento_id);
      if (!e) return fail('gone');
      return e.completato ? fail('done') : { ok: true };
    }
    default: return fail('bad');
  }
}

function applyRow(r) {
  switch (r.op) {
    case 'compito_aggiungi': {
      const res = applyAction({ tipo: 'compito', data: r.data, testo: r.testo });
      return res;
    }
    case 'compito_sposta': {
      const i = taskIndex(r.da, r.testo);
      const testo = getS().days[r.da].attivitaDelGiorno.compiti[i];
      const j = carryIn(r.a, testo);
      if (j < 0) return fail('full');
      clearTask(r.da, i);
      return { ok: true, undo: { kind: 'compito_sposta', ds: r.da, i, to: r.a, j, testo: testo.trim() } };
    }
    case 'abitudine_salta': return applyAction({ tipo: 'abitudine', data: r.data, abitudine_id: r.abitudine_id, stato: 'saltata' });
    case 'impegno_sposta': {
      const prev = { ...eventOf(r.da, r.evento_id) };
      const next = { ...prev, ...(r.ora ? { ora: r.ora, tuttoIlGiorno: false } : {}) };
      const res = saveEvento(r.a, next, r.da);
      if (!res.ok) return fail('bad');
      const e = res.evento;
      return { ok: true, undo: { kind: 'evento_sposta', ds: r.da, to: r.a, prev, now: { id: e.id, titolo: e.titolo, ora: e.ora, durata: e.durata, tuttoIlGiorno: !!e.tuttoIlGiorno } } };
    }
    case 'allenamento_sposta': return applyAction({ tipo: 'allenamento_sposta', da: r.da, a: r.a, titolo: r.titolo });
    case 'compito_rimuovi': {
      const i = taskIndex(r.data, r.testo);
      const testo = getS().days[r.data].attivitaDelGiorno.compiti[i].trim();
      clearTask(r.data, i);
      return { ok: true, undo: { kind: 'compito_rimuovi', ds: r.data, i, testo } };
    }
    case 'impegno_rimuovi': {
      const prev = { ...eventOf(r.data, r.evento_id) };
      if (!deleteEvento(r.data, prev.id)) return fail('gone');
      return { ok: true, undo: { kind: 'evento_rimuovi', ds: r.data, prev } };
    }
    default: return fail('bad');
  }
}

function applyRows(rows, today = todayLocal()) {
  const results = [], undo = [];
  let added = 0;
  for (const r of Array.isArray(rows) ? rows : []) {
    if (r && r.op === 'compito_aggiungi' && ++added > ROW_ADD_MAX) { results.push(fail('limit')); continue; }
    const c = checkRow(r, today);
    if (!c.ok) { results.push(c); continue; }
    const res = applyRow(r);
    if (!res.ok) { results.push(fail(res.reason)); continue; }
    results.push({ ok: true });
    undo.push(res.undo);
  }
  return { results, undo };
}

function undoOne(u) {
  if (u && u.kind === 'compito_sposta') {
    const at = getS().days[u.to] && getS().days[u.to].attivitaDelGiorno;
    if (!at || at.compiti[u.j] !== u.testo || at.completatiTask[u.j]) return false;
    clearTask(u.to, u.j);
    const from = getS().days[u.ds].attivitaDelGiorno;
    if (u.i < from.compiti.length && !filled(from.compiti[u.i])) setTask(u.ds, u.i, u.testo);
    else carryIn(u.ds, u.testo);
    return true;
  }
  // compito tolto: torna al suo posto se è libero, altrimenti in fondo (giornata piena → non torna)
  if (u && u.kind === 'compito_rimuovi') {
    const at = getDay(u.ds).attivitaDelGiorno;
    if (at.compiti.some(x => filled(x) && norm(x) === norm(u.testo))) return true;
    if (u.i < at.compiti.length && !filled(at.compiti[u.i])) { setTask(u.ds, u.i, u.testo); return true; }
    return carryIn(u.ds, u.testo) >= 0;
  }
  // impegno tolto: torna uguale (stesso id); se nel frattempo ne esiste uno con quell'id, non si tocca
  if (u && u.kind === 'evento_rimuovi') {
    if (eventOf(u.ds, u.prev.id)) return true;
    return saveEvento(u.ds, u.prev).ok;
  }
  if (u && u.kind === 'evento_sposta') {
    const e = eventOf(u.to, u.now.id);
    if (!e || e.titolo !== u.now.titolo || e.durata !== u.now.durata || !!e.tuttoIlGiorno !== u.now.tuttoIlGiorno || (!u.now.tuttoIlGiorno && e.ora !== u.now.ora)) return false;
    return saveEvento(u.ds, u.prev, u.to).ok;
  }
  return undoAction(u).ok;
}

function undoRows(list) {
  let changed = 0;
  for (const u of [...(Array.isArray(list) ? list : [])].reverse()) if (!undoOne(u)) changed++;
  return { ok: changed === 0, changed };
}

function localDs(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function todayLocal() { return localDs(new Date().toISOString()); }

function isProposalLive(msg, msgs, today) {
  if (!msg || !Array.isArray(msgs)) return false;
  const last = [...msgs].reverse().find(m => m && m.ruolo === 'coach');
  if (!last || last !== msg && (!msg.id || last.id !== msg.id)) return false;
  return localDs(msg.created_at) === today;
}

export {
  buildFlowContext, weekStats, normalizeFlowAction, normalizeFlowActions, isImmediate, applyAction, undoAction,
  rowLabel, checkRow, applyRows, undoRows, isProposalLive,
};
