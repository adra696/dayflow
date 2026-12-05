<script module>
  let shown = null;   // ultima posizione disegnata (0 = Rito, 1 = Calendario), condivisa fra le istanze
</script>

<script>
  // Switch "Rito · Calendario" nella fascia di Pianifica (spike/barra-flow/tendina.html, .seg), stile segmented
  // control iOS: la pastiglia chiara scorre fra le due voci; si tocca una voce oppure si trascina la pastiglia
  // (segue il dito, al rilascio va sulla metà più vicina). data-hswipe: il trascinamento non cambia schermata.
  // Lo switch sta dentro Rito e dentro Calendario, quindi a ogni cambio di vista ne nasce uno nuovo: `shown` (del
  // modulo) ricorda dov'era la pastiglia, così quello nuovo parte da lì e scorre fino alla voce scelta.
  import { onMount } from 'svelte';
  import { t } from '../../i18n/index.js';
  import { vista, setVista } from '../../lib/pianifica-vista.js';
  import { reducedMotion } from '../../lib/focus.js';

  const target = $derived($vista === 'cal' ? 1 : 0);
  let pos = $state(shown ?? ($vista === 'cal' ? 1 : 0));
  let drag = $state(false);
  let ready = false;     // la prima posizione (quella dello switch di prima) è disegnata
  let seg;
  let s = null;          // gesto in corso
  let noClick = false;   // click dopo un trascinamento: ignorato

  onMount(() => {
    requestAnimationFrame(() => { ready = true; if (!drag) pos = target; });
  });
  $effect(() => { const v = target; if (ready && !drag) pos = v; });
  $effect(() => { shown = pos; });

  function down(e) {
    if (e.button > 0) return;
    s = { id: e.pointerId, x0: e.clientX, p0: target, w: Math.max(1, seg.clientWidth / 2 - 3), on: false };
  }
  function move(e) {
    if (!s || e.pointerId !== s.id) return;
    const dx = e.clientX - s.x0;
    if (!s.on) {
      if (Math.abs(dx) < 6) return;
      s.on = true; drag = true;
      try { seg.setPointerCapture(e.pointerId); } catch {}
    }
    pos = Math.min(1, Math.max(0, s.p0 + dx / s.w));
  }
  function up(e) {
    if (!s || e.pointerId !== s.id) return;
    const was = s.on;
    s = null;
    if (!was) return;
    noClick = true; setTimeout(() => { noClick = false; }, 0);
    drag = false;
    const v = pos > 0.5 ? 'cal' : 'rito';
    pos = v === 'cal' ? 1 : 0;
    if (v !== $vista) setVista(v);
  }
  function pick(v) {
    if (noClick) return;
    setVista(v);
  }
</script>

<div class="seg" role="group" aria-label={t('pianifica.vista')} data-hswipe bind:this={seg}
  onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}>
  <span class="thumb" class:drag class:still={reducedMotion()} style:transform="translateX({pos * 100}%)" aria-hidden="true"></span>
  <button type="button" class:on={pos < 0.5} aria-pressed={$vista === 'rito'} onclick={() => pick('rito')}>{t('pianifica.vistaRito')}</button>
  <button type="button" class:on={pos >= 0.5} aria-pressed={$vista === 'cal'} onclick={() => pick('cal')}>{t('pianifica.vistaCal')}</button>
</div>

<style>
  .seg {
    position: relative; display: flex; margin-top: 10px; padding: 3px; border-radius: 12px;
    background: rgba(255, 255, 255, .45); touch-action: pan-y; user-select: none; -webkit-user-select: none;
  }
  :global(:root[data-mode='dark']) .seg { background: rgba(255, 255, 255, .08); }
  .thumb {
    position: absolute; top: 3px; bottom: 3px; left: 3px; width: calc(50% - 3px); border-radius: 9px;
    background: var(--paper); box-shadow: 0 1px 3px rgba(90, 45, 20, .12), 0 3px 8px rgba(90, 45, 20, .06);
    transition: transform .34s cubic-bezier(.25, .9, .3, 1);
  }
  .thumb.drag, .thumb.still { transition: none; }
  .seg button {
    position: relative; flex: 1; min-height: 36px; border-radius: 9px; background: none;
    font: 500 14px var(--sans); color: var(--ink2); transition: color .2s;
  }
  .seg button.on { color: var(--ink); font-weight: 600; }
</style>
