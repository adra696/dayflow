<script>
  // Impostazioni (segnaposto, la schermata vera arriva nel giro 2b): accento, account, pagina di prova, Esci.
  // Le righe dei moduli (Allenamenti, Discover, Flow) andranno mostrate solo se isOn(id) (lib/features.js).
  import { t, fmtDate } from '../i18n/index.js';
  import { href } from '../lib/router.js';
  import { accent } from '../lib/accent.js';
  import { session } from '../lib/data.js';
  import DawnBand from '../components/shell/DawnBand.svelte';
  import PageSheet from '../components/shell/PageSheet.svelte';
  import ListGroup from '../components/ui/ListGroup.svelte';
  import ListRow from '../components/ui/ListRow.svelte';
  import LogoutFlow from '../components/LogoutFlow.svelte';

  let logoutOpen = $state(false);
</script>

<DawnBand kicker={fmtDate(new Date(), 'long')} title={t('settings.title')} gear={false} />
<PageSheet>
  <p class="soon">{t('common.soon')}</p>
  <ListGroup>
    <ListRow icon="👤" title={t('settings.account')} sub={$session.user?.email || ''} />
    <ListRow icon="🎨" title={t('settings.accent')} value={t('accent.' + $accent)} />
    <ListRow icon="🧪" title={t('settings.demo')} sub={t('settings.demoHint')} href={href('prova')} chevron />
  </ListGroup>
  <ListGroup>
    <ListRow title={t('settings.logout')} tone="danger" onclick={() => (logoutOpen = true)} />
  </ListGroup>
</PageSheet>

<LogoutFlow bind:open={logoutOpen} />

<style>
  .soon { color: var(--ink3); font-size: 13px; padding: 0 4px; margin-top: 20px; }
</style>
