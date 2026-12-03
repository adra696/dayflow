// Interruttori dei moduli della nuova UI: 'allenamenti', 'discover', 'flow'. Tutti accesi di default.
//
// - Build: VITE_FEATURES_OFF=allenamenti,discover,flow (elenco separato da virgole) li spegne nel bundle
//   (`npm run build:planner` = tutti e tre spenti).
// - Solo in sviluppo (import.meta.env.DEV): localStorage 'dayflow_features_off' (stesso formato) si aggiunge a quello
//   del build, per provare senza ricostruire; si legge all'avvio, quindi dopo averlo cambiato serve ricaricare.
// - Modulo spento: sparisce da TabBar, dal menu del tondo e dalle Impostazioni, la sua rotta rimanda a #/oggi,
//   nessuna chiamata di rete (allenamenti spento: niente wkInitUser/wkLoadAll e niente hook workoutPct in calcPct).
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

export { FEATURE_IDS, DEV_LS, ROUTE_FEATURE, FEATURES, parseFeaturesOff, computeFeatures, isOn, routeEnabled, offByBuild, canOverride, setDevFeaturesOff };
