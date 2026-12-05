<script>
  // Barra in basso (spike/barra-flow/index.html, opzione A): capsula in vetro con Oggi · Pianifica · [Flow] · Discover ·
  // Allenamento. Flow è un cerchio più grande color accento al centro, che sporge sopra la capsula: tocco = #/flow,
  // pressione lunga (180 ms) = #/flow?scrivi=1 (campo già a fuoco). Il cerchio non fa parte del trascinamento della goccia.
  // Secondo tocco su Pianifica mentre si è già lì = cambia vista (Rito ↔ Calendario, lib/pianifica-vista.js).
  // Moduli spenti (lib/features.js): le loro voci non ci sono; Flow spento = niente cerchio.
  // Goccia (come la barra delle schede di iOS 26): la voce attiva è una goccia che scivola con un piccolo rimbalzo.
  // Tenendo premuto (180 ms) o trascinando in orizzontale la goccia si solleva, segue il pollice e, al rilascio,
  // apre la voce su cui si trova. Un tocco breve resta un normale link (anche da tastiera).
  import { onMount } from 'svelte';
  import { t } from '../../i18n/index.js';
  import { MAIN_ROUTES, NAV, href, go } from '../../lib/router.js';
  import { toggleVista } from '../../lib/pianifica-vista.js';
  import { reducedMotion } from '../../lib/focus.js';
  import Icon from '../Icon.svelte';

  let { current = 'oggi' } = $props();

  // ---- goccia ----
  let pill = $state();
  let items = $state([]);
  let geo = $state([]);            // [{ x, w }] delle voci, relative alla capsula
  let lifted = $state(false);      // goccia sollevata (segue il dito)
  let dragX = $state(0);           // centro della goccia mentre è sollevata
  let hot = $state(-1);            // voce sotto la goccia sollevata
  let settle = $state(null);       // voce scelta col trascinamento, finché la rotta non cambia
  let ready = $state(false);       // niente animazione al primo disegno
  const idx = $derived(MAIN_ROUTES.indexOf(current));
  const shown = $derived(lifted ? hot : settle ?? idx);
  $effect(() => { current; settle = null; });

  const dropBox = $derived.by(() => {
    if (!geo.length) return null;
    if (lifted) {
      const w = geo[0].w, min = geo[0].x, max = geo[geo.length - 1].x;
      return { x: Math.min(max, Math.max(min, dragX - w / 2)), w };
    }
    const i = settle ?? idx;
    return i >= 0 && geo[i] ? geo[i] : null;
  });

  function measure() { geo = items.filter(Boolean).map(a => ({ x: a.offsetLeft, w: a.offsetWidth })); }
  onMount(() => {
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(pill);
    requestAnimationFrame(() => { ready = true; });
    return () => ro.disconnect();
  });

  function nearest(x) {
    let best = 0, bd = Infinity;
    geo.forEach((g, i) => { const d = Math.abs(g.x + g.w / 2 - x); if (d < bd) { bd = d; best = i; } });
    return best;
  }

  let press = null;               // { id, x0, y0, timer }
  let swallow = false;            // dopo un trascinamento: niente click sul link
  function relX(e) { return e.clientX - pill.getBoundingClientRect().left; }
  function lift(e) {
    if (!press || lifted) return;
    clearTimeout(press.timer);
    measure();
    lifted = true;
    dragX = press.lx;
    hot = nearest(dragX);
    try { pill.setPointerCapture(press.id); } catch {}
  }
  function onDown(e) {
    if (e.button > 0 || !e.isPrimary) return;
    const lx = relX(e);
    press = { id: e.pointerId, x0: e.clientX, y0: e.clientY, lx };
    press.timer = setTimeout(() => lift(e), 180);
  }
  function onMove(e) {
    if (!press || e.pointerId !== press.id) return;
    const dx = e.clientX - press.x0, dy = e.clientY - press.y0;
    press.lx = relX(e);
    if (!lifted) {
      if (Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy)) lift(e);
      else if (Math.abs(dy) > 10) { clearTimeout(press.timer); press = null; }
      return;
    }
    e.preventDefault();
    dragX = press.lx;
    hot = nearest(dragX);
  }
  function onUp(e) {
    if (!press || e.pointerId !== press.id) return;
    clearTimeout(press.timer);
    press = null;
    if (!lifted) return;
    const to = hot;
    lifted = false;
    swallow = true;
    setTimeout(() => { swallow = false; }, 400);
    if (to >= 0 && MAIN_ROUTES[to] !== current) { settle = to; go(MAIN_ROUTES[to]); }
  }
  function onCancel(e) {
    if (!press || e.pointerId !== press.id) return;
    clearTimeout(press.timer);
    press = null;
    lifted = false;
  }
  function onClickCap(e) {
    if (swallow) { swallow = false; e.preventDefault(); e.stopPropagation(); }
  }

  // secondo tocco su Pianifica = cambia vista
  function onItemClick(e, id) {
    if (id === 'pianifica' && current === 'pianifica') { e.preventDefault(); toggleVista(); }
  }

  // ---- cerchio di Flow: tocco = apri, pressione lunga = apri col campo a fuoco ----
  let fp = null;                  // { id, x, y, timer, long }
  let held = $state(false);
  let fabSwallow = false;
  function fabDown(e) {
    e.stopPropagation();          // niente goccia partendo dal cerchio
    if (e.button > 0 || !e.isPrimary) return;
    fp = { id: e.pointerId, x: e.clientX, y: e.clientY, long: false };
    fp.timer = setTimeout(() => { if (fp) { fp.long = true; held = true; } }, 180);
  }
  function fabMove(e) {
    if (!fp || e.pointerId !== fp.id || fp.long) return;
    if (Math.hypot(e.clientX - fp.x, e.clientY - fp.y) > 10) { clearTimeout(fp.timer); fp = null; }
  }
  function fabUp(e) {
    if (!fp || e.pointerId !== fp.id) return;
    clearTimeout(fp.timer);
    const long = fp.long;
    fp = null; held = false;
    if (!long) return;
    e.preventDefault();
    fabSwallow = true;
    setTimeout(() => { fabSwallow = false; }, 400);
    location.hash = '#/flow?scrivi=1';
  }
  function fabCancel() { if (fp) clearTimeout(fp.timer); fp = null; held = false; }
  function fabClick(e) { if (fabSwallow) { fabSwallow = false; e.preventDefault(); } }
