<script>
  // Riquadro di diagnostica dello scorrimento (vedi lib/scroll-debug.js). Si aggiorna ogni 250 ms anche senza eventi 'scroll',
  // e conta gli eventi ricevuti: se la posizione cambia ma il contatore no, l'iPhone non sta mandando gli eventi.
  import { onMount } from 'svelte';
  let txt = $state('');
  let events = 0;
  onMount(() => {
    const onS = () => { events++; };
    window.addEventListener('scroll', onS, { passive: true });
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;top:0;height:env(safe-area-inset-top,0px);visibility:hidden;pointer-events:none';
    document.body.appendChild(probe);
    const tick = () => {
      const se = document.scrollingElement || document.documentElement;
      const vv = window.visualViewport;
      const dawn = document.querySelector('.dawn');
      const cs = dawn ? getComputedStyle(dawn) : null;
      const mini = dawn?.querySelector('.mini');
      const standalone = !!(navigator.standalone || matchMedia('(display-mode: standalone)').matches);
      txt = [
        `y ${scrollY.toFixed(1)} · se ${se.scrollTop.toFixed(1)} · ev ${events}`,
        `band ${cs?.getPropertyValue('--band-p') || '-'} · date ${cs?.getPropertyValue('--date-p') || '-'} · mini ${cs?.getPropertyValue('--mini-p') || '-'}`,
        `mini ${mini ? getComputedStyle(mini).visibility : '-'} · scrolled ${dawn?.classList.contains('scrolled') ? 'sì' : 'no'}`,
        `inner ${innerHeight} · vv ${vv ? vv.height.toFixed(0) + '+' + vv.offsetTop.toFixed(0) : '-'} · doc ${se.scrollHeight}`,
        `safe ${probe.offsetHeight} · pwa ${standalone ? 'sì' : 'no'} · ${__BUILD__}`,
      ].join('\n');
    };
    tick();
    const iv = setInterval(tick, 250);
    return () => { clearInterval(iv); window.removeEventListener('scroll', onS); probe.remove(); };
  });
</script>

<pre class="dbg" aria-hidden="true">{txt}</pre>

<style>
  .dbg {
    position: fixed; left: 8px; bottom: calc(var(--tabbar-gap) + var(--tabbar-h) + 12px); z-index: 200;
    margin: 0; padding: 6px 8px; border-radius: 8px; pointer-events: none;
    background: rgba(0, 0, 0, .75); color: #fff; font: 11px/1.35 ui-monospace, Menlo, monospace; white-space: pre;
  }
</style>
