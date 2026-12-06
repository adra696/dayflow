<script>
  // Abitudini: cerchi, 4 per riga. Si spunta tenendo premuto. Le settimanali mostrano "n di N" della settimana
  // e un "Salta" (giorno di riposo: non pesa sulla percentuale). In Focus restano solo quelle da fare.
  import { t } from '../../i18n/index.js';
  import { hold } from './hold.js';
  import HabitGlyph from '../../components/HabitGlyph.svelte';

  let { view, focus = false, onmark, onskip } = $props();

  const shown = $derived(focus ? view.habits.filter(h => !h.fatto && !h.saltato) : view.habits);
</script>

{#if view.habits.length && shown.length}
  <h3>{t('oggi.habits')}</h3>
  <div class="habs">
    {#each shown as h (h.id)}
      <div class="hab" class:done={h.fatto} class:skipped={h.saltato}>
        <button type="button" class="hb" aria-pressed={h.fatto} aria-describedby="oggi-hold-hint" disabled={h.saltato}
          use:hold={node => onmark(node, 'habit', h)}>
          <span class="c"><HabitGlyph icon={h.icon} glyph={h.glyph} size={26} /></span>
          <span class="n">{h.nome}</span>
        </button>
        {#if h.settimanale}
          <small>{h.saltato ? t('oggi.habitSkipped') : t('oggi.habitWeek', { done: h.week, total: h.target })}</small>
          {#if !h.fatto}
            <button type="button" class="skip" onclick={() => onskip(h)}>{h.saltato ? t('oggi.habitUnskip') : t('oggi.habitSkip')}</button>
          {/if}
        {/if}
      </div>
    {/each}
  </div>
{/if}

<style>
  h3 { font: 500 22px var(--serif); margin: 32px 0 12px; display: flex; align-items: baseline; gap: 10px; }

  .habs {
    display: grid; grid-template-columns: repeat(4, 1fr); row-gap: 16px; padding: 16px 6px;
    background: var(--card); border: 1px solid var(--card-edge); border-radius: var(--r-md);
  }
  .hab { display: flex; flex-direction: column; align-items: center; font-size: 12px; color: var(--ink2); text-align: center; min-width: 0; }
  .hb { display: flex; flex-direction: column; align-items: center; gap: 8px; width: 100%; min-width: 0; transition: transform .12s; font-size: 12px; }
  .hb:global(.pressing) { transform: scale(.96); transition: transform .28s ease-out; }
  .hb:disabled { cursor: default; }
  .c {
    position: relative; overflow: hidden; width: 58px; height: 58px; border-radius: 50%; background: var(--tile);
    display: grid; place-items: center; font-size: 24px; color: var(--ink2); border: 2px solid transparent;
  }
  .c::after { content: ''; position: absolute; inset: 0; background: var(--acc); opacity: .35; transform: scaleY(0); transform-origin: bottom; }
  :global(.pressing) .c::after { transform: scaleY(1); transition: transform .28s linear; }
  .n { max-width: 100%; overflow-wrap: anywhere; line-height: 1.3; }
  .done .c, :global(.exiting) .c { background: var(--paper); border-color: var(--acc); box-shadow: 0 0 0 4px var(--tile); color: var(--acc); }
  .done .c :global(svg .fill) { opacity: .22; }
  .done .n { color: var(--ink); font-weight: 600; }
  .skipped .c { background: transparent; border: 2px dashed var(--ink3); color: var(--ink3); }
  .skipped .n { color: var(--ink3); }
  small { font-size: 11px; color: var(--ink3); margin-top: 3px; font-weight: 400; }
  /* "Salta": testo piccolo, area di tocco ≥44px che non invade i vicini */
  .skip { position: relative; font-size: 11px; font-weight: 600; color: var(--acc); padding: 2px 8px; margin-top: 1px; }
  .skip::after { content: ''; position: absolute; inset: -12px -6px; }
</style>
