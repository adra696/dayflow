<script>
  // Lingua: elenco delle lingue del catalogo (oggi solo l'italiano); la scelta ricrea l'app ({#key $lang} in App.svelte).
  import { t, lang, LANGS, setLang } from '../../i18n/index.js';
  import ListGroup from '../../components/ui/ListGroup.svelte';
  import ListRow from '../../components/ui/ListRow.svelte';
</script>

<ListGroup title={t('impostazioni.lingua.group')} foot={t('impostazioni.lingua.foot')}>
  {#each LANGS as l (l)}
    <ListRow title={t('impostazioni.lingua.' + l)} onclick={() => setLang(l)} aria-pressed={$lang === l}>
      {#snippet trailing()}{#if $lang === l}<span class="ck" aria-hidden="true">✓</span>{/if}{/snippet}
    </ListRow>
  {/each}
</ListGroup>

<style>
  .ck { color: var(--acc); font-size: 18px; font-weight: 600; }
</style>
