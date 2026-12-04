<script>
  // Guscio della nuova UI: schermata dell'hash corrente + barra in basso + avviso.
  // {#key $lang}: cambiare lingua ricrea tutto l'albero, così ogni t() viene rieseguito senza store nei componenti.
  // Sessione (lib/data.js): 'loading' = solo lo sfondo, 'out' = schermata di accesso, 'in' = app.
  import { lang } from './i18n/index.js';
  import { session } from './lib/data.js';
  import Accesso from './screens/Accesso.svelte';
  import { route } from './lib/router.js';
  import TabBar from './components/shell/TabBar.svelte';
  import Toast from './components/ui/Toast.svelte';
  import Placeholder from './screens/Placeholder.svelte';
  import Impostazioni from './screens/Impostazioni.svelte';
  import Prova from './screens/Prova.svelte';
  import Oggi from './screens/Oggi.svelte';
  import Calendario from './screens/Calendario.svelte';
  import Flow from './screens/Flow.svelte';
  import Allenamento from './screens/Allenamento.svelte';
  import Pianifica from './screens/Pianifica.svelte';
  import Discover from './screens/Discover.svelte';
  import ScrollDebug from './components/ScrollDebug.svelte';
  import { scrollDebug } from './lib/scroll-debug.js';

  // ogni cambio di schermata riparte dalla cima (la pagina scorre sul documento); niente scroll ripristinato dal browser all'apertura
  try { history.scrollRestoration = 'manual'; } catch {}
  $effect(() => {
    $route;
    window.scrollTo(0, 0);
  });
</script>

{#key $lang}
  {#if $session.status === 'loading'}
    <div class="app boot" aria-busy="true"></div>
  {:else if $session.status === 'out'}
    <Accesso />
  {:else}
  <div class="app">
    {#key $route}
      {#if $route === 'impostazioni'}
        <Impostazioni />
      {:else if $route === 'oggi'}
        <Oggi />
      {:else if $route === 'calendario'}
        <Calendario />
      {:else if $route === 'flow'}
        <Flow />
      {:else if $route === 'allenamento'}
        <Allenamento />
      {:else if $route === 'pianifica'}
        <Pianifica />
      {:else if $route === 'discover'}
        <Discover />
      {:else if $route === 'prova'}
        <Prova />
      {:else}
        <Placeholder id={$route} />
      {/if}
    {/key}
  </div>
  <TabBar current={$route} />
  {/if}
  <Toast />
  {#if $scrollDebug}<ScrollDebug />{/if}
{/key}

<style>
  /* colonna flex alta quanto lo schermo: il foglio (PageSheet) prende lo spazio che resta, la pagina scorre solo se il contenuto non ci sta */
  .app { min-height: 100vh; min-height: 100dvh; display: flex; flex-direction: column; background: var(--paper); }
  .boot { background: var(--sky); }
</style>
