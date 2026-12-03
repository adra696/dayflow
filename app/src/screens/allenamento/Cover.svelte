<script>
  // Copertina alba delle viste di Allenamento (spike/giornata-g1.html .cover): lascia sopra lo spazio per la riga fissa
  // con la capsula (Allenamento.svelte), poi kicker piccolo + titolo Fraunces grande. Il foglio sotto sale di --r-lg.
  // size: 'xl' (56, nome della scheda) · 'lg' (48, frasi) · 'md' (38, titoli di Schede/Storico).
  let { kicker = '', title = '', size = 'xl', children, ...rest } = $props();
</script>

<header class="cover" {...rest}>
  <div class="cin">
    {#if kicker}<p class="day">{kicker}</p>{/if}
    {#if title}<h1 class="h {size}">{title}</h1>{/if}
    {@render children?.()}
  </div>
</header>

<style>
  .cover {
    position: relative; background: var(--sky); color: var(--ink);
    /* spike: 106px = barra di stato 54 + riga alta 44 + 8; qui la zona sicura vera (12px minimi fuori dalla PWA) */
    padding: calc(max(var(--safe-top), 12px) + 60px) calc(24px + var(--safe-right)) calc(44px + var(--r-lg)) calc(24px + var(--safe-left));
  }
  .day { font: 600 13px var(--sans); color: var(--on-sky); }
  .h { font: 500 56px/.98 var(--serif); letter-spacing: -1.8px; margin-top: 4px; overflow-wrap: anywhere; }
  .h.lg { font-size: 48px; letter-spacing: -1.4px; line-height: 1.04; }
  .h.md { font-weight: 400; font-size: 38px; letter-spacing: -1px; line-height: 1.08; }
</style>
