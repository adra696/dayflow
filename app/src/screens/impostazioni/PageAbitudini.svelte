<script>
  // Abitudini e impegni: per ora solo i conteggi (la gestione arriva con Pianifica).
  import { t } from '../../i18n/index.js';
  import { dataVersion } from '../../lib/data.js';
  import { habitCounts } from '../../lib/impostazioni-data.js';
  import ListGroup from '../../components/ui/ListGroup.svelte';
  import ListRow from '../../components/ui/ListRow.svelte';

  const n = $derived(($dataVersion, habitCounts()));
</script>

<ListGroup title={t('impostazioni.abitudini.group')} foot={t('impostazioni.abitudini.note')}>
  <ListRow title={t('impostazioni.abitudini.habits')} value={String(n.habits)} />
  <ListRow title={t('impostazioni.abitudini.impegni')} value={String(n.impegni)} />
</ListGroup>
