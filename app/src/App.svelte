<script>
  // Guscio della nuova UI: schermata dell'hash corrente + barra in basso + avviso.
  // {#key $lang}: cambiare lingua ricrea tutto l'albero, così ogni t() viene rieseguito senza store nei componenti.
  // Sessione (lib/data.js): 'loading' = solo lo sfondo, 'out' = schermata di accesso, 'in' = app.
  import { lang } from './i18n/index.js';
  import { session } from './lib/data.js';
  import Accesso from './screens/Accesso.svelte';
  import Privata from './screens/Privata.svelte';
  import { blockedHere } from './lib/owner.js';
  import { DEV_TOOLS } from './lib/features.js';
  import { route } from './lib/router.js';
  import TabBar from './components/shell/TabBar.svelte';
  import Toast from './components/ui/Toast.svelte';
  import Placeholder from './screens/Placeholder.svelte';
  import Impostazioni from './screens/Impostazioni.svelte';
  import Prova from './screens/Prova.svelte';
  import Oggi from './screens/Oggi.svelte';
  import Sera from './screens/Sera.svelte';
  import Flow from './screens/Flow.svelte';
  import Allenamento from './screens/Allenamento.svelte';
  import PianificaHome from './screens/PianificaHome.svelte';
  import Discover from './screens/Discover.svelte';
  import ScrollDebug from './components/ScrollDebug.svelte';
  import { scrollDebug } from './lib/scroll-debug.js';
  import { screenSwipe } from './lib/screen-swipe.js';
  import { focus } from './lib/theme.js';
  import { startUsage } from './lib/feedback-data.js';

  // ogni cambio di schermata riparte dalla cima (la pagina scorre sul documento); niente scroll ripristinato dal browser all'apertura
  // schermate con la fascia alba in cima: il rimbalzo iOS verso l'alto mostra il colore dell'alba (in fondo resta la carta)
  const DAWN_TOP = ['oggi', 'pianifica', 'impostazioni', 'allenamento', 'prova', 'sera'];
  try { history.scrollRestoration = 'manual'; } catch {}
  // schermata vicina montata durante lo swipe fra schermate (lib/screen-swipe.js), null = nessuna
  let peek = $state(null);
  const swipeOpts = { route: () => $route, peek: id => { peek = id; } };
  $effect(() => {
    $route;
    window.scrollTo(0, 0);
  });
  // dati d'uso dei tester (aperture e schermate, lib/feedback-data.js): solo con un utente collegato
  const signedIn = $derived($session.status === 'in' && !!$session.user);
  $effect(() => { if (signedIn) return startUsage(route); });
</script>

{#key $lang}
  {#if $session.status === 'loading'}
    <div class="app boot" aria-busy="true"></div>
  {:else if $session.status === 'out'}
    <Accesso />
  {:else if blockedHere($session.user?.id)}
    <Privata />
  {:else}
  {#snippet screen(id, peek = false)}
    {#if id === 'impostazioni'}
      <Impostazioni />
    {:else if id === 'oggi'}
      <Oggi />
    {:else if id === 'sera'}
      <Sera />
    {:else if id === 'flow'}
      <Flow />
    {:else if id === 'allenamento'}
      <Allenamento />
    {:else if id === 'pianifica'}
      <PianificaHome {peek} />
    {:else if id === 'discover'}
      <Discover />
    {:else if id === 'prova' && DEV_TOOLS}
      <Prova />
    {:else}
      <Placeholder {id} />
    {/if}
  {/snippet}
  <div class="app" use:screenSwipe={swipeOpts}>
    {#if DAWN_TOP.includes($route)}<div class="over-dawn" aria-hidden="true"></div>{/if}
    {#key $route}
    <div class="route">{@render screen($route)}</div>
    {/key}
    {#if peek}
      <!-- schermata vicina durante lo swipe: fissa, fuori dallo schermo, la sposta lib/screen-swipe.js -->
      <div class="peek" aria-hidden="true" inert>
        {#if DAWN_TOP.includes(peek)}<div class="over-dawn" aria-hidden="true"></div>{/if}
        <div class="route">{@render screen(peek, true)}</div>
      </div>
    {/if}
  </div>
  <!-- Flow è a tutto schermo: niente barra in basso (si torna con la freccia o lo swipe dal bordo sinistro) -->
  {#if $route !== 'flow'}<TabBar current={$route} />{/if}
  <!-- segnale del Focus (lib/theme.js): stessi colori del tema scuro, lo distingue una cornice d'accento lungo lo schermo -->
  {#if $focus}<div class="focus-frame" aria-hidden="true"></div>{/if}
  {/if}
  <Toast />
  {#if DEV_TOOLS && $scrollDebug}<ScrollDebug />{/if}
{/key}

<style>
  /* colonna flex alta quanto lo schermo: il foglio (PageSheet) prende lo spazio che resta, la pagina scorre solo se il contenuto non ci sta */
  .app { min-height: 100vh; min-height: 100dvh; display: flex; flex-direction: column; background: var(--paper); }
  .app { position: relative; }
  /* striscia sopra l'origine della pagina: si vede solo nel rimbalzo verso l'alto */
  .over-dawn { position: absolute; left: 0; right: 0; top: -100vh; height: 100vh; background: rgb(var(--sky-band-rgb)); pointer-events: none; }
  /* dissolvenza fra schermate (spike/prototipo.html: 180ms) */
  .route { flex: 1 0 auto; display: flex; flex-direction: column; animation: route-in .18s ease; }
  @keyframes route-in { from { opacity: 0; } to { opacity: 1; } }
  /* swipe fra schermate: la schermata vera sostituisce la sua copia in .peek senza animazione d'entrata */
  .app:global([data-enter='swipe']) > .route { animation: none; }
  .peek { position: fixed; inset: 0; z-index: 30; overflow: hidden; background: var(--paper); display: flex; flex-direction: column;
    transform: translate3d(100%,0,0); pointer-events: none; }
  .peek > .route { animation: none; min-height: 100%; }
  .boot { background: var(--sky); }
  .focus-frame { position: fixed; inset: 3px; z-index: 80; pointer-events: none; border: 2px solid var(--acc); border-radius: 44px; }
</style>
