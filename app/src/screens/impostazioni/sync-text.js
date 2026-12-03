// Testo breve dello stato di sincronizzazione (profilo, riquadro Account, pagina Account) da syncSummary().
import { t, fmtTime } from '../../i18n/index.js';

function syncText(sum) {
  const count = sum.params.count || 0;
  if (sum.key === 'impostazioni.sync.offlineQueued') return t(sum.key, { coda: t('impostazioni.sync.queued', { count }) });
  if (sum.key === 'impostazioni.sync.okAt') return t(sum.key, { ora: fmtTime(sum.at) });
  return t(sum.key, sum.params);
}

export { syncText };
