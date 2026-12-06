# Backend: correzioni da fare tutte insieme

Lista delle sistemazioni del backend rimandate a quando le funzionalità sono finite. Nessuna cambia quello che si vede
nell'app: servono a tenere il codice ordinato e sicuro. Aggiungere qui le nuove voci invece di farle subito.

## Fatto il 6 dic 2026

1. **Funzione separata per Flow.** `supabase/functions/flow/index.ts` (solo Flow) e `generate-feed/index.ts` (feed, TTS,
   proxy, Coach; `mode: 'flow'` risponde 410), con il codice comune in `supabase/functions/_shared/` (`base.ts`,
   `gemini.ts`, `agent.ts`, `flow.ts`, `schede.js`). Intrecci sciolti: `AgentCtx<A>` al posto di `CoachCtx` con `flow`,
   le azioni di Flow (`FlowAction`) stanno in `flow.ts`, il contesto `FlowCtx` passa a `flowRunTool` per chiusura,
   l'audio è `AgentAudio` del ciclo comune. Cambiati insieme: `config.toml`, `.github/workflows/supabase.yml` (`deno check`
   e deploy di tutte e due), `app/src/lib/flow-data.js` (`/functions/v1/flow`), `supabase/SETUP.md`,
   `docs/riferimento-backend.md`. Struttura descritta in `docs/riferimento-backend.md` → "Struttura delle funzioni".
2. **Copie da allineare a mano.** Le funzioni delle schede esistono una volta sola, in
   `supabase/functions/_shared/schede.js`: `js/allenamenti-data.js` le importa e le riesporta (client invariato), le
   funzioni le importano. Prima di togliere le copie `wk*` è stata fatta una prova di equivalenza (20 000 schede casuali:
   stessi risultati, chiavi nello stesso ordine). Resta una copia di regole, non di codice: `toolSpostaAllenamento` in
   `_shared/agent.ts` ↔ `moveCheck` / `buildMove` in `js/allenamenti-data.js`.
3. **Controlli dopo il deploy della migrazione 10.** Il workflow `supabase.yml` del 6 dic 2026 (commit `5eb6e5c`) è
   passato e il log dice `Applying migration 20261203000009_flow_pulizia.sql`. Da fare nel SQL Editor (non si vede da
   GitHub): `select jobname, schedule, active from cron.job where jobname = 'dayflow-flow-pulizia';` deve dare una riga
   attiva con `30 3 * * *`.

## Da fare

- **Mock locale.** `_mock-supabase.js` (fuori da git) intercetta la Edge Function: deve rispondere anche a
  `/functions/v1/flow` (stesso corpo di prima, senza `mode`), altrimenti `npm run dev:mock` non ha più Flow.
- Dopo il primo deploy della funzione `flow`: un messaggio da Flow nell'app deve rispondere, e in `feed_runs` deve
  comparire una riga `kind: 'flow'`.
