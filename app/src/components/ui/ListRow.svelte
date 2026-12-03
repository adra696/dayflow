<script>
  // Riga di lista (spike/impostazioni.html): icona (emoji o snippet), titolo (+ sottotitolo), valore, chevron.
  // Con href = link, con onclick = pulsante, senza = riga statica. tone: '' · 'acc' · 'danger' (centrata, rossa).
  // trailing = snippet a destra al posto di valore/chevron (es. uno Switch: in quel caso la riga resta statica).
  let { title, sub = '', value = '', icon = '', chevron = false, href = undefined, onclick = undefined, tone = '', leading, trailing, ...rest } = $props();

  const tag = $derived(href ? 'a' : onclick ? 'button' : 'div');
</script>

<svelte:element this={tag} class="row lrow {tone}" class:static={!href && !onclick} {href}
  type={tag === 'button' ? 'button' : undefined} {onclick} {...rest}>
  {#if leading}{@render leading()}{:else if icon}<span class="emo" aria-hidden="true">{icon}</span>{/if}
  <span class="lb">{title}{#if sub}<small>{sub}</small>{/if}</span>
  {#if trailing}
    {@render trailing()}
  {:else}
    {#if value}<span class="v">{value}</span>{/if}
    {#if chevron}<span class="ch" aria-hidden="true">›</span>{/if}
  {/if}
</svelte:element>

<style>
  .row {
    display: flex; align-items: center; gap: 12px; min-height: 52px; width: 100%;
    background: none; border: 0; color: var(--ink); font-size: 15px; text-align: left; padding: 4px 0;
  }
  /* filetto tra righe consecutive (anche di istanze diverse: selettore globale sulla classe propria) */
  :global(.lrow + .lrow) { border-top: 1px solid var(--line); }
  .row:not(.static) { cursor: pointer; }
  .lb { flex: 1; min-width: 0; }
  .lb small { display: block; font-size: 12px; color: var(--ink3); }
  .v { color: var(--ink2); font-size: 14px; white-space: nowrap; }
  .ch { color: var(--ink3); font-size: 20px; line-height: 1; }
  .emo { font-size: 20px; width: 28px; text-align: center; flex: none; }
  .acc { color: var(--acc); font-weight: 600; }
  .danger { color: var(--alert); font-weight: 600; justify-content: center; }
  .danger .lb { flex: none; }
  .row:focus-visible { outline-offset: -2px; border-radius: 10px; }
</style>
