import { uid } from './utils.js';

// Eventi del Calendario: normalizzazione pura (niente DOM all'import), usata da calendario.js
// e dalla nuova UI (app/src/lib/data.js) senza dover importare tutto il Calendario.
// normalizeEvento migra gli eventi vecchi: durata mancante → 60 min, ora mancante o malformata → tutto il giorno.
function normalizeEvento(e) {
  if (!e || typeof e !== 'object') return null;
  const o = {
    id: e.id || uid(),
    titolo: String(e.titolo == null ? '' : e.titolo),
    tipo: e.tipo === 'scadenza' ? 'scadenza' : 'impegno',
    tuttoIlGiorno: !!e.tuttoIlGiorno,
    ora: typeof e.ora === 'string' ? e.ora : '',
    durata: 60,
    completato: !!e.completato
  };
  if (!/^\d{1,2}:\d{2}$/.test(o.ora)) { o.ora = ''; o.tuttoIlGiorno = true; }
  if (o.tuttoIlGiorno) { o.ora = ''; o.durata = 0; }
  else { const d = parseInt(e.durata, 10); o.durata = (Number.isFinite(d) && d > 0) ? Math.min(d, 1440) : 60; }
  return o;
}
function ensureEventi(day) {
  if (!day) return [];
  if (!Array.isArray(day.eventi)) day.eventi = [];
  else day.eventi = day.eventi.map(normalizeEvento).filter(Boolean);
  return day.eventi;
}

export { normalizeEvento, ensureEventi };
