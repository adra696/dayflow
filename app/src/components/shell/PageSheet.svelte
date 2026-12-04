<script>
  // Foglio chiaro sotto la fascia alba: sale di --r-lg sulla fascia (angoli tondi sull'alba) e lascia spazio alla barra in basso.
  let { children } = $props();
</script>

<main class="sheet">{@render children?.()}</main>

<style>
  .sheet {
    /* riempie lo spazio sotto la fascia (.app è una colonna flex alta quanto lo schermo): niente altezza minima fissa,
       così una pagina con poco contenuto non scorre */
    position: relative; flex: 1 0 auto; line-height: normal; /* come gli spike */
    background: var(--paper); border-radius: var(--r-lg) var(--r-lg) 0 0; margin-top: calc(-1 * var(--r-lg));
    padding: 4px calc(20px + var(--safe-right)) calc(var(--tabbar-gap) + var(--tabbar-h) + 40px) calc(20px + var(--safe-left));
  }
</style>
