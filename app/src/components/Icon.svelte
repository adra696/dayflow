<script>
  // Icone a doppio tono (tratto 1.7): la parte .fill si accende con la classe .on sul contenitore (vedi base.css).
  // Sono decorative: il testo accessibile sta sul pulsante/link che le contiene.
  let { name, size = 24, stroke = 1.7 } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={stroke}
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
  {#if name === 'oggi'}
    <circle class="fill" cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="4.5" />
    <path d="M12 2.5v1.8M12 19.7v1.8M2.5 12h1.8M19.7 12h1.8M5.3 5.3l1.3 1.3M17.4 17.4l1.3 1.3M5.3 18.7l1.3-1.3M17.4 6.6l1.3-1.3" />
  {:else if name === 'pianifica'}
    <rect class="fill" x="5" y="3" width="14" height="18" rx="3.5" /><rect x="5" y="3" width="14" height="18" rx="3.5" />
    <path d="M9 8.5h6M9 12.5h6M9 16.5h3" />
  {:else if name === 'discover'}
    <circle class="fill" cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="9" /><path d="M15.5 8.5l-2 5-5 2 2-5z" />
  {:else if name === 'calendario'}
    <rect class="fill" x="3.5" y="5" width="17" height="15.5" rx="3.5" /><rect x="3.5" y="5" width="17" height="15.5" rx="3.5" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
  {:else if name === 'more'}
    <rect x="4" y="4" width="6.5" height="6.5" rx="2" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="2" />
    <rect x="4" y="13.5" width="6.5" height="6.5" rx="2" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="2" />
  {:else if name === 'allenamento'}
    <rect class="fill" x="3" y="8" width="3.5" height="8" rx="1.2" /><rect x="3" y="8" width="3.5" height="8" rx="1.2" />
    <rect x="17.5" y="8" width="3.5" height="8" rx="1.2" /><path d="M6.5 12h11M1.5 10.5v3M22.5 10.5v3" />
  {:else if name === 'flow'}
    <path class="fill" d="M4 6.5A3.5 3.5 0 0 1 7.5 3h9A3.5 3.5 0 0 1 20 6.5v6a3.5 3.5 0 0 1-3.5 3.5H11l-4.5 4v-4A3.5 3.5 0 0 1 4 12.5z" />
    <path d="M4 6.5A3.5 3.5 0 0 1 7.5 3h9A3.5 3.5 0 0 1 20 6.5v6a3.5 3.5 0 0 1-3.5 3.5H11l-4.5 4v-4A3.5 3.5 0 0 1 4 12.5z" />
    <path d="M9 9.5h6" />
  {:else if name === 'gear'}
    <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
    <circle cx="12" cy="12" r="3" />
  {:else if name === 'close'}
    <path d="M6 6l12 12M18 6L6 18" />
  {:else if name === 'check'}
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  {:else if name === 'chevron'}
    <path d="M9.5 6l6 6-6 6" />
  {/if}
</svg>
