<script>
  // Account: email, ultimo esito della sincronizzazione, "Sincronizza ora" (toast di esito), Esci.
  import { t } from '../../i18n/index.js';
  import { session, syncState, syncNow } from '../../lib/data.js';
  import { syncSummary } from '../../lib/impostazioni-data.js';
  import { toast } from '../../lib/toast.js';
  import ListGroup from '../../components/ui/ListGroup.svelte';
  import ListRow from '../../components/ui/ListRow.svelte';
  import { syncText } from './sync-text.js';

  let { onlogout } = $props();
  let busy = $state(false);
  const sum = $derived(syncSummary($syncState));
  const queued = $derived($syncState.queued || 0);

  async function sync() {
    if (busy) return;
    busy = true;
    try {
      const r = await syncNow();
      toast(!r.ok ? t('sync.failed') : r.had ? t('sync.doneChanges') : t('sync.doneAll'));
    } finally { busy = false; }
  }
</script>

<ListGroup title={t('impostazioni.account.group')}>
  <ListRow title={t('impostazioni.account.email')} value={$session.user?.email || ''} />
</ListGroup>
<ListGroup title={t('impostazioni.account.syncGroup')} foot={t('impostazioni.account.syncFoot')}>
  <ListRow title={t('impostazioni.sync.last')} value={syncText(sum)} />
  <ListRow title={t('impostazioni.sync.pending')} value={queued ? t('impostazioni.sync.queued', { count: queued }) : t('impostazioni.sync.nothingPending')} />
  <ListRow title={busy ? t('impostazioni.sync.busy') : t('sync.now')} tone="acc" onclick={sync} aria-disabled={busy} />
</ListGroup>
<div class="exit"><ListGroup>
  <ListRow title={t('impostazioni.logout')} tone="danger" onclick={onlogout} />
</ListGroup>
</div>

<style>
  .exit { margin-top: 16px; }
</style>
