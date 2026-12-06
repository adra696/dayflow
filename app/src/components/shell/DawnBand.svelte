<script>
  // Fascia alba in cima alle schermate (spike/home.html, A4).
  // Scorrendo la pagina: la data piccola sfuma (20–80px), la sfumatura sotto la barra di stato entra piano (40–140px),
  // la capsula in vetro con la data compare (130–180px). In cima (e nei primi 40px) niente sfumatura. Tocco sulla capsula = torna in cima.
  // La pagina scorre sul documento (window), quindi la capsula è position: fixed.
  import { onMount } from 'svelte';
  import { t } from '../../i18n/index.js';
  import { href } from '../../lib/router.js';
  import { reducedMotion } from '../../lib/focus.js';
  import Icon from '../Icon.svelte';
  import { GREETING_ICONS } from '../../lib/greeting-icons.js';

  // kicker = data piccola sopra il titolo; capsule = testo della capsula (default = kicker); children = contenuto extra della fascia
  // titleIcon = chiave di GREETING_ICONS disegnata dopo il titolo (saluto di Oggi)
  // compact = fascia più bassa con titolo da 32px (Impostazioni, spike/impostazioni.html)
  let { kicker = '', title = '', titleIcon = '', capsule = '', gear = true, compact = false, children } = $props();

  let root;
  let scrolled = $state(false);
  let miniOn = $state(false);

  const cl = v => Math.min(1, Math.max(0, v));

  function onScroll() {
    if (!root) return;
    const y = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
    const p = cl((y - 130) / 50);
    root.style.setProperty('--mini-p', p.toFixed(3));
    root.style.setProperty('--date-p', cl((y - 20) / 60).toFixed(3));
    root.style.setProperty('--band-p', cl((y - 40) / 100).toFixed(3));
    scrolled = y > 40;
    miniOn = p > 0.5;
  }

  function toTop() {
    window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
  }

  onMount(() => {
    onScroll();
    // all'avvio della PWA iOS il primo valore letto può essere lo scroll della pagina precedente: lo scrollTo(0, 0)
    // di App.svelte arriva dopo e non sempre genera un evento 'scroll' → sfumatura e capsula restavano accese in cima.
    // Ricalcolo dopo il primo disegno, poco dopo, e quando l'app torna in primo piano.
    let raf = requestAnimationFrame(() => { raf = requestAnimationFrame(onScroll); });
    const tm = setTimeout(onScroll, 400);
    const onVis = () => { if (document.visibilityState === 'visible') onScroll(); };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    window.addEventListener('pageshow', onScroll);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(tm);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      window.removeEventListener('pageshow', onScroll);
      document.removeEventListener('visibilitychange', onVis);
    };
  });
</script>

