<script>
  // Velo del vocale in home (spike/vocale-flow, opzione C senza trascrizione e senza scritte sotto i tasti): la
  // schermata si sfoca, un alone caldo sale dal cerchio di Flow e respira con la voce ($voice.level), in alto il
  // pallino rosso e il tempo. Due bersagli ai lati del cerchio: ✕ a sinistra (annulla), lucchetto a destra (mani
  // libere). Il gesto lo segue TabBar.svelte (zone = 'cancel' | 'lock' | null mentre il dito trascina); a mani libere
  // ✕ annulla e il cerchio (che diventa "invia") manda. Sta sotto la barra (z 39): il cerchio resta sopra il velo.
  import { t } from '../../i18n/index.js';
  import { voice } from '../../lib/flow-voice.js';
  import { reducedMotion } from '../../lib/focus.js';

  let { zone = null, locked = false, oncancel = undefined } = $props();
  const p2 = n => String(n).padStart(2, '0');
  const time = $derived(`${Math.floor($voice.ms / 60000)}:${p2(Math.floor($voice.ms / 1000) % 60)}`);
  const still = reducedMotion();
  // alone: grande quanto la voce (0..1), con un minimo che respira anche in silenzio
  const scale = $derived(still ? 1 : 0.78 + Math.min(1, $voice.level) * 0.55);
</script>

<div class="veil" class:cancel={zone === 'cancel'} aria-hidden="true">
  <div class="aura" style:transform="translateX(-50%) scale({scale})"></div>
</div>
<div class="hud" role="status" aria-live="polite">
  <span class="dot" class:still aria-hidden="true"></span>
  <span class="tm">{time}</span>
  <span class="sr-only">{t('flow.voice.rec')}</span>
</div>
<button class="tg x" class:hot={zone === 'cancel'} type="button" aria-label={t('flow.voice.cancel')} tabindex={locked ? 0 : -1}
  onclick={() => oncancel?.()}>
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
</button>
<span class="tg lk" class:hot={zone === 'lock'} class:on={locked} aria-hidden="true">
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <rect x="5" y="11" width="14" height="10" rx="2.5" />
    {#if locked}<path d="M8 11V8a4 4 0 0 1 8 0v3" />{:else}<path d="M8 11V8a4 4 0 0 1 7.6-1.7" />{/if}
  </svg>
</span>

<style>
  .veil {
    position: fixed; inset: 0; z-index: 39; overflow: hidden;
    background: color-mix(in srgb, var(--paper) 38%, transparent);
    -webkit-backdrop-filter: blur(14px) saturate(1.2); backdrop-filter: blur(14px) saturate(1.2);
    animation: veil-in .28s ease both;
  }
  .aura {
    position: absolute; left: 50%; bottom: calc(var(--tabbar-gap) - 260px); width: 620px; height: 620px; border-radius: 50%;
    background: radial-gradient(closest-side, color-mix(in srgb, var(--acc) 55%, transparent) 0%,
      color-mix(in srgb, var(--acc) 26%, transparent) 45%, transparent 100%);
    transform-origin: 50% 50%; transition: transform .12s linear, filter .25s, opacity .25s;
    animation: aura-in .5s cubic-bezier(.2, .8, .2, 1) both;
  }
  .veil.cancel .aura { filter: grayscale(1); opacity: .45; }
  @keyframes veil-in { from { opacity: 0; } }
  @keyframes aura-in { from { opacity: 0; translate: 0 120px; } }

  .hud {
    position: fixed; z-index: 41; left: 50%; top: calc(var(--safe-top) + 18px); transform: translateX(-50%);
    display: flex; align-items: center; gap: 8px; padding: 8px 14px; border-radius: 20px;
    background: color-mix(in srgb, var(--paper) 70%, transparent); font: 500 15px var(--mono); color: var(--ink);
    animation: veil-in .28s ease both;
  }
  .dot { width: 9px; height: 9px; border-radius: 50%; background: #e5484d; animation: blink 1.1s ease-in-out infinite; }
  .dot.still { animation: none; }
  @keyframes blink { 50% { opacity: .25; } }

  /* bersagli ai lati del cerchio, alla sua altezza */
  .tg {
    position: fixed; z-index: 41; bottom: calc(var(--tabbar-gap) + var(--tabbar-h) + 40px);
    width: 54px; height: 54px; border-radius: 50%; display: grid; place-items: center; border: 0;
    background: color-mix(in srgb, var(--paper) 78%, transparent); color: var(--ink2);
    box-shadow: 0 6px 18px rgba(90, 45, 20, .12), inset 0 0 0 1px var(--line);
    transition: transform .25s cubic-bezier(.34, 1.45, .5, 1), background .2s, color .2s;
    animation: tg-in .32s cubic-bezier(.34, 1.45, .5, 1) both;
  }
  .x { left: calc(50% - 128px); }
  .lk { left: calc(50% + 74px); pointer-events: none; }
  .x.hot { transform: scale(1.22); background: #e5484d; color: #fff; }
  .lk.hot, .lk.on { transform: scale(1.18); background: var(--acc); color: var(--on-acc); }
  @keyframes tg-in { from { opacity: 0; transform: scale(.6); } }

  @media (prefers-reduced-motion: reduce) {
    .veil, .aura, .hud, .tg { animation: none; }
    .aura { transition: none; }
  }
</style>
