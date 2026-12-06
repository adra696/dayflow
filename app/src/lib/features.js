// Interruttori dei moduli della nuova UI: 'allenamenti', 'discover', 'flow'. Tutti accesi di default.
//
// - Build: VITE_FEATURES_OFF=allenamenti,discover,flow (elenco separato da virgole) li spegne nel bundle
//   (`npm run build:planner` = tutti e tre spenti).
// - Solo in sviluppo (import.meta.env.DEV): localStorage 'dayflow_features_off' (stesso formato) si aggiunge a quello
//   del build, per provare senza ricostruire; si legge all'avvio, quindi dopo averlo cambiato serve ricaricare.
// - Modulo spento: sparisce da TabBar, dal menu del tondo e dalle Impostazioni, la sua rotta rimanda a #/oggi,
//   nessuna chiamata di rete (allenamenti spento: niente wkInitUser/wkLoadAll e niente hook workoutPct in calcPct).
//
// Modalità sviluppatore (DEV_TOOLS): opzioni per chi sviluppa (es. il gruppo "Sviluppatore" in Impostazioni → Discover).
// Accesa di default (build di main = la versione dell'utente); VITE_DEV_TOOLS=0|false|off la spegne
// (`npm run build:tester` = la versione da distribuire). È una costante: Vite toglie dal bundle i rami spenti.
const FEATURE_IDS = ['allenamenti', 'discover', 'flow'];
const DEV_LS = 'dayflow_features_off';
// rotta → modulo che la possiede (le rotte non elencate sono sempre accese)
const ROUTE_FEATURE = { discover: 'discover', allenamento: 'allenamenti', flow: 'flow' };

// 'allenamenti, Discover,xyz' → ['allenamenti', 'discover'] (sconosciuti ignorati)
function parseFeaturesOff(v) {
  if (typeof v !== 'string') return [];
  return [...new Set(v.split(',').map(s => s.trim().toLowerCase()).filter(s => FEATURE_IDS.includes(s)))];
}

function computeFeatures({ envOff = '', devOff = '', dev = false } = {}) {
  const off = new Set(parseFeaturesOff(envOff));
  if (dev) parseFeaturesOff(devOff).forEach(id => off.add(id));
  return Object.fromEntries(FEATURE_IDS.map(id => [id, !off.has(id)]));
}

function readEnv() {
  const env = (import.meta && import.meta.env) || {};
  let devOff = '';
  if (env.DEV) { try { devOff = globalThis.localStorage?.getItem(DEV_LS) || ''; } catch { /* niente localStorage */ } }
  return { envOff: env.VITE_FEATURES_OFF || '', devOff, dev: !!env.DEV };
}

const ENV = readEnv();
const FEATURES = Object.freeze(computeFeatures(ENV));

// '0' / 'false' / 'off' (maiuscole e spazi ignorati) → spenta; tutto il resto, anche assente → accesa
function parseDevTools(v) {
  return !['0', 'false', 'off'].includes(String(v ?? '').trim().toLowerCase());
}
// nel build __DEV_TOOLS__ è un letterale (define in vite.config.js), così il codice spento sparisce dal bundle;
// fuori da Vite (test in Node) non esiste e vale VITE_DEV_TOOLS
/* global __DEV_TOOLS__ */
const DEV_TOOLS = typeof __DEV_TOOLS__ === 'boolean' ? __DEV_TOOLS__ : parseDevTools(((import.meta && import.meta.env) || {}).VITE_DEV_TOOLS);

function isOn(id) { return FEATURES[id] !== false; }
function routeEnabled(route) { const f = ROUTE_FEATURE[route]; return !f || isOn(f); }
// true se lo spegnimento viene dal build (non modificabile dalla pagina di prova)
function offByBuild(id) { return parseFeaturesOff(ENV.envOff).includes(id); }
const canOverride = ENV.dev;

// solo dev: salva l'override locale (la pagina va ricaricata)
function setDevFeaturesOff(ids) {
  if (!canOverride) return false;
  try {
    const v = parseFeaturesOff((ids || []).join(','));
    if (v.length) localStorage.setItem(DEV_LS, v.join(',')); else localStorage.removeItem(DEV_LS);
    return true;
  } catch { return false; }
}

export { FEATURE_IDS, DEV_LS, ROUTE_FEATURE, FEATURES, parseFeaturesOff, computeFeatures, isOn, routeEnabled, offByBuild, canOverride, setDevFeaturesOff, parseDevTools, DEV_TOOLS };
