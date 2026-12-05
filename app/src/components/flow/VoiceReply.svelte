<script>
  // Risposta al vocale mandato dalla home (spike/vocale-flow, opzione C): card sopra la barra con quello che Flow ha
  // capito (la trascrizione, arrivata con la risposta) e la sua risposta, tagliata a 4 righe. Mentre aspetta: i
  // puntini. Le azioni immediate sono già applicate da flow-data.js; per le proposte e il resto "Apri Flow".
  // La mostra TabBar.svelte dopo l'invio; onclose la toglie.
  import { t } from '../../i18n/index.js';
  import { flow } from '../../lib/flow-data.js';
  import { href } from '../../lib/router.js';
  import { coachTextHTML } from '@legacy/coach-data.js';

  let { onclose = undefined } = $props();
  const last = $derived.by(() => {
    const ms = $flow.msgs;
    const i = ms.findLastIndex(m => m.ruolo === 'utente');
    if (i < 0) return null;
    return { heard: ms[i].testo, reply: ms.slice(i + 1).find(m => m.ruolo === 'coach') || null };
  });
  const errText = $derived($flow.error ? ($flow.error.key ? t($flow.error.key, $flow.error.params) : $flow.error.msg) : '');
</script>

<div class="vr" role="status" aria-live="polite">
  <button class="x" type="button" aria-label={t('flow.voice.close')} onclick={() => onclose?.()}>
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
  </button>
  {#if $flow.sending}
    <p class="wait"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>{t('flow.thinking')}</p>
  {:else if $flow.error}
    <p class="err">{errText}</p>
  {:else if last}
    {#if last.heard && last.heard !== '🎤'}<p class="heard">«{last.heard}»</p>{/if}
    <!-- testo dell'agente: blocchi già escapati da coachTextHTML (mai HTML del modello) -->
    {#if last.reply}<div class="ans">{@html coachTextHTML(last.reply.testo)}</div>{/if}
  {/if}
  <a class="open" href={href('flow')} onclick={() => onclose?.()}>{t('flow.voice.open')} ›</a>
</div>

<style>
  .vr {
    position: fixed; z-index: 41; left: calc(14px + var(--safe-left)); right: calc(14px + var(--safe-right));
    bottom: calc(var(--tabbar-gap) + var(--tabbar-h) + 34px); max-width: 480px; margin: 0 auto;
    padding: 14px 44px 12px 16px; border-radius: 22px; background: var(--paper); color: var(--ink);
    box-shadow: 0 14px 34px rgba(90, 45, 20, .18), inset 0 0 0 1px var(--line);
    animation: vr-in .32s cubic-bezier(.2, .8, .2, 1) both;
  }
  @keyframes vr-in { from { opacity: 0; transform: translateY(18px) scale(.97); } }
  .x { position: absolute; top: 4px; right: 4px; width: 44px; height: 44px; border: 0; background: none; color: var(--ink3); display: grid; place-items: center; }
  .heard { margin: 0 0 6px; font: italic 400 14px/1.4 var(--sans); color: var(--ink3); }
  .ans { font: 400 15px/1.45 var(--sans); display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
  .ans :global(p) { margin: 0 0 4px; }
  .ans :global(ul), .ans :global(ol) { margin: 0; padding-left: 18px; }
  .err { margin: 0; font: 500 14px/1.4 var(--sans); color: var(--ink2); }
  .wait { margin: 0; display: flex; align-items: center; gap: 10px; font: 500 14px var(--sans); color: var(--ink2); }
  .dots { display: inline-flex; gap: 4px; }
  .dots i { width: 6px; height: 6px; border-radius: 50%; background: var(--acc); animation: d 1s ease-in-out infinite; }
  .dots i:nth-child(2) { animation-delay: .15s; } .dots i:nth-child(3) { animation-delay: .3s; }
  @keyframes d { 50% { opacity: .3; transform: translateY(-3px); } }
  .open { display: inline-block; margin-top: 8px; min-height: 32px; line-height: 32px; font: 600 14px var(--sans); color: var(--acc); }
  @media (prefers-reduced-motion: reduce) { .vr, .dots i { animation: none; } }
</style>
