// Routing semplice con l'hash: #/oggi, #/pianifica, #/discover, #/calendario, #/allenamento, #/flow, #/impostazioni, #/prova.
// Le rotte dei moduli spenti (features.js) non esistono: l'hash viene riscritto in #/oggi.
import { readable } from 'svelte/store';
import { routeEnabled } from './features.js';

const ALL_ROUTES = ['oggi', 'pianifica', 'discover', 'calendario', 'allenamento', 'flow', 'impostazioni', 'prova'];
const ROUTES = ALL_ROUTES.filter(routeEnabled);
const MAIN_ROUTES = ['oggi', 'pianifica', 'discover', 'calendario'].filter(routeEnabled);   // voci della capsula, in quest'ordine
const MORE_ROUTES = ['allenamento', 'flow'].filter(routeEnabled);                           // nel menu del tondo (vuoto → niente tondo)
const DEFAULT_ROUTE = 'oggi';

function rawId(hash) { return String(hash || '').replace(/^#\/?/, '').split(/[/?]/)[0]; }
function parseHash(hash) {
  const id = rawId(hash);
  return ROUTES.includes(id) ? id : DEFAULT_ROUTE;
}

// rotta di un modulo spento → l'indirizzo diventa #/oggi (senza voce in più nella cronologia)
function fixHash() {
  const id = rawId(location.hash);
  if (ALL_ROUTES.includes(id) && !ROUTES.includes(id)) history.replaceState(history.state, '', '#/' + DEFAULT_ROUTE);
}

const route = readable(parseHash(globalThis.location && globalThis.location.hash), set => {
  const on = () => { fixHash(); set(parseHash(location.hash)); };
  on();
  window.addEventListener('hashchange', on);
  return () => window.removeEventListener('hashchange', on);
});

function href(id) { return '#/' + id; }
function go(id) { location.hash = href(id); }

export { ALL_ROUTES, ROUTES, MAIN_ROUTES, MORE_ROUTES, DEFAULT_ROUTE, route, parseHash, href, go };
