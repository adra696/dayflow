# Backend: correzioni da fare tutte insieme

Lista delle sistemazioni del backend rimandate a quando le funzionalità sono finite. Nessuna cambia quello che si vede
nell'app: servono a tenere il codice ordinato e sicuro. Aggiungere qui le nuove voci invece di farle subito.

## 1. Funzione separata per Flow

Oggi Flow è `mode: 'flow'` dentro `supabase/functions/generate-feed/index.ts` (2476 righe, con Discover, TTS, proxy e
Coach). Approccio C della spec `docs/superpowers/specs/2026-12-05-flow-giornate-design.md`, rimandato il 6 dic 2026.

- Flow e Coach condividono circa 1600 righe: ciclo Gemini con strumenti (`agentChat`, `coachCall`, `coachRequest`),
  strumenti allenamenti e note (`coachRunTool`, `tool*`, copie `wk*` di `js/allenamenti-data.js`), cambio automatico
  del modello (`callGemini`, `pickReplacement`, `replaced`), date di Roma, CORS, `json`, limiti orari.
- Divisione proposta: `supabase/functions/_shared/` con `base.ts` (env, CORS, `json`, `Body`, date), `gemini.ts`
  (modelli e fallback), `agent.ts` (motore Coach + strumenti), `flow.ts` (tutto quello che inizia con `flow`/`FLOW_`);
  `generate-feed/index.ts` tiene feed, TTS, proxy e coach; nuova `flow/index.ts` con il suo `Deno.serve`.
- Intrecci da sciogliere prima: `CoachCtx` contiene `FlowCtx`, `CoachAction` contiene `FlowRiga`, `AgentOpts` usa
  `FlowCtx`/`FlowAudio`, `coachChat` usa `FLOW_AUDIO_MAX_B64`.
- Da cambiare insieme: `config.toml` (`[functions.flow] verify_jwt = false`), `.github/workflows/supabase.yml`
  (deploy anche di `flow`), il client (`app/src/lib/flow-data.js` chiama la funzione nuova), `_mock-supabase.js`,
  `docs/riferimento-backend.md`. Il limite orario di Flow resta in `feed_runs` con `kind: 'flow'`.
- Controllo: serve un controllo dei tipi vero (Deno, `deno check`), non solo `node --check` dopo
  `stripTypeScriptTypes`: un nome non esportato fra i file si scoprirebbe solo al deploy, e romperebbe anche Discover
  e Coach.

## 2. Copie da allineare a mano

`normalizePlan` / `validatePlan` / `PLAN_LIMITS` e `planForDay` / `lastExercise` / `sessionFromPlan` esistono due volte:
in `index.ts` (`wk*`, "tenere allineato") e in `js/allenamenti-data.js`. Valutare un modulo unico importato da tutti e
due (il client lo prende con `@legacy`, la funzione da `_shared/`), oppure un test che confronti le due copie.

## 3. Da controllare dopo il primo deploy

- Migrazione `20261203000009_flow_pulizia.sql` (SQL 10, pulizia delle conversazioni di Flow): scritta il 6 dic 2026,
  mai eseguita su un database. Dopo il deploy: il workflow `supabase.yml` deve passare, e nel SQL Editor
  `select jobname, schedule, active from cron.job where jobname = 'dayflow-flow-pulizia';` deve dare una riga attiva.
  Una prova a mano: `select public.flow_pulisci_conversazioni(30);` restituisce il numero di righe cancellate.
