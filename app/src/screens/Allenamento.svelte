<script>
  // Allenamento (schermata secondaria, dal tondo della barra): Giornata · Schede · Storico + la vista "in corso".
  // Dati veri (tabelle workout_*) tramite lib/allenamento-data.js; si ridisegna con $dataVersion.
  // Parametri dell'hash (contratto con Flow): ?d=YYYY-MM-DD = Giornata di quella data (o la vista in corso se quel giorno
  // è in corso), ?vista=schede | ?vista=storico. Senza parametri: oggi, e se c'è una sessione in corso si apre quella.
  // La capsula a 3 voci in alto resta fissa; scorrendo, dietro compare la sfumatura alba (come la capsula di DawnBand).
  import { onMount } from 'svelte';
  import { t } from '../i18n/index.js';
  import { hashParams } from '../lib/router.js';
  import { dataVersion, syncState, todayStr } from '../lib/data.js';
  import { wkSyncSummary } from '../lib/impostazioni-data.js';
  import { dayInfo, liveDs, restSanity } from '../lib/allenamento-data.js';
  import Giornata from './allenamento/Giornata.svelte';
  import Schede from './allenamento/Schede.svelte';
  import Storico from './allenamento/Storico.svelte';
  import InCorso from './allenamento/InCorso.svelte';

  const VISTE = ['giornata', 'schede', 'storico'];
  const DS_RE = /^\d{4}-\d{2}-\d{2}$/;

  let vista = $state('giornata');
  let date = $state(todayStr());
  let live = $state(null);         // giorno aperto nella vista "in corso" (anche correzione di un giorno passato) o null
  let menuOpen = $state(false);    // menu ⋯ della Giornata
  let creating = $state(false);    // nuova scheda (pulsante + su Schede)
  let bandP = $state(0);
  const wkSum = $derived(($syncState, wkSyncSummary())); // pallino di sincronizzazione (a sinistra della capsula)

  function applyParams() {
    const p = hashParams();
    menuOpen = false;
    if (p.vista === 'schede' || p.vista === 'storico') { vista = p.vista; live = null; return; }
    vista = 'giornata';
    if (p.d && DS_RE.test(p.d)) {
      date = p.d;
      live = dayInfo(p.d).state === 'live' ? p.d : null;
    } else {
      const l = liveDs();
      date = l || todayStr();
      live = l;
    }
  }
  applyParams();

  // tiene l'indirizzo allineato (un ricaricamento riapre lo stesso posto) senza voci in più nella cronologia
  function syncHash() {
    const q = vista === 'giornata' ? (date !== todayStr() ? '?d=' + date : '') : '?vista=' + vista;
    const h = '#/allenamento' + q;
    if (location.hash !== h) history.replaceState(history.state, '', h);
  }
  function setVista(v) {
    if (v === vista) { window.scrollTo({ top: 0 }); return; }
    vista = v; menuOpen = false;
    syncHash();
    window.scrollTo(0, 0);
  }
  function openDay(ds) { date = ds; vista = 'giornata'; syncHash(); window.scrollTo(0, 0); }
  function openLive(ds) { live = ds; }
  function closeLive() { live = null; }

  $effect(() => { date; vista; syncHash(); });
  // dopo un caricamento remoto: recupero di una sessione che non è più in corso (eliminata dal Coach…) → via
  $effect(() => { $dataVersion; restSanity(); });

  function onScroll() {
    const y = window.scrollY || 0;
    bandP = Math.min(1, Math.max(0, (y - 40) / 100));  // come DawnBand: niente in cima, entra piano
  }
  onMount(() => {
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('hashchange', applyParams);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('hashchange', applyParams);
    };
  });

  function segKey(e) {
    const i = VISTE.indexOf(vista);
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const v = VISTE[(i + (e.key === 'ArrowRight' ? 1 : VISTE.length - 1)) % VISTE.length];
      setVista(v);
      e.currentTarget.querySelector(`[data-v="${v}"]`)?.focus();
    }
  }
</script>

