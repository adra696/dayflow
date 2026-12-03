// Dati della schermata Oggi: compone la vista del giorno (lib/data.js) con agenda, etichette della fascia e allenamento.
// Nessuna logica duplicata: percentuali, azioni e dati vengono da data.js e dai moduli legacy (allenamenti-data/-sync).
// Le funzioni "pure" (greetingKey, relDay, buildAgenda, nextEvent, …) non leggono lo stato e sono testate in test/oggi-data.test.js.
import { S, dayView, offsetDate } from './data.js';
import { fmtTime } from '../i18n/index.js';
import { isOn } from './features.js';
import { WK } from '@legacy/allenamenti-sync.js';
import { planForDay, sessionStatus, effectiveEnd, toMs } from '@legacy/allenamenti-data.js';

const FOCUS_LS = 'dayflow_focus_nuova';
const HOLD_MS = 280;          // pressione che segna "fatto"
const DEFAULT_DURATA = 60;    // minuti, per impegni ricorrenti e eventi senza durata

// ── Focus (stato sul dispositivo) ──
function loadFocus() {
  try { return globalThis.localStorage?.getItem(FOCUS_LS) === '1'; } catch { return false; }
}
function saveFocus(on) {
  try { globalThis.localStorage?.setItem(FOCUS_LS, on ? '1' : '0'); } catch { /* niente localStorage */ }
}

// ── Saluto e giorno ──
// minuti dalla mezzanotte → chiave del saluto (come lo spike: 5–12 mattina, 12–18 pomeriggio, 18–23 sera, poi notte)
function greetingKey(min) {
  if (min >= 300 && min < 720) return 'oggi.hello.morning';
  if (min >= 720 && min < 1080) return 'oggi.hello.afternoon';
  if (min >= 1080 && min < 1380) return 'oggi.hello.evening';
  return 'oggi.hello.night';
}
function dayDiff(ds, today) {
  return Math.round((new Date(ds + 'T12:00:00') - new Date(today + 'T12:00:00')) / 86400000);
}
// titolo della fascia per un giorno → { key, count }
function relDay(ds, today, min) {
  const n = dayDiff(ds, today);
  if (n === 0) return { key: greetingKey(min), count: 0 };
  if (n === -1) return { key: 'oggi.rel.yesterday', count: 1 };
  if (n === 1) return { key: 'oggi.rel.tomorrow', count: 1 };
  return n < 0 ? { key: 'oggi.rel.ago', count: -n } : { key: 'oggi.rel.ahead', count: n };
}

// "HH:MM" → ora nel formato della lingua (vuoto se non valida)
function timeLabel(ora) {
  const m = minOf(ora);
  return m == null ? '' : fmtTime(new Date(2000, 0, 1, Math.floor(m / 60), m % 60), { hour: '2-digit', minute: '2-digit' });
}

// ── Agenda: impegni ricorrenti + eventi del Calendario, in un'unica lista ──
function minOf(ora) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(ora || ''));
  return m ? (+m[1]) * 60 + (+m[2]) : null;
}
// righe { key, kind: 'ric'|'ev', id, titolo, ora, allDay, start, end, past, fatto }
// Ordine: tutto il giorno, senza orario, poi per ora. "past" = finito (giorni passati: tutto; oggi: fine ≤ adesso).
function buildAgenda(view, ds, today, nowMin) {
  const rows = [];
  for (const r of view.impegni) {
    const start = minOf(r.ora);
    rows.push({ key: 'r:' + r.id, kind: 'ric', id: r.id, titolo: r.titolo, ora: start == null ? '' : r.ora, allDay: false,
      start, end: start == null ? null : start + DEFAULT_DURATA, fatto: !!r.fatto });
  }
  for (const e of view.eventi) {
    const allDay = !!e.tuttoIlGiorno || minOf(e.ora) == null;
    const start = allDay ? null : minOf(e.ora);
    rows.push({ key: 'e:' + e.id, kind: 'ev', id: e.id, titolo: e.titolo, ora: allDay ? '' : e.ora, allDay,
      start, end: allDay ? null : start + (e.durata > 0 ? e.durata : DEFAULT_DURATA), fatto: false });
  }
  const rank = r => (r.allDay ? 0 : r.start == null ? 1 : 2);
  rows.sort((a, b) => rank(a) - rank(b) || (a.start ?? 0) - (b.start ?? 0));
  const past = ds < today ? () => true : ds === today ? r => r.end != null && r.end <= nowMin : () => false;
  return rows.map(r => ({ ...r, past: past(r) }));
}
// prossimo impegno con orario: oggi = il primo non fatto che inizia dopo adesso; giorni futuri = il primo; passati = nessuno
function nextEvent(agenda, ds, today, nowMin) {
  if (ds < today) return null;
  for (const r of agenda) {
    if (r.start == null || r.allDay) continue;
    if (ds === today && (r.start <= nowMin || r.fatto)) continue;
    return { start: r.start, ora: r.ora, titolo: r.titolo, inMin: ds === today ? r.start - nowMin : null };
  }
  return null;
}

