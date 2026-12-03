// Dati del Calendario (funzioni pure sopra data.js e i moduli di ../js/, nessuna logica duplicata).
// - weekOf / monthGrid: date 'YYYY-MM-DD' di una settimana (lun–dom) o di una griglia mese (6 settimane).
// - hasEvents(ds): true solo con eventi veri (non ricorrenti, non allenamento).
// - dayItems(ds): { allDay, timed } con tutto ciò che il giorno mostra. k = 'ev' (modificabile), 'rec' (impegno
//   ricorrente) e 'wk' (allenamento previsto, solo con il modulo acceso): gli ultimi due sono attenuati e non si
//   modificano qui. Gli impegni ricorrenti senza ora e l'allenamento (le schede non hanno un orario) vanno nella banda.
// - layoutItems(items): colonne per gli eventi sovrapposti (stessa logica del Calendario vecchio).
// Allenamento: solo la cache già in memoria (WK.plans / WK.sessions): nessuna chiamata di rete.
import { S, dayView, offsetDate } from './data.js';
import { isOn } from './features.js';
import { WK } from '@legacy/allenamenti-sync.js';
import { planForDay } from '@legacy/allenamenti-data.js';

const REC_MIN = 30; // durata mostrata di un impegno ricorrente con ora (nel modello non c'è)

const parts = ds => ds.split('-').map(Number);
// 0 = lunedì … 6 = domenica
function isoIndex(ds) { const [y, m, d] = parts(ds); return (new Date(y, m - 1, d).getDay() + 6) % 7; }
function mins(hhmm) { const [h, m] = String(hhmm).split(':'); return (+h || 0) * 60 + (+m || 0); }
function hhmm(m) { return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); }
function mondayOf(ds) { return offsetDate(ds, -isoIndex(ds)); }
function weekOf(ds) { const m = mondayOf(ds); return Array.from({ length: 7 }, (_, i) => offsetDate(m, i)); }
function monthKey(ds) { return ds.slice(0, 7); }
function firstOfMonth(ds) { return ds.slice(0, 8) + '01'; }
// mese di ds ± n (primo giorno)
function addMonths(ds, n) {
  const [y, m] = parts(ds);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}
function monthGrid(ds) {
  const start = mondayOf(firstOfMonth(ds));
  return Array.from({ length: 42 }, (_, i) => offsetDate(start, i));
}

function hasEvents(ds) {
  const day = S.days[ds];
  return !!(day && Array.isArray(day.eventi) && day.eventi.length);
}

// allenamento previsto del giorno (nome della scheda) o null; nessuna rete
function workoutOf(ds) {
  if (!isOn('allenamenti') || !WK.uid) return null;
  const ses = WK.sessions && WK.sessions[ds];
  if (ses) {
    if (ses.riposo || ses.spostata_a) return null;
    if (Array.isArray(ses.esercizi) && ses.esercizi.length) return ses.scheda_nome || null;
  }
  const plan = planForDay(WK.plans, ds);
  return plan ? plan.nome || '' : null;
}

function dayItems(ds) {
  const v = dayView(ds);
  const allDay = [], timed = [];
  for (const e of v.eventi) {
    if (e.tuttoIlGiorno || !e.ora) allDay.push({ k: 'ev', id: e.id, titolo: e.titolo, tipo: e.tipo, ev: e });
    else {
      const s = Math.min(mins(e.ora), 24 * 60 - 5);
      timed.push({ k: 'ev', id: e.id, titolo: e.titolo, tipo: e.tipo, completato: e.completato, s, e: Math.min(24 * 60, s + (e.durata || 60)), ev: e });
    }
  }
  for (const r of v.impegni) {
    const titolo = r.titolo || r.nome || '';
    if (typeof r.ora === 'string' && /^\d{1,2}:\d{2}$/.test(r.ora)) {
      const s = Math.min(mins(r.ora), 24 * 60 - 5);
      timed.push({ k: 'rec', id: 'r-' + r.id, titolo, s, e: Math.min(24 * 60, s + REC_MIN) });
    } else allDay.push({ k: 'rec', id: 'r-' + r.id, titolo });
  }
  const wk = workoutOf(ds);
  if (wk !== null) allDay.push({ k: 'wk', id: 'wk-' + ds, titolo: wk });
  allDay.sort((a, b) => (a.k === 'ev' ? 0 : 1) - (b.k === 'ev' ? 0 : 1));
  return { allDay, timed };
}

// Affianca gli elementi sovrapposti: aggiunge col (colonna) e n (colonne del gruppo). Ordina per inizio.
function layoutItems(items) {
  const list = items.slice().sort((a, b) => a.s - b.s || b.e - a.e);
  const clusters = [];
  let cur = null, end = 0;
  for (const it of list) {
    if (!cur || it.s >= end) { cur = { items: [], cols: [] }; clusters.push(cur); end = 0; }
    let c = 0;
    while (cur.cols[c] > it.s) c++;
    cur.cols[c] = it.e; it.col = c; cur.items.push(it); end = Math.max(end, it.e);
  }
  clusters.forEach(c => c.items.forEach(i => { i.n = c.cols.length; }));
  return list;
}

export { REC_MIN, isoIndex, mins, hhmm, mondayOf, weekOf, monthKey, firstOfMonth, addMonths, monthGrid, hasEvents, workoutOf, dayItems, layoutItems };
