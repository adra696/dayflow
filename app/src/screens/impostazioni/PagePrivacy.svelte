<script>
  // Privacy: sintesi dell'informativa del sito (sito/privacy.html, stessa email e stessi contenuti per l'app) +
  // link alla pagina completa. Testi in i18n/it-privacy.js.
  import { t } from '../../i18n/index.js';
  import ListGroup from '../../components/ui/ListGroup.svelte';
  import ListRow from '../../components/ui/ListRow.svelte';

  const EMAIL = 'dayflow.info@gmail.com';
  const FULL_URL = 'https://adra696.github.io/dayflow/sito/privacy.html';
</script>

<p class="lead">{t('privacy.intro')}<small>{t('privacy.updated')}</small></p>

<ListGroup title={t('privacy.whoTitle')}>
  <p class="pp">{t('privacy.who')}</p>
  <ListRow title={t('privacy.contact')} value={EMAIL} href={'mailto:' + EMAIL} />
</ListGroup>
<ListGroup title={t('privacy.dataTitle')}>
  <p class="pp">{t('privacy.account')}</p>
  <p class="pp">{t('privacy.content')}</p>
  <p class="pp">{t('privacy.where')}</p>
  <p class="pp">{t('privacy.feedback')}</p>
  <p class="pp">{t('privacy.usage')}</p>
</ListGroup>
<ListGroup title={t('privacy.aiTitle')}>
  <p class="pp">{t('privacy.ai')}</p>
  <p class="pp">{t('privacy.aiOld')}</p>
</ListGroup>
<ListGroup title={t('privacy.rightsTitle')}>
  <p class="pp">{t('privacy.rights')}</p>
  <p class="pp">{t('privacy.deleteHint')}</p>
</ListGroup>
<ListGroup title={t('privacy.notTitle')}>
  <p class="pp">{t('privacy.not')}</p>
</ListGroup>
<ListGroup>
  <ListRow title={t('privacy.full')} href={FULL_URL} target="_blank" rel="noopener" chevron />
</ListGroup>

<style>
  .lead { font-size: 14px; line-height: 1.45; color: var(--ink2); margin: 16px 4px 0; }
  .lead small { display: block; font-size: 12px; color: var(--ink3); margin-top: 6px; }
  .pp { font-size: 14px; line-height: 1.45; color: var(--ink); margin: 0; padding: 12px 0; }
  .pp + .pp { border-top: 1px solid var(--line); }
  .pp + :global(.lrow) { border-top: 1px solid var(--line); }
</style>
