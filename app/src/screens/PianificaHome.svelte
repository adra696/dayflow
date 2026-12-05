<script>
  // Pianifica con il Calendario dentro (docs/superpowers/specs/2026-12-05-tondo-flow-design.md): la vista la tiene
  // lib/pianifica-vista.js. All'apertura: #/calendario → Calendario, altrimenti Rito.
  // #/calendario mentre Pianifica è già aperta (pillola di Oggi, link vecchi) passa al Calendario.
  import { onMount } from 'svelte';
  import { vista, vistaIniziale, setVista } from '../lib/pianifica-vista.js';
  import Pianifica from './Pianifica.svelte';
  import Calendario from './Calendario.svelte';
  import { reducedMotion } from '../lib/focus.js';

  // cambio di vista come una pagina iOS: la nuova entra dal suo lato (Calendario da destra, Rito da sinistra)
  // mentre la pastiglia dello switch scorre; la vista vecchia sparisce subito (le pagine scorrono sul documento)
  const slide = (node, { dir }) => reducedMotion() ? { duration: 0 } : {
    duration: 340,
    easing: x => 1 - Math.pow(1 - x, 3),
    css: (k, u) => `transform: translate3d(${u * dir * 28}%,0,0); opacity: ${0.35 + 0.65 * k}`,
  };

  let { peek = false } = $props();
  // la copia mostrata durante lo swipe fra schermate non cambia la vista di quella vera
  if (!peek) setVista(vistaIniziale(location.hash));
  const v = $derived(peek ? vistaIniziale('') : $vista);

  onMount(() => {
    if (peek) return;
    const on = () => { if (/^#\/?calendario/.test(location.hash)) setVista('cal'); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  });
</script>

<div class="vwrap">
{#key v}
  <div class="vw" in:slide={{ dir: v === 'cal' ? 1 : -1 }}>
    {#if v === 'cal'}<Calendario switcher />{:else}<Pianifica switcher />{/if}
  </div>
{/key}
</div>

<style>
  /* durante l'entrata la vista sporge di lato: niente barra di scorrimento orizzontale */
  .vwrap { flex: 1 0 auto; display: flex; flex-direction: column; overflow-x: clip; }
  .vw { flex: 1 0 auto; display: flex; flex-direction: column; }
</style>
