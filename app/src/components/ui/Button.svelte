<script>
  // Pulsante. variant: 'primary' (inchiostro pieno) · 'secondary' (riquadro) · 'text' (solo testo accento) · 'danger' (rosso).
  // block = larghezza piena. Con href diventa un link con lo stesso aspetto.
  let { variant = 'primary', type = 'button', block = false, href = undefined, disabled = false, children, ...rest } = $props();
</script>

{#if href}
  <a class="btn {variant}" class:block {href} {...rest}>{@render children?.()}</a>
{:else}
  <button class="btn {variant}" class:block {type} {disabled} {...rest}>{@render children?.()}</button>
{/if}

<style>
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 8px;
    min-height: 48px; padding: 0 24px; border-radius: var(--r-full);
    font: 600 15px/1.2 var(--sans); text-align: center;
    transition: transform .15s, background .2s, opacity .2s;
  }
  .btn:active:not(:disabled) { transform: scale(.97); }
  .btn:disabled { opacity: .45; cursor: default; }
  .block { display: flex; width: 100%; min-height: 52px; font-size: 16px; }

  .primary { background: var(--ink); color: var(--paper); }
  .secondary { background: var(--tile); color: var(--ink); font-weight: 500; }
  .text { background: transparent; color: var(--acc); font-weight: 500; min-height: 44px; padding: 0 12px; }
  .text:hover:not(:disabled) { background: var(--tile); }
  .danger { background: var(--alert); color: var(--on-alert); }
</style>
