<script>
  // Simbolo di un'abitudine: l'icona disegnata (lib/habit-icons.js) se c'è, altrimenti il glifo testuale
  // (emoji scelta / emoji nel nome / iniziale). La parte .fill si accende con :global(svg .fill) nel contenitore "fatto".
  import { HABIT_ICONS } from '../lib/habit-icons.js';

  let { icon = null, glyph = '', size = 24 } = $props();
  const markup = $derived(icon ? HABIT_ICONS[icon] : '');
</script>

{#if markup}
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">{@html markup}</svg>
{:else}{glyph}{/if}
