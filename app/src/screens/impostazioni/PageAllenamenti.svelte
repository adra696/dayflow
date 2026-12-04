<script>
  // Allenamenti: recupero predefinito, suono a fine recupero, schermo acceso (solo con Wake Lock), stato della sincronizzazione
  // delle tabelle allenamenti con "Riprova ora" e avvisi se mancano le tabelle o gli SQL 07/08. Stesse chiavi della vecchia app
  // (dayflow_wk_rest_default / _sound / _wakelock), quindi le due app condividono le scelte.
  import { t } from '../../i18n/index.js';
  import { syncState } from '../../lib/data.js';
  import { wkSyncSummary, restOptions, setRestDefault, wkRetry, wkPref, wkSetPref } from '../../lib/impostazioni-data.js';
  import { wakeSupported } from '../allenamento/fx.js';
  import { toast } from '../../lib/toast.js';
  import ListGroup from '../../components/ui/ListGroup.svelte';
  import ListRow from '../../components/ui/ListRow.svelte';
  import Switch from '../../components/ui/Switch.svelte';

  let rest = $state(wkPref('restDefault'));
  let sound = $state(wkPref('sound'));
  let wake = $state(wkPref('wake'));
  let busy = $state(false);
  const sum = $derived(($syncState, wkSyncSummary()));
  const opts = $derived((rest, restOptions()));
  const restLabel = v => (!v ? t('impostazioni.wk.restNone') : v < 60 ? `${v} s` : `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')} min`);

  function pickRest(e) {
    if (setRestDefault(e.currentTarget.value)) rest = wkPref('restDefault');
  }
  async function retry() {
    if (busy) return;
    busy = true;
    try {
      const r = await wkRetry();
      toast(t(r === 'ok' ? 'impostazioni.wk.retryOk' : r === 'missing' ? 'impostazioni.wk.retryMissing' : 'impostazioni.wk.retryFail'));
    } finally { busy = false; }
  }
</script>

<ListGroup title={t('impostazioni.wk.restGroup')} foot={t('impostazioni.wk.restFoot')}>
  <ListRow title={t('impostazioni.wk.restDefault')}>
    {#snippet trailing()}
      <select class="sel" aria-label={t('impostazioni.wk.restDefault')} value={String(rest)} onchange={pickRest}>
        {#each opts as v (v)}<option value={String(v)}>{restLabel(v)}</option>{/each}
      </select>
    {/snippet}
  </ListRow>
</ListGroup>

<ListGroup title={t('impostazioni.wk.during')} foot={t('impostazioni.wk.duringFoot')}>
  <ListRow title={t('impostazioni.wk.sound')}>
    {#snippet trailing()}<Switch checked={sound} label={t('impostazioni.wk.sound')} onchange={v => { sound = v; wkSetPref('sound', v); }} />{/snippet}
  </ListRow>
  {#if wakeSupported()}
    <ListRow title={t('impostazioni.wk.wake')}>
      {#snippet trailing()}<Switch checked={wake} label={t('impostazioni.wk.wake')} onchange={v => { wake = v; wkSetPref('wake', v); }} />{/snippet}
    </ListRow>
  {:else}
    <ListRow title={t('impostazioni.wk.wakeOff')} />
  {/if}
</ListGroup>

<ListGroup title={t('impostazioni.wk.syncGroup')} foot={t(sum.foot)}>
  <ListRow title={t(sum.key, sum.params)} role="status">
    {#snippet leading()}<i class={'dot ' + sum.tone} aria-hidden="true"></i>{/snippet}
  </ListRow>
  <ListRow title={busy ? t('impostazioni.wk.retrying') : t('impostazioni.wk.retry')} tone="acc" onclick={retry} aria-disabled={busy} />
</ListGroup>

<style>
  .sel {
    font: 500 16px var(--sans); color: var(--ink); background: var(--paper); border: 1px solid var(--line);
    border-radius: 10px; min-height: 44px; padding: 0 10px; max-width: 50%;
  }
  .dot { width: 10px; height: 10px; border-radius: 50%; flex: none; margin: 0 9px; background: var(--ink3); }
  .dot.ok { background: var(--ok); }
  .dot.warn { background: #c99a3c; }
  .dot.off { background: var(--ink3); }
</style>