<div class="dawn" class:compact class:scrolled class:mini-on={miniOn} bind:this={root}>
  <header class="sky">
    {#if gear}
      <a class="gear" href={href('impostazioni')} aria-label={t('nav.settings')}><Icon name="gear" size={22} /></a>
    {/if}
    <div class="skyin">
      {#if kicker}<p class="date">{kicker}</p>{/if}
      <h1 class="hello" class:long={title.length > 14}>{title}{#if GREETING_ICONS[titleIcon]}<svg class="ti" viewBox="0 0 24 24" aria-hidden="true">{@html GREETING_ICONS[titleIcon]}</svg>{/if}</h1>
    </div>
    {@render children?.()}
  </header>

  <!-- capsula: fuori dall'albero accessibile finché non è visibile; da tastiera si raggiunge quando è attiva -->
  <div class="mini" aria-hidden={!miniOn}>
    <button class="mini-t" type="button" tabindex={miniOn ? 0 : -1} onclick={toTop} aria-label={t('dawn.backToTop')}>
      {capsule || kicker || title}
    </button>
  </div>
</div>

<style>
  /* gli spike non hanno interlinea impostata (normale): le fasce e i fogli la riprendono da lì */
  .dawn { background: var(--sky); color: var(--ink); line-height: normal; }

  .sky {
    position: relative;
    /* spike: barra di stato 54px, testo a 58px → 4px sotto la zona sicura (12px minimi fuori dalla PWA) */
    /* in basso 36px + il raggio del foglio, che sale sopra la fascia con margin-top negativo (angoli tondi sull'alba) */
    padding: calc(max(var(--safe-top), 12px) + 4px) calc(20px + var(--safe-right)) calc(36px + var(--r-lg)) calc(20px + var(--safe-left));
  }
  .gear {
    position: absolute; top: calc(max(var(--safe-top), 12px) + 2px); right: calc(12px + var(--safe-right));
    width: 44px; height: 44px; display: grid; place-items: center; border-radius: 50%;
    color: var(--on-sky); opacity: .8;
    /* sopra .skyin: in Oggi ha will-change: transform (swipe giorno), che lo porta davanti e copriva l'ingranaggio */
    z-index: 2;
  }
  .gear:hover { opacity: 1; }
  .date { font-size: 14px; color: var(--on-sky); font-weight: 500; opacity: calc(1 - var(--date-p, 0)); }
  /* Focus acceso (lib/theme.js, data-focus su <html>): la data in una pillola piena color accento */
  :global(html[data-focus]) .date {
    display: inline-block; padding: 4px 11px; border-radius: var(--r-full);
    background: var(--acc); color: var(--on-acc); font-weight: 600;
  }
  .hello { font: 400 38px/1.08 var(--serif); letter-spacing: -1px; margin-top: 4px; overflow-wrap: anywhere; }
  /* titoli lunghi ("Tra 12 giorni"): un po' più piccoli per restare su una riga */
  .hello.long { font-size: 34px; letter-spacing: -.8px; }
  /* icona del saluto: alta come le maiuscole, sulla riga del testo; markup statico da greeting-icons.js */
  .ti { display: inline-block; width: .74em; height: .74em; vertical-align: -.04em; margin-left: .18em;
    fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
  .ti :global(.fill) { opacity: .22; }
  .compact .sky { padding-top: calc(max(var(--safe-top), 12px) + 8px); padding-bottom: calc(34px + var(--r-lg)); }
  .compact .hello { font-size: 32px; line-height: 1.1; letter-spacing: -.6px; margin-top: 0; }
  .compact .gear { top: calc(max(var(--safe-top), 12px) + 2px); }

  /* capsula: sfumatura dietro la barra di stato + la data in una pillola centrata */
  .mini {
    position: fixed; top: 0; left: 0; right: 0; z-index: 30;
    display: flex; justify-content: center; align-items: flex-start;
    height: calc(max(var(--safe-top), 8px) + 46px); padding-top: max(var(--safe-top), 8px);
    visibility: hidden; pointer-events: none;
  }
  /* la sfumatura diventa piena in fretta (--band-p), la capsula compare dopo, più lenta (--mini-p): niente testo che trasparisce */
  .mini::before {
    content: ''; position: absolute; inset: 0; z-index: -1; opacity: var(--band-p, 0);
    background: linear-gradient(to bottom, rgba(var(--sky-band-rgb), 1) 0, rgba(var(--sky-band-rgb), .97) 55%, rgba(var(--sky-band-rgb), 0) 100%);
  }
  .scrolled .mini { visibility: visible; }
  .mini-on .mini-t { pointer-events: auto; }
  .mini-t {
    position: relative;
    opacity: var(--mini-p, 0);
    transform: translateY(calc((1 - var(--mini-p, 0)) * 6px)) scale(calc(.94 + var(--mini-p, 0) * .06));
    font-size: 13px; font-weight: 500; color: var(--ink);
    line-height: normal; cursor: pointer;
    padding: 6px 14px; border-radius: var(--r-full); background: var(--bar-bg);
    -webkit-backdrop-filter: blur(16px); backdrop-filter: blur(16px);
    box-shadow: var(--bar-shadow), inset 0 0 0 1px var(--bar-edge);
    pointer-events: none;
  }
  /* area di tocco ≥44px senza cambiare l'aspetto */
  .mini-t::after { content: ''; position: absolute; inset: -8px -6px; }
</style>
