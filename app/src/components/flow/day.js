// Parti della data per le card di Flow: 'YYYY-MM-DD' → { wd: 'MER', n: '2', full: 'mercoledì 2 dicembre' } (Intl, lingua corrente).
import { fmtDate } from '../../i18n/index.js';

function dayParts(ds) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(ds || ''))) return { wd: '', n: '', full: '' };
  return {
    wd: fmtDate(ds, { weekday: 'short' }).replace(/\.$/, '').toUpperCase(),
    n: fmtDate(ds, { day: 'numeric' }),
    full: fmtDate(ds, 'long'),
  };
}

export { dayParts };
