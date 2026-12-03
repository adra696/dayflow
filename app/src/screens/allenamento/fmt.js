// Formati della schermata Allenamento (tutto via i18n/Intl, niente testi scritti qui).
import { t, fmtDate, fmtNumber } from '../../i18n/index.js';
import { addDays } from '@legacy/allenamenti-data.js';

const kgText = kg => fmtNumber(kg, { maximumFractionDigits: 2 });
// ripetizioni 0 = "max" (come lo spike)
const repsText = r => (r > 0 ? fmtNumber(r) : t('allenamento.max'));

// Durata: "52 min", "1 h 05"; sotto il minuto → ''
function fmtDur(ms) {
  if (!ms || ms < 60000) return '';
  const m = Math.round(ms / 60000);
  return m < 60 ? t('allenamento.durMin', { min: m }) : t('allenamento.durH', { h: Math.floor(m / 60), mm: String(m % 60).padStart(2, '0') });
}
const fmtVol = v => (v > 0 ? t('allenamento.kgN', { kg: fmtNumber(Math.round(v)) }) : '');

// Serie in breve (setsSummary): "3 × 10 · 60 kg", "3 × max", oppure "50×12 · 55×10"
function setsText(x) {
  if (!x || !x.n) return '';
  if (!x.uniform) return x.text;
  const base = t('allenamento.setsXReps', { n: x.n, reps: repsText(x.reps) });
  return x.kg > 0 ? t('allenamento.setsWithKg', { sets: base, kg: kgText(x.kg) }) : base;
}
// Una serie: "60 kg × 8", "Corpo × 12"
function setText(kg, reps) {
  return t('allenamento.setLine', { kg: kg > 0 ? t('allenamento.kgN', { kg: kgText(kg) }) : t('allenamento.body'), reps: repsText(reps) });
}

// Giorno relativo: "Oggi", "Domani", "Ieri", altrimenti "mercoledì 3 dicembre"
function dayRel(ds, today) {
  if (ds === today) return t('allenamento.today');
  if (ds === addDays(today, 1)) return t('allenamento.tomorrow');
  if (ds === addDays(today, -1)) return t('allenamento.yesterday');
  return fmtDate(ds, 'long');
}
// Breve, dentro le frasi: "giovedì", "domani"
function dayShort(ds, today) {
  if (ds === today) return t('allenamento.todayLow');
  if (ds === addDays(today, 1)) return t('allenamento.tomorrowLow');
  if (ds === addDays(today, -1)) return t('allenamento.yesterdayLow');
  return fmtDate(ds, { weekday: 'long' });
}
// Giorni della settimana (1 = lunedì … 7 = domenica) dal calendario della lingua: 30 nov 2026 è un lunedì
const MONDAY = '2026-11-30';
const dayName = (g, style = 'short') => fmtDate(addDays(MONDAY, g - 1), { weekday: style });
// "lun, mer, ven" ('' se nessuno)
const dayNames = giorni => (Array.isArray(giorni) ? giorni : []).map(g => dayName(g)).join(', ');
const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);

export { kgText, repsText, fmtDur, fmtVol, setsText, setText, dayRel, dayShort, dayName, dayNames, cap };