<div class="abar" style:--band-p={bandP}>
  <!-- stato della sincronizzazione delle tabelle: nascosto quando va tutto bene; tocco → Impostazioni → Allenamenti -->
  {#if wkSum.tone !== 'ok'}
    <a class="syncdot" href="#/impostazioni/allenamenti" aria-label={t('impostazioni.wk.dotLabel', { stato: t(wkSum.key, wkSum.params) })}>
      <i class={wkSum.tone} aria-hidden="true"></i>
    </a>
  {:else}
    <span class="slot" aria-hidden="true"></span>
  {/if}
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div class="seg" role="tablist" tabindex="-1" aria-label={t('allenamento.viewsLabel')} onkeydown={segKey}>
    {#each VISTE as v (v)}
      <button class="si" class:on={vista === v} type="button" role="tab" data-v={v} aria-selected={vista === v}
        tabindex={vista === v ? 0 : -1} onclick={() => setVista(v)}>{t('allenamento.views.' + v)}</button>
    {/each}
  </div>
  {#if vista === 'giornata'}
    <button class="ibtn" type="button" aria-label={t('allenamento.menu')} aria-haspopup="dialog" onclick={() => (menuOpen = true)}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><circle cx="5.5" cy="12" r="1.9" /><circle cx="12" cy="12" r="1.9" /><circle cx="18.5" cy="12" r="1.9" /></svg>
    </button>
  {:else if vista === 'schede'}
    <button class="ibtn" type="button" aria-label={t('allenamento.schede.new')} onclick={() => (creating = true)}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
    </button>
  {:else}
    <span class="slot" aria-hidden="true"></span>
  {/if}
</div>

<div role="tabpanel" aria-label={t('allenamento.views.' + vista)}>
  {#if vista === 'giornata'}
    <Giornata bind:date bind:menuOpen onlive={openLive} onvista={setVista} />
  {:else if vista === 'schede'}
    <Schede bind:creating />
  {:else}
    <Storico onopenday={openDay} />
  {/if}
</div>

{#if live}
  <InCorso ds={live} onclose={closeLive} />
{/if}

<style>
  /* riga alta fissa (spike: .top a 58px = barra di stato + 4) con la capsula delle tre viste */
  .abar {
    position: fixed; top: 0; left: 0; right: 0; z-index: 30;
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    padding: calc(max(var(--safe-top), 12px) + 4px) calc(10px + var(--safe-right)) 8px calc(10px + var(--safe-left));
    pointer-events: none;
  }
  .abar > * { pointer-events: auto; }
  /* sfumatura alba dietro la riga quando la pagina scorre (stessi stop della capsula di DawnBand) */
  .abar::before {
    content: ''; position: absolute; inset: 0 0 -14px; z-index: -1; opacity: var(--band-p, 0); pointer-events: none;
    background: linear-gradient(to bottom, rgba(var(--sky-band-rgb), 1) 0, rgba(var(--sky-band-rgb), .97) 55%, rgba(var(--sky-band-rgb), 0) 100%);
  }
  .slot { width: 44px; height: 44px; flex: none; pointer-events: none; }
  .syncdot { width: 44px; height: 44px; flex: none; display: grid; place-items: center; }
  .syncdot i { width: 12px; height: 12px; border-radius: 50%; background: var(--ink3); box-shadow: 0 0 0 3px var(--glass); }
  .syncdot i.warn { background: #c99a3c; }
  .ibtn {
    width: 44px; height: 44px; flex: none; border-radius: 50%; display: grid; place-items: center;
    background: var(--glass); color: var(--on-sky);
    -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px);
    transition: transform .15s;
  }
  .ibtn:active { transform: scale(.94); }
  .seg {
    display: flex; gap: 2px; padding: 4px; height: 44px; border-radius: var(--r-full);
    background: rgba(255, 255, 255, .5);
    -webkit-backdrop-filter: blur(16px); backdrop-filter: blur(16px);
    box-shadow: 0 6px 18px rgba(90, 45, 20, .14), inset 0 0 0 1px rgba(255, 255, 255, .7);
  }
  :global([data-mode='dark']) .seg { background: var(--bar-bg); box-shadow: var(--bar-shadow), inset 0 0 0 1px var(--bar-edge); }
  .si {
    position: relative; height: 36px; padding: 0 14px; border-radius: var(--r-full);
    font: 600 13px var(--sans); color: var(--on-sky); white-space: nowrap;
    transition: background .2s, color .2s;
  }
  .si::after { content: ''; position: absolute; inset: -4px 0; }
  .si.on { background: var(--paper); color: var(--ink); box-shadow: 0 2px 8px rgba(90, 45, 20, .12); }
  .si:active:not(.on) { background: rgba(255, 255, 255, .35); }
</style>
