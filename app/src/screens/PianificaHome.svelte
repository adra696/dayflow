<script>
  // Pianifica con il Calendario dentro (docs/superpowers/specs/2026-12-05-tondo-flow-design.md): la vista la tiene
  // lib/pianifica-vista.js. All'apertura: #/calendario → Calendario, se no Calendario a rito di oggi fatto, Rito altrimenti.
  // #/calendario mentre Pianifica è già aperta (pillola di Oggi, link vecchi) passa al Calendario.
  import { onMount } from 'svelte';
  import { vista, vistaIniziale, setVista } from '../lib/pianifica-vista.js';
  import { isPlanned } from '../lib/pianifica-data.js';
  import { todayStr } from '../lib/data.js';
  import Pianifica from './Pianifica.svelte';
  import Calendario from './Calendario.svelte';

  let { peek = false } = $props();
  // la copia mostrata durante lo swipe fra schermate non cambia la vista di quella vera
  if (!peek) setVista(vistaIniziale(location.hash, isPlanned(todayStr())));
  const v = $derived(peek ? vistaIniziale('', isPlanned(todayStr())) : $vista);

  onMount(() => {
    if (peek) return;
    const on = () => { if (/^#\/?calendario/.test(location.hash)) setVista('cal'); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  });
</script>

{#if v === 'cal'}<Calendario switcher />{:else}<Pianifica switcher />{/if}