// ── Abitudini ──
// primo carattere "visibile" del nome (un'emoji iniziale resta intera)
function habitGlyph(nome) {
  const s = String(nome || '').trim();
  if (!s) return '·';
  const seg = globalThis.Intl && Intl.Segmenter ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)] : null;
  const first = seg ? seg[0].segment : Array.from(s)[0];
  return first.toLocaleUpperCase();
}
// quante volte la settimana (lun–dom) di ds l'abitudine è stata fatta
function weeklyDone(habitId, ds) {
  const d = new Date(ds + 'T12:00:00');
  const mon = offsetDate(ds, -((d.getDay() + 6) % 7));
  let n = 0;
  for (let i = 0; i < 7; i++) {
    const rec = S.days[offsetDate(mon, i)]?.abitudini?.[habitId];
    if (rec && rec.completato && !rec.saltato) n++;
  }
  return n;
}

// ── Allenamento (solo se il modulo è acceso) ──
// → null | { st: 'todo'|'live'|'done'|'rest', name, start?, min? }
function workoutInfo(ds, today, nowMs) {
  if (!isOn('allenamenti') || !WK.uid) return null;
  const sess = WK.sessions[ds] || null;
  const st = sessionStatus(sess, nowMs);
  const plan = planForDay(WK.plans, ds);
  const name = (sess && sess.scheda_nome) || (plan && plan.nome) || '';
  if (st === 'riposo' || st === 'spostata') return { st: 'rest', name };
  if (st === 'in_corso') return { st: 'live', name, start: toMs(sess.inizio) ?? nowMs };
  if (st === 'finita') {
    const end = effectiveEnd(sess, nowMs), start = toMs(sess.inizio);
    const min = start != null && typeof end === 'number' ? Math.max(1, Math.round((end - start) / 60000)) : null;
    return { st: 'done', name, min };
  }
  if (ds >= today && name) return { st: 'todo', name };
  return null;
}

// ── Vista completa per la schermata ──
function oggiView(ds, today, now = new Date()) {
  const v = dayView(ds);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const tasks = v.tasks.filter(x => String(x.testo).trim()).map(x => ({ ...x, extra: x.i >= 3 }));
  const habitsActive = v.habits.filter(h => !h.saltato);
  const habits = v.habits.map(h => ({
    ...h, glyph: habitGlyph(h.nome),
    week: h.settimanale ? weeklyDone(h.id, ds) : null,
    target: h.settimanale ? (S.habits.find(x => x.id === h.id)?.targetSettimanale || 0) : null,
  }));
  const agenda = buildAgenda(v, ds, today, nowMin);
  return {
    ds, pct: v.pct == null ? 0 : v.pct, tasks,
    tasksDone: tasks.filter(x => x.fatto).length,
    habits, habitsDone: habitsActive.filter(h => h.fatto).length, habitsTotal: habitsActive.length,
    agenda, next: nextEvent(agenda, ds, today, nowMin),
    workout: workoutInfo(ds, today, now.getTime()),
  };
}

export {
  FOCUS_LS, HOLD_MS, loadFocus, saveFocus, greetingKey, dayDiff, relDay, minOf, timeLabel, buildAgenda, nextEvent,
  habitGlyph, weeklyDone, workoutInfo, oggiView,
};
