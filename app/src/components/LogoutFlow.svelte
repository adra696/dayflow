<script>
  // Uscita (= requestLogout della vecchia app): conferma → sincronizzazione di giorni + allenamenti a dialog aperto
  // (busy) → se non riesce, secondo dialog "Esci comunque" → logout() di lib/data.js (pulizia come doLogout).
  // Uso: <LogoutFlow bind:open /> e open = true dal pulsante "Esci".
  import { t } from '../i18n/index.js';
  import { logoutWarnings, logoutFlush, logout } from '../lib/data.js';
  import ConfirmDialog from './ui/ConfirmDialog.svelte';

  let { open = $bindable(false) } = $props();

  let busy = $state('');
  let failOpen = $state(false);
  let warn = $state('');

  $effect(() => {
    if (open) warn = logoutWarnings().localEvents ? t('logout.eventsWarn') : '';
  });

  async function go() {
    busy = t('logout.busy');
    const ok = await logoutFlush();
    busy = '';
    if (!open) return; // chiuso nel frattempo
    open = false;
    if (ok) await logout();
    else failOpen = true;
  }
</script>

<ConfirmDialog bind:open title={t('logout.title')} message={t('logout.msg')} {warn} confirmLabel={t('logout.ok')}
  autoClose={false} {busy} onconfirm={go} />
<ConfirmDialog bind:open={failOpen} title={t('logout.failTitle')} message={t('logout.failMsg')} {warn}
  confirmLabel={t('logout.force')} onconfirm={() => logout()} />
