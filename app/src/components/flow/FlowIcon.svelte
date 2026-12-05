<script>
  // Icone di Flow, copiate da spike/agente-a1.html (stessi tracciati e spessori). Decorative.
  let { name, size = 20 } = $props();
  const W = { send: 3, spark: 2.2, check: 3.2, back: 2.4, plus: 2.4, arrow: 2.6, mic: 2.2 };
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={W[name] || 2}
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
  {#if name === 'send'}
    <path d="M12 19V6M6 11l6-6 6 6" />
  {:else if name === 'spark'}
    <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
    <path d="M19 16l.7 1.8L21.5 18.5l-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z" />
  {:else if name === 'check'}
    <path d="M5 12.5l4.5 4.5L19 7" />
  {:else if name === 'back'}
    <path d="M15 5l-7 7 7 7" />
  {:else if name === 'plus'}
    <path d="M12 5v14M5 12h14" />
  {:else if name === 'arrow'}
    <path d="M4 12h16M14 6l6 6-6 6" />
  {:else if name === 'mic'}
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
  {/if}
</svg>
