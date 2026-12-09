<script>
  // Impostazioni (spike/impostazioni.html): fascia alba con profilo, 4 riquadri, lista, Esci; le sottopagine scorrono da destra.
  // Scena: --p (0 = menu, 1 = sottopagina aperta) muove il menu (-28%), il velo e la sottopagina; durante lo swipe dal bordo
  // sinistro è impostato in linea. Il menu ha transform solo mentre una sottopagina è visibile (un transform renderebbe
  // "fixed" la capsula della fascia relativa al menu). Focus: apertura → "‹ Impostazioni"; ritorno → riga di partenza.
  import { tick, onMount, onDestroy } from 'svelte';
  import { t, lang } from '../i18n/index.js';
  import { accent } from '../lib/accent.js';
  import { theme, focusAvailable } from '../lib/theme.js';
  import { isOn } from '../lib/features.js';
  import { reducedMotion } from '../lib/focus.js';
  import { session, syncState, dataVersion } from '../lib/data.js';
  import { habitCounts, syncSummary } from '../lib/impostazioni-data.js';
  import DawnBand from '../components/shell/DawnBand.svelte';
  import PageSheet from '../components/shell/PageSheet.svelte';
  import ListGroup from '../components/ui/ListGroup.svelte';
  import ListRow from '../components/ui/ListRow.svelte';
  import LogoutFlow from '../components/LogoutFlow.svelte';
  import Sub from './impostazioni/Sub.svelte';
  import PageAccount from './impostazioni/PageAccount.svelte';
  import PageAspetto from './impostazioni/PageAspetto.svelte';
  import PageLingua from './impostazioni/PageLingua.svelte';
  import PageOggi from './impostazioni/PageOggi.svelte';
  import PageAbitudini from './impostazioni/PageAbitudini.svelte';
  import PageDati from './impostazioni/PageDati.svelte';
  import PageInfo from './impostazioni/PageInfo.svelte';
  import PagePrivacy from './impostazioni/PagePrivacy.svelte';
  import PageFeedback from './impostazioni/PageFeedback.svelte';
  import PageAllenamenti from './impostazioni/PageAllenamenti.svelte';
  import PageDiscover from './impostazioni/PageDiscover.svelte';
  import PageSoon from './impostazioni/PageSoon.svelte';
  import { syncText } from './impostazioni/sync-text.js';
  import { href } from '../lib/router.js';

  const MODULES = ['allenamenti', 'discover', 'flow'].filter(isOn);
  // sottopagine nella cronologia: #/impostazioni/<id> (indietro del browser = torna al menu, l'indirizzo apre la pagina)
  const PAGES = ['account', 'aspetto', 'lingua', 'oggi', 'abitudini', 'dati', 'feedback', 'privacy', 'info', ...MODULES];
  const subFromHash = () => { const id = location.hash.replace(/^#\/?/, '').split('?')[0].split('/')[1]; return PAGES.includes(id) ? id : null; };

  let logoutOpen = $state(false);
  let shown = $state(null);   // pagina nel DOM (resta durante lo scivolamento di chiusura)
  let open = $state(false);   // pagina "aperta" (classe che porta --p a 1)
  let dragging = $state(false);
  let scene = $state();
  let backEl = $state();
  let opener = null;
  let closeTimer = null;

  const email = $derived($session.user?.email || '');
  const sum = $derived(syncSummary($syncState));
  const counts = $derived(($dataVersion, habitCounts()));
  const title = $derived(shown ? (MODULES.includes(shown) ? t('features.' + shown) : t('impostazioni.page.' + shown)) : '');

  // tocco su una riga: nuova voce nella cronologia (pushState non fa scattare hashchange: si apre da qui)
  function openPage(id, e) {
    opener = e?.currentTarget || document.activeElement;
    history.pushState({ ...(history.state || {}), stg: 1 }, '', '#/impostazioni/' + id);
    showPage(id);
  }

  async function showPage(id, instant = false) {
    clearTimeout(closeTimer);
    shown = id;
    if (instant) open = true; // aperta dall'indirizzo: già in posizione, un solo render
    await tick();
    backEl?.focus({ preventScroll: true });
    if (instant || reducedMotion()) { open = true; return; }
    scene.getBoundingClientRect(); // fa partire dalla posizione chiusa
    requestAnimationFrame(() => { open = true; });
  }

  // indietro (✕ della pagina, Esc, swipe): torna alla voce precedente della cronologia se l'abbiamo aggiunta noi,
  // altrimenti (pagina aperta direttamente dall'indirizzo) riscrive l'indirizzo sul menu senza uscire dall'app
  function closePage() {
    if (!shown) return;
    if (history.state && history.state.stg) { history.back(); return; } // hashchange → hidePage
    history.replaceState(history.state, '', '#/impostazioni');
    hidePage();
  }
  function onHash() {
    const id = subFromHash();
    if (id && id !== shown) { if (!opener) opener = document.activeElement; showPage(id); }
    else if (!id && shown) hidePage();
  }

  function hidePage() {
    if (!shown) return;
    open = false;
    clearTimeout(closeTimer);
    closeTimer = setTimeout(async () => {
      shown = null;
      await tick();
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
      opener = null;
    }, reducedMotion() ? 0 : 300);
  }

  function onProgress(p) { dragging = true; scene.style.setProperty('--p', String(Math.max(0, Math.min(1, p)))); }
  function onEnd(commit) {
    dragging = false;
    scene.style.removeProperty('--p');
    if (commit) closePage();
  }
  function onKey(e) { if (e.key === 'Escape' && shown && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); closePage(); } }

  onMount(() => {
    const id = subFromHash();
    if (id) showPage(id, true); // aperta dall'indirizzo: già in posizione, senza scivolare
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  });
  onDestroy(() => clearTimeout(closeTimer));
</script>

<div class="scene" class:live={shown !== null} class:open class:drag={dragging} bind:this={scene}>
  <div class="root" inert={shown !== null} aria-hidden={shown !== null ? 'true' : undefined}>
    <DawnBand title={t('impostazioni.title')} gear={false} compact>
      <a class="close" href={href('oggi')} aria-label={t('impostazioni.close')}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </a>
      <div class="prof">
        <div class="av" aria-hidden="true">{(email[0] || '').toUpperCase()}</div>
        <div class="who">
          <div class="mail">{email}</div>
          <div class="pill"><i class={sum.tone} aria-hidden="true"></i><span>{syncText(sum)}</span></div>
        </div>
      </div>
    </DawnBand>
    <PageSheet>
      <div class="tiles">
        <button class="tile" type="button" onclick={e => openPage('abitudini', e)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle class="fill" cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="9" /><path d="M8 12.5l2.7 2.7L16 9.5" /></svg>
          <span><span class="n">{counts.habits}</span><span class="l">{t('impostazioni.page.abitudini')}<small>{t('impostazioni.tile.habitsSub', { count: counts.impegni })}</small></span></span>
        </button>
        <button class="tile" type="button" onclick={e => openPage('aspetto', e)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="fill" d="M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.8 1.6-1.6 0-1.3-1.1-1.5-1.1-2.6 0-.9.7-1.5 1.6-1.5H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3z" /><path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.8 1.6-1.6 0-1.3-1.1-1.5-1.1-2.6 0-.9.7-1.5 1.6-1.5H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3z" /><circle cx="7.5" cy="11" r="1" /><circle cx="10.5" cy="7.5" r="1" /><circle cx="15" cy="7.5" r="1" /></svg>
          <span><span class="n"><span class="sw"></span></span><span class="l">{t('impostazioni.page.aspetto')}<small>{t('impostazioni.aspetto.theme.' + $theme)} · {t('accent.' + $accent)}</small></span></span>
        </button>
        <button class="tile" type="button" onclick={e => openPage('lingua', e)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle class="fill" cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3z" /></svg>
          <span><span class="n">{$lang.toUpperCase()}</span><span class="l">{t('impostazioni.page.lingua')}<small>{t('impostazioni.lingua.' + $lang)}</small></span></span>
        </button>
        <button class="tile" type="button" onclick={e => openPage('account', e)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle class="fill" cx="12" cy="8.5" r="4" /><circle cx="12" cy="8.5" r="4" /><path d="M4.5 20c.8-3.6 3.8-5.5 7.5-5.5s6.7 1.9 7.5 5.5" /></svg>
          <span><span class="n"><i class={'dot ' + sum.tone} aria-hidden="true"></i></span><span class="l">{t('impostazioni.page.account')}<small>{syncText(sum)}</small></span></span>
        </button>
      </div>

      <ListGroup>
        <ListRow title={t('impostazioni.page.feedback')} value={t('feedback.rowValue')} chevron onclick={e => openPage('feedback', e)} />
      </ListGroup>

      <ListGroup>
        <ListRow title={t('impostazioni.page.oggi')} value={$focusAvailable ? t('impostazioni.oggi.focusOn') : t('impostazioni.oggi.focusOff')} chevron onclick={e => openPage('oggi', e)} />
        <ListRow title={t('impostazioni.page.dati')} value={t('impostazioni.dati.export')} chevron onclick={e => openPage('dati', e)} />
        <ListRow title={t('impostazioni.page.privacy')} chevron onclick={e => openPage('privacy', e)} />
        <ListRow title={t('impostazioni.page.info')} chevron onclick={e => openPage('info', e)} />
      </ListGroup>

      {#if MODULES.length}
        <ListGroup title={t('impostazioni.modules')}>
          {#each MODULES as m (m)}
            <ListRow title={t('features.' + m)} chevron onclick={e => openPage(m, e)} />
          {/each}
        </ListGroup>
      {/if}

      <div class="exit"><ListGroup>
        <ListRow title={t('impostazioni.logout')} tone="danger" onclick={() => (logoutOpen = true)} />
      </ListGroup></div>
    </PageSheet>
  </div>

  <div class="dim"></div>
  {#if shown}
    <div class="subwrap" role="dialog" aria-modal="true" aria-label={title} tabindex="-1" onkeydown={onKey}>
      <Sub {title} onback={closePage} onprogress={onProgress} onend={onEnd} bind:backEl>
        {#if shown === 'account'}<PageAccount onlogout={() => (logoutOpen = true)} />
        {:else if shown === 'aspetto'}<PageAspetto />
        {:else if shown === 'lingua'}<PageLingua />
        {:else if shown === 'oggi'}<PageOggi />
        {:else if shown === 'abitudini'}<PageAbitudini />
        {:else if shown === 'dati'}<PageDati />
        {:else if shown === 'feedback'}<PageFeedback />
        {:else if shown === 'privacy'}<PagePrivacy />
        {:else if shown === 'info'}<PageInfo />
        {:else if shown === 'allenamenti'}<PageAllenamenti />
        {:else if shown === 'discover'}<PageDiscover />
        {:else}<PageSoon />{/if}
      </Sub>
    </div>
  {/if}
</div>

<LogoutFlow bind:open={logoutOpen} />

<style>
  /* colonne flex fino al foglio: riempie lo schermo senza superarlo (vedi .app in App.svelte) */
  .scene { --p: 0; line-height: normal; flex: 1 0 auto; display: flex; flex-direction: column; }
  .root { flex: 1 0 auto; display: flex; flex-direction: column; }
  .scene.open { --p: 1; }
  .scene.live .root { transform: translateX(calc(var(--p) * -28%)); transition: transform .28s var(--ease-out); will-change: transform; }
  .dim {
    position: fixed; inset: 0; z-index: 55; background: rgba(40, 20, 10, .35); pointer-events: none;
    opacity: 0; visibility: hidden; transition: opacity .28s var(--ease-out);
  }
  .scene.live .dim { visibility: visible; opacity: var(--p); }
  .subwrap {
    position: fixed; inset: 0; z-index: 60; background: var(--paper);
    transform: translateX(calc((1 - var(--p)) * 100%)); transition: transform .28s var(--ease-out);
    box-shadow: -8px 0 30px rgba(60, 30, 10, .12);
  }
  .scene.drag .root, .scene.drag .dim, .scene.drag .subwrap { transition: none; }

  .close {
    position: absolute; top: calc(max(var(--safe-top), 12px) + 2px); right: calc(12px + var(--safe-right));
    width: 44px; height: 44px; border-radius: 50%; background: var(--glass); color: var(--on-sky);
    display: grid; place-items: center; -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px);
  }
  .prof { display: flex; align-items: center; gap: 14px; margin-top: 20px; }
  .av {
    width: 56px; height: 56px; border-radius: 50%; background: var(--acc-soft); color: var(--acc);
    display: grid; place-items: center; font: 500 26px var(--serif); flex: none;
  }
  .who { min-width: 0; }
  .mail { font-size: 15px; font-weight: 500; overflow-wrap: anywhere; }
  .pill {
    display: inline-flex; align-items: center; gap: 7px; margin-top: 6px; background: var(--glass); border-radius: 999px;
    padding: 6px 11px; font-size: 12px; font-weight: 500; color: var(--ink2); max-width: 100%;
  }
  .pill i { width: 7px; height: 7px; border-radius: 50%; flex: none; }
  .pill i.ok, .dot.ok { background: var(--ok); }
  .pill i.warn, .dot.warn { background: #c99a3c; }
  .pill i.off, .dot.off { background: var(--ink3); }

  .exit { margin-top: 16px; }
  .tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; padding-top: 16px; margin-bottom: 12px; }
  .tile {
    background: var(--card); border: 1px solid var(--card-edge); border-radius: var(--r-md); padding: 16px; min-height: 112px; text-align: left; color: var(--ink);
    display: flex; flex-direction: column; justify-content: space-between; min-width: 0;
  }
  .tile svg { width: 24px; height: 24px; color: var(--acc); }
  .tile :global(svg .fill) { fill: currentColor; opacity: .22; stroke: none; }
  .n { display: flex; align-items: center; font: 500 30px/1 var(--serif); margin-top: 10px; min-height: 30px; }
  .l { display: block; font-size: 13px; font-weight: 600; margin-top: 6px; line-height: 1.25; }
  .l small { display: block; font-size: 12px; font-weight: 400; color: var(--ink3); margin-top: 1px; overflow-wrap: anywhere; }
  .sw { width: 28px; height: 28px; border-radius: 50%; background: var(--acc); box-shadow: 0 0 0 4px var(--acc-soft); display: inline-block; }
  .dot { width: 14px; height: 14px; border-radius: 50%; display: inline-block; }
  .root :global(.group:first-of-type) { margin-top: 12px; }
</style>
