<script>
  // Gruppo di righe (spike/impostazioni.html): titolo piccolo, riquadro con le righe separate da filetti, nota sotto.
  let { title = '', foot = '', children } = $props();
  const uid = $props.id();
</script>

<section class="group" aria-labelledby={title ? 'g-' + uid : undefined}>
  {#if title}<h2 class="gtitle" id={'g-' + uid}>{title}</h2>{/if}
  <div class="card">{@render children?.()}</div>
  {#if foot}<p class="gfoot">{foot}</p>{/if}
</section>

<style>
  .group + :global(.group) { margin-top: 4px; }
  .gtitle { font-size: 12px; font-weight: 600; color: var(--ink3); margin: 20px 4px 0; }
  .card { background: var(--card); border: 1px solid var(--card-edge); border-radius: var(--r-md); padding: 0 16px; margin-top: 8px; }
  .gfoot { font-size: 12px; color: var(--ink3); margin: 8px 4px 0; line-height: 1.4; }
</style>
