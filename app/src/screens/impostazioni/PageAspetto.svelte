<script>
  // Aspetto: tema (Automatico / Chiaro / Scuro, lib/theme.js) e colore d'accento.
  import { t } from '../../i18n/index.js';
  import { THEMES, theme, setTheme } from '../../lib/theme.js';
  import ListGroup from '../../components/ui/ListGroup.svelte';
  import ListRow from '../../components/ui/ListRow.svelte';
  import AccentPicker from '../../components/AccentPicker.svelte';
</script>

<ListGroup title={t('impostazioni.aspetto.themeGroup')} foot={t('impostazioni.aspetto.themeFoot')}>
  {#each THEMES as th (th)}
    <ListRow title={t('impostazioni.aspetto.theme.' + th)} onclick={() => setTheme(th)} aria-pressed={$theme === th}>
      {#snippet trailing()}{#if $theme === th}<span class="ck" aria-hidden="true">✓</span>{/if}{/snippet}
    </ListRow>
  {/each}
</ListGroup>

<ListGroup title={t('impostazioni.aspetto.group')} foot={t('impostazioni.aspetto.foot')}>
  <AccentPicker />
</ListGroup>

<style>
  .ck { color: var(--acc); font-size: 18px; font-weight: 600; }
</style>