</script>

{#snippet fab()}
  <span class="slot">
    <a class="fab" class:held href={href('flow')} aria-label={t('nav.flowHold')} draggable="false"
      onpointerdown={fabDown} onpointermove={fabMove} onpointerup={fabUp} onpointercancel={fabCancel} onclick={fabClick}
      oncontextmenu={e => e.preventDefault()}>
      <Icon name="flow" size={30} stroke={2} />
      <small aria-hidden="true">{t('nav.flow')}</small>
    </a>
  </span>
{/snippet}

<nav class="tb" aria-label={t('nav.label')}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="tb-pill" class:lifted bind:this={pill}
    onpointerdown={onDown} onpointermove={onMove} onpointerup={onUp} onpointercancel={onCancel} onclickcapture={onClickCap}
    oncontextmenu={e => e.preventDefault()}>
    <span class="drop" class:on={!!dropBox} class:anim={ready && !lifted} class:still={reducedMotion()} aria-hidden="true"
      style:transform={dropBox ? `translateX(${dropBox.x}px)` : undefined} style:width={dropBox ? dropBox.w + 'px' : undefined}></span>
    {#each MAIN_ROUTES as id, i (id)}
      {#if NAV.flow && i === NAV.left}{@render fab()}{/if}
      <a class="tb-i" class:cur={shown === i} href={href(id)} aria-current={current === id ? 'page' : undefined} bind:this={items[i]} draggable="false"
        onclick={e => onItemClick(e, id)}>
        <Icon name={id} stroke={shown === i ? 2 : 1.7} />
        <span>{t('nav.' + id)}</span>
      </a>
    {/each}
    {#if NAV.flow && MAIN_ROUTES.length <= NAV.left}{@render fab()}{/if}
  </div>
</nav>

<style>
  .tb {
    position: fixed; z-index: 40;
    left: calc(14px + var(--safe-left)); right: calc(14px + var(--safe-right)); bottom: var(--tabbar-gap);
    max-width: 480px; margin: 0 auto;
    display: flex; gap: 10px; align-items: center; justify-content: center;
  }
  .tb-pill {
    background: var(--bar-bg);
    -webkit-backdrop-filter: blur(22px) saturate(1.6); backdrop-filter: blur(22px) saturate(1.6);
    box-shadow: var(--bar-shadow), inset 0 0 0 1px var(--bar-edge);
  }
  .tb-pill {
    position: relative; flex: 1; display: flex; justify-content: space-around; align-items: center;
    height: var(--tabbar-h); border-radius: 32px; padding: 0 5px; min-width: 0;
    /* il pollice trascina la goccia: niente scroll/zoom né menu del link partendo dalla capsula */
    touch-action: none; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none;
  }
  .tb-i {
    position: relative; z-index: 1;
    color: var(--ink3); font: 500 11px var(--sans);
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
    flex: 1; height: 54px; min-width: 0; border-radius: 27px;
    transition: color .2s;
    -webkit-touch-callout: none; -webkit-user-drag: none;
  }
  .tb-i span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tb-i.cur { color: var(--acc); }

  /* goccia: a riposo = la capsula tenue della voce attiva; sollevata = vetro più grande che segue il dito */
  .drop {
    position: absolute; left: 0; top: 5px; height: 54px; border-radius: 27px; z-index: 0; pointer-events: none;
    background: var(--acc-soft); opacity: 0;
    transition: opacity .2s, scale .25s var(--ease-out), background .2s, box-shadow .2s;
  }
  .drop.on { opacity: 1; }
  /* spostamento con un piccolo rimbalzo (curva che supera e torna) */
  .drop.anim { transition: transform .5s cubic-bezier(.34, 1.45, .5, 1), width .3s var(--ease-out), opacity .2s, scale .35s cubic-bezier(.34, 1.6, .5, 1), background .2s, box-shadow .2s; }
  .lifted .drop {
    scale: 1.14 1.22;
    background: rgba(255, 255, 255, .34);
    -webkit-backdrop-filter: blur(3px) saturate(1.8) brightness(1.06); backdrop-filter: blur(3px) saturate(1.8) brightness(1.06);
    box-shadow: 0 8px 22px rgba(90, 45, 20, .18), inset 0 0 0 1px rgba(255, 255, 255, .75), inset 0 1px 2px rgba(255, 255, 255, .9);
  }
  .lifted .tb-i { transition: color .12s; }
  .drop.still, .drop.still.anim { transition: opacity .15s, background .15s; scale: none; }
  .tb-i.cur :global(svg .fill) { opacity: .22; }

  /* cerchio di Flow: posto vuoto nella capsula, il cerchio sporge sopra */
  .slot { position: relative; flex: none; width: 74px; align-self: stretch; }
  .fab {
    position: absolute; left: 50%; top: -20px; width: 64px; height: 64px; margin-left: -32px; border-radius: 50%; z-index: 2;
    display: grid; place-items: center; color: var(--on-acc);
    background: radial-gradient(120% 120% at 30% 20%, rgba(255, 255, 255, .22) 0%, rgba(255, 255, 255, 0) 50%, rgba(0, 0, 0, .18) 100%), var(--acc);
    box-shadow: 0 10px 24px color-mix(in srgb, var(--acc) 40%, transparent), 0 0 0 4px var(--paper), inset 0 1px 1px rgba(255, 255, 255, .35);
    -webkit-touch-callout: none; -webkit-user-drag: none; touch-action: none;
    transition: transform .2s cubic-bezier(.34, 1.45, .5, 1);
  }
  .fab:active { transform: scale(.95); }
  .fab.held { transform: scale(1.08); }
  .fab small { position: absolute; top: calc(100% + 4px); font: 600 11px var(--sans); color: var(--acc); white-space: nowrap; }
</style>
