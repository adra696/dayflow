// Routing semplice con l'hash: #/oggi, #/pianifica, #/discover, #/calendario, #/allenamento, #/flow, #/impostazioni, #/prova, #/sera (recap della sera, fuori dalla barra).
// #/calendario non è più una schermata: apre Pianifica sulla vista Calendario (la rotta diventa 'pianifica', la vista
// la sceglie lib/pianifica-vista.js leggendo l'hash).
// Le rotte dei moduli spenti (features.js) non esistono: l'hash viene riscritto in #/oggi.
import { readable } from 'svelte/store';
import { routeEnabled } from './features.js';

const ALL_ROUTES = ['oggi', 'pianifica', 'discover', 'calendario', 'allenamento', 'flow', 'impostazioni', 'prova', 'sera'];
const ROUTES = ALL_ROUTES.filter(routeEnabled);
// Barra (docs/superpowers/specs/2026-12-05-tondo-flow-design.md): Oggi · Pianifica · [Flow] · Discover · Allenamento.
// main = voci della capsula in quest'ordine (anche lo swipe fra schermate), flow = cerchio al centro,
// left = quante voci stanno a sinistra del cerchio.
function navLayout(enabled = routeEnabled) {
  return { main: ['oggi', 'pianifica', 'discover', 'allenamento'].filter(enabled), flow: !!enabled('flow'), left: 2 };
}
const NAV = navLayout();
const MAIN_ROUTES = NAV.main;
const MORE_ROUTES = [];   // il menu del tondo non c'è più
const ALIAS = { calendario: 'pianifica' };
const DEFAULT_ROUTE = 'oggi';

function rawId(hash) { return String(hash || '').replace(/^#\/?/, '').split(/[/?]/)[0]; }
function parseHash(hash) {
  const id = rawId(hash);
  return ROUTES.includes(id) ? ALIAS[id] || id : DEFAULT_ROUTE;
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

// Parametri dopo '?' nell'hash: '#/allenamento?d=2026-12-03&vista=schede' → { d: '2026-12-03', vista: 'schede' }.
// La rotta (parseHash) li ignora; li legge la schermata che li usa (Allenamento: d, vista).
function hashParams(hash = globalThis.location ? location.hash : '') {
  const h = String(hash || '');
  const q = h.indexOf('?');
  if (q < 0) return {};
  const out = {};
  for (const [k, v] of new URLSearchParams(h.slice(q + 1))) out[k] = v;
  return out;
}

function href(id) { return '#/' + id; }
function go(id) { location.hash = href(id); }

export { ALL_ROUTES, ROUTES, MAIN_ROUTES, MORE_ROUTES, NAV, DEFAULT_ROUTE, route, parseHash, rawId, navLayout, hashParams, href, go };
