<script>
  // Foglio dal basso (spike/discover-d2e.html, foglio articolo).
  // - Chiusura: pulsante ✕, tocco sul velo, Esc, trascinando giù la maniglia (>110px) o tirando giù il contenuto
  //   quando è già in cima (>110px, o >20px con un colpo veloce).
  // - Accessibile: role="dialog" + aria-modal, focus dentro al foglio all'apertura, Tab intrappolato, focus restituito
  //   a chi l'ha aperto alla chiusura. animazioni sempre attive (anche con "Riduci movimento").
  // open è bindable; onclose viene chiamato a ogni chiusura chiesta dall'utente.
  import { tick } from 'svelte';
  import { t } from '../../i18n/index.js';
  import { trapFocus } from '../../lib/focus.js';
  import Icon from '../Icon.svelte';

  let { open = $bindable(false), label = '', height = '90%', onclose = undefined, children, footer } = $props();

  let sheet = $state();
  let body = $state();
  let drag = $state(false);
  let dy = $state(0);
  let opener = null;

  const CLOSE_PX = 110;

  function close() {
    open = false;
    onclose?.();
  }

  // apertura/chiusura: focus, trap, scroll della pagina sotto bloccato
  $effect(() => {
    if (!open) return;
    opener = document.activeElement;
    const untrap = trapFocus(sheet);
    const prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    tick().then(() => { if (open && sheet && !sheet.contains(document.activeElement)) sheet.focus(); });
    return () => {
      untrap();
      document.documentElement.style.overflow = prevOverflow;
      dy = 0; drag = false;
      if (opener && opener.focus && document.contains(opener)) opener.focus();
      opener = null;
    };
  });

  function onKey(e) {
    if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  }

  // ── maniglia: trascinamento con puntatore (dito, mouse, penna) ──
  let gy = null;
  function gripDown(e) {
    if (e.target.closest('button')) return;
    gy = e.clientY; dy = 0; drag = true; gv = 0; gl = 0; gt = performance.now();
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  let gv = 0, gt = 0, gl = 0;
  function gripMove(e) {
    if (gy === null) return;
    const now = performance.now(), nd = Math.max(0, e.clientY - gy);
    if (now > gt) gv = 0.7 * ((nd - gl) / (now - gt)) + 0.3 * gv;
    gt = now; gl = nd; dy = nd;
  }
  function gripEnd() {
    if (gy === null) return;
    gy = null; drag = false;
    if (dy > CLOSE_PX || (dy > 20 && gv > 0.5)) close(); else dy = 0;
  }

  // ── contenuto: scroll nativo; si aggancia solo se è in cima e il dito va in giù ──
  const pull = { on: false, y0: null, top: false, t: 0, y: 0, v: 0 };
  function trackV(y) {
    const now = performance.now(), dt = now - pull.t;
    if (dt > 0) pull.v = 0.7 * ((y - pull.y) / dt) + 0.3 * pull.v;
    pull.t = now; pull.y = y;
  }
  function touchStart(e) {
    if (e.touches.length !== 1) { pull.y0 = null; return; }
    pull.y0 = e.touches[0].clientY; pull.top = body.scrollTop <= 0;
    pull.t = performance.now(); pull.y = pull.y0; pull.v = 0;
  }
  function touchMove(e) {
    if (pull.y0 === null) return;
    const y = e.touches[0].clientY, d = y - pull.y0;
    if (!pull.on) {
      if (pull.top && body.scrollTop <= 0 && d > 6) { pull.on = true; pull.y0 = y; drag = true; }
      else { if (d < -6) pull.y0 = null; return; }
    }
    e.preventDefault();
    trackV(y);
    dy = Math.max(0, y - pull.y0);
  }
  function touchEnd() {
    pull.y0 = null;
    if (!pull.on) return;
    pull.on = false; drag = false;
    if (dy > CLOSE_PX || (dy > 20 && pull.v > 0.5)) close(); else dy = 0;
  }

  // touchmove non passivo (serve preventDefault dopo l'aggancio)
  function pullable(node) {
    node.addEventListener('touchstart', touchStart, { passive: true });
    node.addEventListener('touchmove', touchMove, { passive: false });
    node.addEventListener('touchend', touchEnd);
    node.addEventListener('touchcancel', touchEnd);
    return { destroy() {
      node.removeEventListener('touchstart', touchStart);
      node.removeEventListener('touchmove', touchMove);
      node.removeEventListener('touchend', touchEnd);
      node.removeEventListener('touchcancel', touchEnd);
    } };
  }
</script>

<svelte:window onkeydown={onKey} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="scrim" class:open onclick={close} aria-hidden="true"></div>
<div class="sheet" class:open class:drag role="dialog" aria-modal="true" aria-label={label} tabindex="-1"
  inert={!open} bind:this={sheet}
  style:height style:transform={open && dy ? `translateY(${dy}px)` : undefined}>
  <!-- maniglia solo per il trascinamento: da tastiera si chiude con ✕ o Esc -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="grip" onpointerdown={gripDown} onpointermove={gripMove} onpointerup={gripEnd} onpointercancel={gripEnd}>
    <span class="handle" aria-hidden="true"></span>
    <span class="sr-only">{t('sheet.handle')}</span>
    <button class="close" type="button" onclick={close} aria-label={t('common.close')}><Icon name="close" size={20} stroke={1.8} /></button>
  </div>
  <div class="body selectable" bind:this={body} use:pullable>
    {@render children?.()}
  </div>
  {#if footer}<div class="foot">{@render footer()}</div>{/if}
</div>

<style>
  .scrim { position: fixed; inset: 0; z-index: 90; background: var(--scrim); opacity: 0; pointer-events: none; transition: opacity .3s; }
  .scrim.open { opacity: 1; pointer-events: auto; }
  .sheet {
    position: fixed; left: 0; right: 0; bottom: 0; z-index: 91;
    max-width: 640px; margin: 0 auto;
    background: var(--paper); color: var(--ink); border-radius: var(--r-lg) var(--r-lg) 0 0; box-shadow: var(--sheet-shadow);
    display: flex; flex-direction: column;
    transform: translateY(102%); visibility: hidden;
    transition: transform .35s var(--ease-out), visibility 0s .35s;
  }
  .sheet.open { transform: none; visibility: visible; transition: transform .35s var(--ease-out), visibility 0s; }
  .sheet.drag { transition: none; }
  .sheet:focus-visible { outline: none; }
  .grip { position: absolute; top: 0; left: 0; right: 0; height: 56px; z-index: 2; touch-action: none; cursor: grab; }
  .handle { position: absolute; top: 9px; left: 50%; width: 44px; height: 5px; margin-left: -22px; border-radius: 3px; background: var(--line); }
  .close { position: absolute; right: 10px; top: 8px; width: 44px; height: 44px; border-radius: 50%; color: var(--ink3); display: grid; place-items: center; }
  .close:hover, .close:focus-visible { color: var(--ink); background: var(--tile); }
  .body {
    flex: 1; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none;
    padding: 56px 22px 40px;
    --afade: linear-gradient(to bottom, transparent 14px, rgba(0, 0, 0, .25) 30px, rgba(0, 0, 0, .7) 44px, #000 56px);
    -webkit-mask-image: var(--afade); mask-image: var(--afade);
  }
  .foot { flex: none; position: relative; padding: 8px 14px calc(14px + max(12px, var(--safe-bottom))); background: var(--paper); }
  .foot::before { content: ''; position: absolute; left: 0; right: 0; bottom: 100%; height: 28px; background: linear-gradient(to bottom, transparent, var(--paper)); pointer-events: none; }
</style>
