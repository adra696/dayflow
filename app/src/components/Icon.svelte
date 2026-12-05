<script>
  // Icone a doppio tono (tratto 1.7): la parte .fill si accende con la classe .on sul contenitore (vedi base.css).
  // Set "Alba" (dic 2026, spike/icone-tabbar.html): Oggi = sole sull'orizzonte, Pianifica = lista con spunta, Discover = tazza, Calendario con pallino del giorno.
  // Sono decorative: il testo accessibile sta sul pulsante/link che le contiene.
  let { name, size = 24, stroke = 1.7 } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={stroke}
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
  {#if name === 'oggi'}
    <path class="fill" d="M6.5 15a5.5 5.5 0 0 1 11 0z" /><path d="M6.5 15a5.5 5.5 0 0 1 11 0M3 15h18M8 19h8M12 4.5v1.5M5.6 7.6l1.1 1.1M18.4 7.6l-1.1 1.1" />
  {:else if name === 'pianifica'}
    <rect class="fill" x="4.5" y="3" width="15" height="18" rx="3.5" /><rect x="4.5" y="3" width="15" height="18" rx="3.5" />
    <path d="M8 8.6l1.3 1.3 2.4-2.6M14 8.8h2M8 13.5h8M8 17h5" />
  {:else if name === 'discover'}
    <path class="fill" d="M4.5 9.5h11v4.5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z" />
    <path d="M4.5 9.5h11v4.5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM15.5 10.5h1.3a2.6 2.6 0 0 1 0 5.2h-1.6M8 3.5c-.9 1 .9 2 0 3M12 3.5c-.9 1 .9 2 0 3M3.5 21h13" />
  {:else if name === 'calendario'}
    <rect class="fill" x="3.5" y="5" width="17" height="15.5" rx="3.5" /><rect x="3.5" y="5" width="17" height="15.5" rx="3.5" />
    <path d="M3.5 10h17M8 3v4M16 3v4" /><circle cx="12" cy="15.2" r="1.7" fill="currentColor" stroke="none" />
  {:else if name === 'more'}
    <rect x="4" y="4" width="6.5" height="6.5" rx="2" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="2" />
    <rect x="4" y="13.5" width="6.5" height="6.5" rx="2" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="2" />
  {:else if name === 'allenamento'}
    <rect class="fill" x="4" y="7" width="4" height="10" rx="2" /><rect class="fill" x="16" y="7" width="4" height="10" rx="2" />
    <rect x="4" y="7" width="4" height="10" rx="2" /><rect x="16" y="7" width="4" height="10" rx="2" />
    <path d="M8 12h8M2 10.5v3M22 10.5v3" />
  {:else if name === 'flow'}
    <!-- onde: il nome come forma, nessun richiamo a chat o AI -->
    <path d="M3 8c3-2.5 6-2.5 9 0s6 2.5 9 0M3 13c3-2.5 6-2.5 9 0s6 2.5 9 0M3 18c3-2.5 6-2.5 9 0s6 2.5 9 0" />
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
