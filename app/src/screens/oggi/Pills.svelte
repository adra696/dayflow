<script>
  // Etichette della fascia, su una riga sola (spike/home.html, A4): % fatto > prossimo impegno > allenamento.
  // Quando non c'è spazio si nascondono da destra, intere. Allenamento in corso: solo quello, col cronometro.
  // "% fatto" è il pulsante del Focus (onfocus null = modalità Focus spenta: etichetta semplice).
  import { t } from '../../i18n/index.js';
  import { href } from '../../lib/router.js';
  import { fmtClock } from '@legacy/allenamenti-data.js';
  import { timeLabel } from '../../lib/oggi-data.js';

  // view = oggiView(); liveNow = ms (aggiornato ogni secondo solo con l'allenamento in corso)
  let { view, focus = false, liveNow = 0, onfocus } = $props();

  let row = $state();
  const wk = $derived(view.workout);
  const live = $derived(!!wk && wk.st === 'live');
  const next = $derived(view.next);
  const evWhen = $derived(!next ? '' : next.inMin != null && next.inMin <= 90 ? t('oggi.ev.inMin', { min: next.inMin }) : timeLabel(next.ora));
  const wkText = $derived(!wk ? '' : wk.st === 'rest' ? t('oggi.wk.rest') : wk.st === 'done' ? (wk.min ? t('oggi.wk.done', { name: wk.name, min: wk.min }) : t('oggi.wk.doneNoMin', { name: wk.name })) : wk.name);

  // si riparte da tutte visibili e si nasconde da destra (prima l'allenamento, poi l'impegno) finché la riga ci sta
  function fit() {
    if (!row) return;
    const pills = [...row.querySelectorAll('.pill')];
    pills.forEach(p => { p.hidden = false; });
    for (const sel of ['.wk', '.ev']) {
      if (row.scrollWidth <= row.clientWidth + 0.5) break;
      const p = row.querySelector(sel);
      if (p) p.hidden = true;
    }
  }
  $effect(() => {
    // si rifà a ogni cambio di etichetta (e al ridimensionamento / al caricamento dei font)
    view.pct; evWhen; next?.titolo; wkText; live; focus;
    fit();
    const on = () => fit();
    window.addEventListener('resize', on);
    document.fonts?.ready.then(on);
    return () => window.removeEventListener('resize', on);
  });
</script>

<div class="pills" bind:this={row}>
  {#if live}
    <a class="pill wk st-live" href={href('allenamento')}>
      <span class="live" aria-hidden="true"></span><b>{fmtClock(liveNow - wk.start)}</b> {wk.name}
    </a>
  {:else}
    {#if onfocus}
      <button type="button" class="pill focus-pill" class:on={focus} aria-pressed={focus} onclick={onfocus}>
        <b>{view.pct}%</b> {t('oggi.doneSuffix')}
      </button>
    {:else}
      <!-- modalità Focus spenta in Impostazioni: solo la percentuale -->
      <span class="pill"><b>{view.pct}%</b> {t('oggi.doneSuffix')}</span>
    {/if}
    {#if next}
      <a class="pill ev" href={href('calendario')}><b>{evWhen}</b> · {next.titolo}</a>
    {/if}
    {#if wk}
      <a class="pill wk st-{wk.st}" href={href('allenamento')}>
        {#if wk.st === 'rest'}🌙{:else if wk.st === 'done'}✓{:else}🏋️{/if} {wkText}
      </a>
    {/if}
  {/if}
</div>

<style>
  .pills { display: flex; gap: 8px; margin-top: 10px; flex-wrap: nowrap; overflow: hidden; }
  .pill {
    position: relative; white-space: nowrap; flex: none; background: var(--glass); border-radius: var(--r-full);
    padding: 8px 12px; font-size: 13px; font-weight: 500; color: var(--ink);
  }
  /* area di tocco ≥44px senza cambiare l'aspetto */
  .pill::after { content: ''; position: absolute; inset: -7px 0; }
  .pill b { font: 600 14px var(--serif); }
  .live { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--alert); margin-right: 6px; vertical-align: 1px; animation: blink 1.2s infinite; }
  .wk.st-live { background: var(--ink); color: var(--paper); }
  .wk.st-done, .wk.st-rest { color: var(--ink2); }
  /* Focus acceso: capsula nel tenue dell'accento, testo e filo d'accento */
  .focus-pill.on { background: var(--acc-soft); color: var(--acc); box-shadow: inset 0 0 0 1px var(--acc); }
  @keyframes blink { 50% { opacity: .3; } }
</style>
