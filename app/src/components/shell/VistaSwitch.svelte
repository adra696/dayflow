<script>
  // Switch "Rito · Calendario" nella fascia di Pianifica (spike/barra-flow/tendina.html, .seg).
  import { t } from '../../i18n/index.js';
  import { vista, setVista } from '../../lib/pianifica-vista.js';
</script>

<div class="seg" role="group" aria-label={t('pianifica.vista')}>
  <button type="button" class:on={$vista === 'rito'} aria-pressed={$vista === 'rito'} onclick={() => setVista('rito')}>{t('pianifica.vistaRito')}</button>
  <button type="button" class:on={$vista === 'cal'} aria-pressed={$vista === 'cal'} onclick={() => setVista('cal')}>{t('pianifica.vistaCal')}</button>
</div>

<style>
  .seg { display: flex; margin-top: 10px; padding: 3px; border-radius: 12px; background: rgba(255, 255, 255, .45); }
  :global(:root[data-mode='dark']) .seg { background: rgba(255, 255, 255, .08); }
  .seg button {
    flex: 1; min-height: 36px; border-radius: 9px; font: 500 14px var(--sans); color: var(--ink2);
    transition: background .2s, color .2s;
  }
  .seg button.on { background: var(--paper); color: var(--ink); font-weight: 600; box-shadow: 0 1px 3px rgba(90, 45, 20, .12); }
</style>
