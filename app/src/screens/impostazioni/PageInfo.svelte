<script>
  // Info: versione; la pagina di prova solo in sviluppo.
  import { t } from '../../i18n/index.js';
  import { href } from '../../lib/router.js';
  import { APP_VERSION } from '../../lib/data.js';
  import ListGroup from '../../components/ui/ListGroup.svelte';
  import ListRow from '../../components/ui/ListRow.svelte';
</script>

<ListGroup title={t('impostazioni.info.group')}>
  <ListRow title={t('impostazioni.info.version')} value={APP_VERSION} />
</ListGroup>
{#if import.meta.env.DEV}
  <ListGroup title={t('impostazioni.info.devGroup')}>
    <ListRow icon="🧪" title={t('impostazioni.info.demo')} sub={t('impostazioni.info.demoHint')} href={href('prova')} chevron />
  </ListGroup>
{/if}
