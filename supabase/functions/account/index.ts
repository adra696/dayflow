// DayFlow · Edge Function "account": eliminazione dell'account dall'app (Impostazioni → Account → Elimina account).
//
// Dall'app: Authorization = JWT dell'utente, body { conferma: 'ELIMINA' } → 200 { ok: true }.
// Cancella con il client admin (service role) le righe dell'utente da ogni tabella, poi l'utente di Supabase Auth.
// Le tabelle create dalle migrazioni hanno già "on delete cascade" su auth.users: le cancelliamo comunque una per
// una, così anche profiles e days (create a mano, prima delle migrazioni) non dipendono da come sono definite.
// Una tabella che manca (SQL non eseguito) si salta. Errori: 401 'dayflow-auth', 400 conferma mancante,
// 500 { error: { message } } se una cancellazione non riesce (l'utente resta: si può riprovare).
// Verify JWT va DISATTIVATO (config.toml): il JWT lo controlla la funzione con auth.getUser.

import { ADMIN, CORS, authError, authUser, json } from '../_shared/base.ts';

// [tabella, colonna con l'id dell'utente]. profiles per ultima: è la riga "radice" dell'utente.
const TABLES: [string, string][] = [
  ['coach_messages', 'user_id'], ['coach_notes', 'user_id'],
  ['cardio_logs', 'user_id'], ['workout_sessions', 'user_id'], ['workout_plans', 'user_id'],
  ['feed_events', 'user_id'], ['feed_follows', 'user_id'], ['feed_items', 'user_id'], ['feed_runs', 'user_id'],
  ['feedback', 'user_id'], ['usage_events', 'user_id'],
  ['days', 'user_id'], ['profiles', 'id'],
];
// tabella inesistente: Postgres 42P01, PostgREST PGRST205
const missing = (e: { code?: string } | null) => !!e && (e.code === '42P01' || e.code === 'PGRST205');

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  let body: { conferma?: string } = {};
  try { body = await req.json(); } catch { /* body vuoto */ }
  const user = await authUser(req);
  if (!user) return authError();
  if (body.conferma !== 'ELIMINA') return json({ error: { message: 'dayflow-confirm' } }, 400);
  for (const [table, col] of TABLES) {
    const { error } = await ADMIN.from(table).delete().eq(col, user.id);
    if (error && !missing(error)) return json({ error: { message: `${table}: ${error.message}` } }, 500);
  }
  const { error } = await ADMIN.auth.admin.deleteUser(user.id);
  if (error) return json({ error: { message: 'auth: ' + error.message } }, 500);
  return json({ ok: true });
});
