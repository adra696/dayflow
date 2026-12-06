<script>
  // Info: versione; la pagina di prova solo in sviluppo.
  import { t } from '../../i18n/index.js';
  import { href } from '../../lib/router.js';
  import { APP_VERSION } from '../../lib/data.js';
  import ListGroup from '../../components/ui/ListGroup.svelte';
  import ListRow from '../../components/ui/ListRow.svelte';
  import Switch from '../../components/ui/Switch.svelte';
  import { scrollDebug } from '../../lib/scroll-debug.js';
  import { DEV_TOOLS } from '../../lib/features.js';
  // __BUILD__ = commit della build (vite.config.js): dice quale versione sta girando nella PWA
</script>

<ListGroup title={t('impostazioni.info.group')}>
  <ListRow title={t('impostazioni.info.version')} value={APP_VERSION} />
  <ListRow title={t('impostazioni.info.build')} value={__BUILD__} />
</ListGroup>
{#if DEV_TOOLS}
<ListGroup title={t('impostazioni.info.diagGroup')} foot={t('impostazioni.info.scrollDbgFoot')}>
  <ListRow title={t('impostazioni.info.scrollDbg')}>
    {#snippet trailing()}<Switch checked={$scrollDebug} label={t('impostazioni.info.scrollDbg')} onchange={v => scrollDebug.set(v)} />{/snippet}
  </ListRow>
</ListGroup>
{/if}
{#if import.meta.env.DEV}
  <ListGroup title={t('impostazioni.info.devGroup')}>
    <ListRow icon="🧪" title={t('impostazioni.info.demo')} sub={t('impostazioni.info.demoHint')} href={href('prova')} chevron />
  </ListGroup>
{/if}
