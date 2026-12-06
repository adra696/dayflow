<script>
  // Versione privata aperta da un account che non è tra i proprietari (lib/owner.js): link alla versione tester.
  import { t } from '../i18n/index.js';
  import { logout } from '../lib/data.js';
  import { TESTER_HREF } from '../lib/owner.js';
  import Button from '../components/ui/Button.svelte';
</script>

<main class="privata">
  <h1>{t('privata.title')}</h1>
  <p>{t('privata.text')}</p>
  <Button block href={TESTER_HREF}>{t('privata.open')}</Button>
  <Button variant="text" block onclick={() => logout()}>{t('privata.logout')}</Button>
</main>

<style>
  .privata { min-height: 100dvh; display: flex; flex-direction: column; justify-content: center; gap: 16px; padding: 32px 24px; text-align: center; }
  h1 { font-size: 24px; margin: 0; }
  p { font-size: 16px; margin: 0; color: var(--ink2); }
</style>
