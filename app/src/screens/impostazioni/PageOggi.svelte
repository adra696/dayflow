<script>
  // Oggi: modalità Focus disponibile o no (lib/theme.js, 'dayflow_focus_disponibile'), ora di "Prepara domani".
  import { t } from '../../i18n/index.js';
  import { focusAvailable, setFocusAvailable } from '../../lib/theme.js';
  import ListGroup from '../../components/ui/ListGroup.svelte';
  import ListRow from '../../components/ui/ListRow.svelte';
  import Switch from '../../components/ui/Switch.svelte';
  import { getEveningHour, setEveningHour, EVENING_MIN, EVENING_MAX } from '../../lib/pianifica-data.js';

  let on = $state(false);
  $effect(() => { on = $focusAvailable; });

  // Pianifica: da che ora si apre su domani ("Prepara domani")
  let evening = $state(getEveningHour());
  const hours = Array.from({ length: EVENING_MAX - EVENING_MIN + 1 }, (_, i) => EVENING_MIN + i);
  const hourFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
  const hourLabel = h => hourFmt.format(new Date(2000, 0, 1, h, 0));
  function pickEvening(e) { evening = setEveningHour(e.currentTarget.value); }
</script>

<ListGroup foot={t('impostazioni.oggi.foot')}>
  <ListRow title={t('impostazioni.oggi.focus')}>
    {#snippet trailing()}<Switch checked={on} label={t('impostazioni.oggi.focus')} onchange={setFocusAvailable} />{/snippet}
  </ListRow>
</ListGroup>

<ListGroup title={t('impostazioni.oggi.planGroup')} foot={t('impostazioni.oggi.planFoot')}>
  <ListRow title={t('impostazioni.oggi.planFrom')}>
    {#snippet trailing()}
      <select class="sel" aria-label={t('impostazioni.oggi.planFrom')} value={String(evening)} onchange={pickEvening}>
        {#each hours as h (h)}<option value={String(h)}>{hourLabel(h)}</option>{/each}
      </select>
    {/snippet}
  </ListRow>
</ListGroup>

<style>
  .sel {
    font: 500 16px var(--sans); color: var(--ink); background: var(--paper); border: 1px solid var(--line);
    border-radius: 10px; min-height: 44px; padding: 0 10px; max-width: 50%;
  }
</style>
