// Versione privata (build di main, quella di Andrea, alla radice del sito): solo gli account in VITE_OWNER_IDS
// (id utente Supabase separati da virgola, variabile di repository DAYFLOW_OWNER_IDS nel workflow Pages) la usano.
// Gli altri vedono la schermata Privata con il link alla versione tester (<base>tester/).
// Spento: nella versione tester (DEV_TOOLS off), nel dev server e finché la variabile è vuota (nessun blocco).
// Non è una protezione dei dati (quella è RLS su Supabase): tiene solo i tester sulla loro versione.
import { DEV_TOOLS } from './features.js';

function parseOwnerIds(v) {
  return typeof v === 'string' ? v.split(',').map(s => s.trim()).filter(Boolean) : [];
}

// true se l'utente non può usare questa versione
function isBlocked(userId, { ownerIds = [], devTools = true, dev = false } = {}) {
  if (!devTools || dev || !ownerIds.length) return false;
  return !ownerIds.includes(userId);
}

const env = (import.meta && import.meta.env) || {};
const OWNER_IDS = parseOwnerIds(env.VITE_OWNER_IDS);
function blockedHere(userId) { return isBlocked(userId, { ownerIds: OWNER_IDS, devTools: DEV_TOOLS, dev: !!env.DEV }); }
// indirizzo della versione tester, relativo alla radice dell'app
const TESTER_HREF = 'tester/';

export { parseOwnerIds, isBlocked, blockedHere, TESTER_HREF };
