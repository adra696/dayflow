<script>
  // Schermata segnaposto: fascia alba con data e titolo, foglio con "In arrivo". Sostituita schermata per schermata.
  import { t, fmtDate } from '../i18n/index.js';
  import DawnBand from '../components/shell/DawnBand.svelte';
  import PageSheet from '../components/shell/PageSheet.svelte';

  let { id } = $props();
</script>

<DawnBand kicker={fmtDate(new Date(), 'long')} title={t('screens.' + id)} />
<PageSheet>
  <h2>{t('common.soon')}</h2>
  <p>{t('common.soonHint')}</p>
</PageSheet>

<style>
  h2 { font: 500 22px var(--serif); margin-top: 24px; }
  p { color: var(--ink2); margin-top: 8px; }
</style>
