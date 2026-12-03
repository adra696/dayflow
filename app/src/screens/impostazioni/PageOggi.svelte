<script>
  // Oggi: interruttore Focus (localStorage 'dayflow_focus_nuova', letto dalla schermata Oggi).
  import { t } from '../../i18n/index.js';
  import { focusPref, setFocusPref } from '../../lib/impostazioni-data.js';
  import ListGroup from '../../components/ui/ListGroup.svelte';
  import ListRow from '../../components/ui/ListRow.svelte';
  import Switch from '../../components/ui/Switch.svelte';

  let on = $state(false);
  $effect(() => { on = $focusPref; });
</script>

<ListGroup foot={t('impostazioni.oggi.foot')}>
  <ListRow title={t('impostazioni.oggi.focus')}>
    {#snippet trailing()}<Switch checked={on} label={t('impostazioni.oggi.focus')} onchange={setFocusPref} />{/snippet}
  </ListRow>
</ListGroup>
