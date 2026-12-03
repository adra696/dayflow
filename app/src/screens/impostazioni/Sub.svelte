<script>
  // Sottopagina a tutto schermo (spike/impostazioni.html .sub): testata con "‹ Impostazioni", titolo Fraunces, corpo che scorre.
  // Lo scorrimento da destra lo muove la scena (--p) in Impostazioni.svelte. Qui: swipe dal bordo sinistro (28px, blocco
  // della direzione dopo 6px, chiude oltre il 35% della larghezza o a velocità > .4 px/ms), come lo spike.
  // onprogress(p) con p 0..1 durante il gesto (1 = pagina tutta aperta); onend(commit) al rilascio.
  import { t } from '../../i18n/index.js';
  import { reducedMotion } from '../../lib/focus.js';

  let { title, onback, onprogress, onend, backEl = $bindable(), children } = $props();

  let el = $state();
  let g = null;

  function down(e) {
    if (reducedMotion() || e.pointerType === 'mouse' || !e.isPrimary) return;
    const r = el.getBoundingClientRect();
    if (e.clientX - r.left > 28) return;
    g = { x: e.clientX, y: e.clientY, w: r.width, lock: null, dx: 0, v: 0, lx: e.clientX, lt: performance.now() };
  }
  function move(e) {
    if (!g) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!g.lock && Math.hypot(dx, dy) > 6) g.lock = dx > 0 && dx > Math.abs(dy) ? 'x' : 'no';
    if (g.lock === 'no') { g = null; return; }
    if (g.lock !== 'x') return;
    const now = performance.now();
    g.v = (e.clientX - g.lx) / Math.max(1, now - g.lt); g.lx = e.clientX; g.lt = now;
    g.dx = Math.max(0, dx);
    onprogress?.(1 - g.dx / g.w);
  }
  function up() {
    if (!g) return;
    const s = g; g = null;
    if (s.lock === 'x') onend?.(s.dx > s.w * 0.35 || s.v > 0.4);
  }
</script>

<div class="sub" role="presentation" bind:this={el} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}>
  <div class="shead">
    <button class="back" type="button" bind:this={backEl} onclick={onback} aria-label={t('impostazioni.backLabel')}>
      <b aria-hidden="true">‹</b> {t('impostazioni.back')}
    </button>
  </div>
  <h1 class="sh1" tabindex="-1">{title}</h1>
  <div class="sbody">{@render children?.()}</div>
</div>

<style>
  .sub { position: absolute; inset: 0; display: flex; flex-direction: column; background: var(--paper); touch-action: pan-y; }
  .shead { padding: calc(max(var(--safe-top), 12px) + 2px) calc(12px + var(--safe-right)) 0 calc(12px + var(--safe-left)); flex: none; }
  .back {
    border: 0; background: none; color: var(--acc); font-size: 16px; font-weight: 500; min-height: 44px;
    padding: 0 10px 0 4px; display: flex; align-items: center; gap: 2px;
  }
  .back b { font-size: 26px; font-weight: 400; line-height: 1; margin-top: -3px; }
  .sh1 { font: 400 28px/1.15 var(--serif); letter-spacing: -.5px; padding: 2px calc(22px + var(--safe-right)) 6px calc(22px + var(--safe-left)); }
  .sh1:focus { outline: none; }
  .sbody {
    flex: 1; overflow-y: auto; overscroll-behavior: contain;
    padding: 0 calc(20px + var(--safe-right)) calc(80px + var(--safe-bottom)) calc(20px + var(--safe-left));
  }
</style>
