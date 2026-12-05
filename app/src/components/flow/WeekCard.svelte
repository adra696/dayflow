<script>
  // Numeri della settimana (spike/agente-a2.html, cardStats): tre numeri grandi Fraunces con etichetta, un consiglio
  // (tip, parte evidenziata in accento) e un pulsante contorno facoltativo. Da Flow: weekStats() (3 o 4 numeri) + consiglio.
  // stats = [{ n, l }]; tip = { before, strong, after } (testo già tradotto); cta = etichetta; oncta = tocco.
  import { t } from '../../i18n/index.js';
  import FlowCard from './FlowCard.svelte';

  let { stats = [], tip = null, cta = '', oncta = undefined } = $props();
</script>

<FlowCard kicker={t('flow.card.kWeek')}>
  <div class="st3" class:four={stats.length > 3} style:grid-template-columns="repeat({Math.max(1, stats.length)}, 1fr)">
    {#each stats as s, i (i)}
      <div><b>{s.n}</b><span>{s.l}</span></div>
    {/each}
  </div>
  {#if tip}
    <p class="tip">{tip.before}{#if tip.strong}<b>{tip.strong}</b>{/if}{tip.after ?? ''}</p>
  {/if}
  {#snippet foot()}
    {#if cta}<button class="cbtn2" type="button" onclick={oncta}>{cta}</button>{:else}<div class="pad"></div>{/if}
  {/snippet}
</FlowCard>

<style>
  .st3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
  .st3 b { display: block; font: 500 34px/1 var(--serif); letter-spacing: -1px; }
  .st3.four b { font-size: 27px; letter-spacing: -.6px; }
  .st3 span { display: block; margin-top: 5px; font: 500 12px var(--sans); color: var(--ink2); }
  .tip { margin: 14px 0 8px; padding: 12px 14px; border-radius: var(--r-md); background: var(--paper); font: 500 14px/1.4 var(--sans); color: var(--ink); }
  .tip b { color: var(--acc); font-weight: 600; }
  .cbtn2 {
    width: 100%; margin: 0 0 12px; min-height: 48px; padding: 0 18px; border-radius: var(--r-full);
    border: 1.5px solid var(--acc); color: var(--acc); background: transparent; font: 600 14px var(--sans);
    transition: background .15s, transform .15s var(--ease-out);
  }
  .cbtn2:active { background: var(--acc-soft); transform: scale(.98); }
  .pad { height: 12px; }
</style>
