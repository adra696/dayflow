<script>
  // Dati: esporta backup (JSON di tutte le giornate).
  import { t } from '../../i18n/index.js';
  import { exportBackup } from '../../lib/impostazioni-data.js';
  import { toast } from '../../lib/toast.js';
  import ListGroup from '../../components/ui/ListGroup.svelte';
  import ListRow from '../../components/ui/ListRow.svelte';

  function run() { toast(exportBackup() ? t('impostazioni.dati.ok') : t('impostazioni.dati.fail')); }
</script>

<ListGroup title={t('impostazioni.dati.group')} foot={t('impostazioni.dati.foot')}>
  <ListRow title={t('impostazioni.dati.export')} value={t('impostazioni.dati.exportValue')} onclick={run} />
</ListGroup>
