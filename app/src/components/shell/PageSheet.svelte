<script>
  // Foglio chiaro sotto la fascia alba: sale di --r-lg sulla fascia (angoli tondi sull'alba) e lascia spazio alla barra in basso.
  let { children } = $props();
</script>

<main class="sheet">{@render children?.()}</main>

<style>
  .sheet {
    position: relative; min-height: 70vh; line-height: normal; /* come gli spike */
    background: var(--paper); border-radius: var(--r-lg) var(--r-lg) 0 0; margin-top: calc(-1 * var(--r-lg));
    padding: 4px calc(20px + var(--safe-right)) calc(var(--tabbar-gap) + var(--tabbar-h) + 40px) calc(20px + var(--safe-left));
  }
</style>
