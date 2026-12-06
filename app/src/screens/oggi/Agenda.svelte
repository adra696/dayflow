<script>
  // Impegni: agenda unica con gli orari in colonna. Impegni ricorrenti (si spuntano tenendo premuto) ed eventi del
  // Calendario (solo da vedere); gli eventi "tutto il giorno" stanno in cima; quelli già passati in grigio.
  import { t } from '../../i18n/index.js';
  import { hold } from './hold.js';
  import { timeLabel } from '../../lib/oggi-data.js';

  let { view, focus = false, onmark } = $props();

  const shown = $derived(focus ? view.agenda.filter(r => !(r.kind === 'ric' && r.fatto)) : view.agenda);
</script>

{#if view.agenda.length && shown.length}
  <h3>{t('oggi.agenda')}</h3>
  <div class="agenda">
    {#each shown as r (r.key)}
      {#if r.kind === 'ric'}
        <button type="button" class="ag" class:past={r.past} class:done={r.fatto} aria-pressed={r.fatto} aria-describedby="oggi-hold-hint"
          use:hold={node => onmark(node, 'ric', r)}>
          <span class="h">{r.ora ? timeLabel(r.ora) : t('oggi.noTime')}</span><span class="t">{r.titolo}</span>
          <span class="ring" aria-hidden="true">✓</span>
        </button>
      {:else}
        <div class="ag" class:past={r.past}>
          <span class="h" class:ad={r.allDay}>{r.allDay ? t('oggi.allDay') : timeLabel(r.ora)}</span><span class="t">{r.titolo}</span>
        </div>
      {/if}
    {/each}
  </div>
{/if}

<style>
  h3 { font: 500 22px var(--serif); margin: 32px 0 12px; }

  .agenda { background: var(--card); border: 1px solid var(--card-edge); border-radius: var(--r-md); padding: 2px 16px; }
  .ag { display: flex; align-items: center; gap: 14px; width: 100%; padding: 13px 0; font-size: 15px; min-height: 48px; text-align: left; transition: transform .12s; }
  .ag + .ag { border-top: 1px solid var(--line); }
  .ag:global(.pressing) { transform: scale(.96); transition: transform .28s ease-out; }
  .h { width: 52px; flex: none; font: 500 16px var(--serif); color: var(--acc); }
  .h.ad { font: 500 11px/1.2 var(--sans); }
  .t { overflow-wrap: anywhere; min-width: 0; }
  .past .h, .past .t { color: var(--ink3); }
  .ring {
    position: relative; overflow: hidden; margin-left: auto; width: 22px; height: 22px; border-radius: 50%; border: 1.5px solid var(--ink3);
    display: grid; place-items: center; font-size: 12px; color: transparent; flex: none;
  }
  .ring::after { content: ''; position: absolute; inset: 0; background: var(--acc); opacity: .35; transform: scaleY(0); transform-origin: bottom; }
  :global(.pressing) .ring::after { transform: scaleY(1); transition: transform .28s linear; }
  .done .ring, :global(.exiting) .ring { background: var(--acc); border-color: var(--acc); color: var(--on-acc); }
  .done .t, :global(.exiting) .t { color: var(--ink3); text-decoration: line-through; text-decoration-color: var(--acc); }
</style>
