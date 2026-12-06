<script>
  // Guscio delle card di Flow (spike/agente-a2.html, .card): riquadro --tile, raggio --r-lg, occhiello maiuscolo.
  // href → la card intera è un link (stato premuto); off → card spenta (azione annullata / non applicata).
  // Gli stili di titolo (.ct), sottotitolo (.cs), data grande (.dt) e spostamento (.mv/.dp) stanno qui, :global sotto
  // .fcard, così le card specifiche (ActionCard, EventCard, ProposalCard, WeekCard) li condividono.
  let { kicker = '', href = null, off = false, label = undefined, children, foot } = $props();
</script>

{#if href}
  <a class="fcard link" class:off {href} aria-label={label}>
    {#if kicker}<div class="ck">{kicker}</div>{/if}
    {@render children?.()}
    {@render foot?.()}
  </a>
{:else}
  <div class="fcard" class:off>
    {#if kicker}<div class="ck">{kicker}</div>{/if}
    {@render children?.()}
    {@render foot?.()}
  </div>
{/if}

<style>
  .fcard {
    display: block; background: var(--card); border: 1px solid var(--card-edge); color: var(--ink); border-radius: var(--r-lg); padding: 16px 16px 4px;
    transition: opacity .2s, transform .15s var(--ease-out);
  }
  .link { -webkit-tap-highlight-color: transparent; }
  .link:active { transform: scale(.985); }
  .off { opacity: .55; }
  .off :global(.ct) { text-decoration: line-through; }
  .ck { font: 600 11px var(--sans); letter-spacing: .9px; text-transform: uppercase; color: var(--ink3); margin-bottom: 12px; }

  .fcard :global(.ct) { font: 500 24px/1.1 var(--serif); letter-spacing: -.4px; overflow-wrap: anywhere; }
  .fcard :global(.cs) { margin-top: 3px; font: 500 14px var(--sans); color: var(--ink2); }

  /* data grande (impegno, allenamento, cardio) */
  .fcard :global(.c-cal) { display: flex; gap: 14px; align-items: center; }
  .fcard :global(.c-cal > div:last-child) { min-width: 0; }
  .fcard :global(.dt) {
    width: 72px; height: 80px; flex: none; border-radius: 20px; background: var(--acc); color: var(--on-acc);
    display: grid; place-content: center; text-align: center;
  }
  .fcard :global(.dt small) { font: 600 12px var(--sans); letter-spacing: 1.2px; }
  .fcard :global(.dt b) { font: 500 38px/1 var(--serif); letter-spacing: -1px; }

  /* spostamento mer → gio */
  .fcard :global(.mv) { display: flex; align-items: center; gap: 10px; margin-top: 14px; }
  .fcard :global(.dp) {
    flex: 1; height: 68px; border-radius: 20px; background: var(--paper);
    display: grid; place-content: center; text-align: center;
  }
  .fcard :global(.dp small) { font: 600 12px var(--sans); letter-spacing: 1.2px; color: var(--ink3); }
  .fcard :global(.dp b) { font: 500 30px/1.05 var(--serif); letter-spacing: -.6px; color: var(--ink3); }
  .fcard :global(.dp.to) { background: var(--acc); }
  .fcard :global(.dp.to small) { color: color-mix(in srgb, var(--on-acc) 80%, transparent); }
  .fcard :global(.dp.to b) { color: var(--on-acc); }
  .fcard :global(.mv .ar) { width: 28px; height: 28px; color: var(--acc); flex: none; }
</style>
