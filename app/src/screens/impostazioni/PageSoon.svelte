<script>
  // Moduli (Allenamenti, Discover, Flow): per ora solo "In arrivo".
  import { t } from '../../i18n/index.js';
  import ListGroup from '../../components/ui/ListGroup.svelte';
  import ListRow from '../../components/ui/ListRow.svelte';
</script>

<ListGroup foot={t('impostazioni.soon.msg')}>
  <ListRow title={t('impostazioni.soon.title')} />
</ListGroup>
