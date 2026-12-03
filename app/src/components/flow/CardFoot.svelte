<script>
  // Piede delle card (spike/agente-a2.html, .cf): stato con spunta a sinistra, a destra "Annulla" (per undoMs
  // millisecondi dalla comparsa, poi sparisce) oppure "Apri ›" quando la card è un link.
  // undone (bindable) = annullata: al posto dello stato "Annullato", niente pulsante.
  import { onMount } from 'svelte';
  import { t } from '../../i18n/index.js';
  import FlowIcon from './FlowIcon.svelte';

  let { status = '', undoMs = 0, onundo = undefined, undone = $bindable(false), open = false } = $props();

  let live = $state(false);
  onMount(() => {
    if (!undoMs || !onundo || undone) return;
    live = true;
    const id = setTimeout(() => { live = false; }, undoMs);
    return () => clearTimeout(id);
  });

  function undo() {
    if (!live || undone) return;
    live = false;
    undone = true;
    onundo?.();
  }
</script>

<div class="cf">
  {#if undone}
    <span class="fs">{t('flow.card.undone')}</span>
  {:else}
    <span class="fs"><span class="ic"><FlowIcon name="check" size={15} /></span>{status}</span>
  {/if}
  {#if live && !undone}
    <button class="u" type="button" onclick={undo}>{t('flow.card.undo')}</button>
  {:else if open && !undone}
    <span class="u open" aria-hidden="true">{t('flow.card.open')} ›</span>
  {/if}
</div>

<style>
  .cf { display: flex; justify-content: space-between; align-items: center; min-height: 48px; margin-top: 8px; }
  .fs { display: inline-flex; align-items: center; gap: 6px; font: 600 13px var(--sans); color: var(--ink2); }
  .ic { color: var(--acc); }
  .u {
    border: 0; background: none; color: var(--acc); font: 600 14px var(--sans);
    min-height: 44px; padding: 0 4px 0 16px; display: inline-flex; align-items: center;
    transition: opacity .15s;
  }
  button.u:active { opacity: .55; }
</style>
