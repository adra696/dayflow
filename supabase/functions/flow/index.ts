// DayFlow · Edge Function "flow": l'agente Flow della nuova UI (app/src/lib/flow-data.js).
// Logica in ../_shared/flow.ts (strumenti sulle giornate) e ../_shared/agent.ts (ciclo Gemini e strumenti del Coach).
//
// Dall'app: Authorization = JWT dell'utente, body { text | audio, model?, lang, oggi, allenamenti, conversazione?,
// contesto } → 200 { testo, azioni, messaggi, model, trascrizione? } + header x-dayflow-model. Le righe vanno in
// coach_messages con la conversazione (SQL 09; senza colonna si va avanti senza). Limite MAX_COACH_PER_HOUR messaggi
// all'ora, contato in feed_runs con kind 'flow'. Errori in forma Gemini ({ error: { message } }): 401 'dayflow-auth',
// 429 'dayflow-rate', 400 testo/audio non validi, 503 'dayflow-coach-off' (manca sql/06-coach.sql).
//
// Segreti: gli stessi di generate-feed (GEMINI_API_KEY, opzionali GEMINI_MODEL e GEMINI_THINKING; SUPABASE_URL,
// SUPABASE_SERVICE_ROLE_KEY e SUPABASE_ANON_KEY ci sono già in ogni Edge Function). Verify JWT va DISATTIVATO
// (config.toml): il JWT lo controlla la funzione con auth.getUser.

import { GEMINI_KEY, CORS, authError, authUser, capError, json, overDailyCap, overHourLimit, rateError } from '../_shared/base.ts';
import { MAX_COACH_PER_HOUR } from '../_shared/agent.ts';
import { type FlowBody, flowChat } from '../_shared/flow.ts';

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  if (!GEMINI_KEY) return json({ error: { message: 'GEMINI_API_KEY mancante nei segreti' } }, 500);
  let body: FlowBody = {};
  try { body = await req.json(); } catch { /* body vuoto */ }
  const user = await authUser(req);
  if (!user) return authError();
  if (await overHourLimit(user.id, 'flow', MAX_COACH_PER_HOUR)) return rateError();
  if (await overDailyCap(user.id, 'flow')) return capError();
  try {
    return await flowChat(user.id, user.token, body);
  } catch (e) {
    return json({ error: { message: String((e as Error)?.message ?? e) } }, 500);
  }
});
