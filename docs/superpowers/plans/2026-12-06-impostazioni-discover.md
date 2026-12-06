# Impostazioni Discover + modalità sviluppatore — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pagina Impostazioni → Discover corta per i tester, più un gruppo "Sviluppatore" presente solo nella build sviluppatore (quella di `main`).

**Architecture:** Un flag di build `VITE_DEV_TOOLS` letto in `lib/features.js` (`DEV_TOOLS`, acceso di default, spento da `npm run build:tester`). Le operazioni nuove stanno in `lib/discover-data.js` (stesse chiavi e ops `feed_settings` della vecchia app); la UI in `screens/impostazioni/PageDiscover.svelte`; gli argomenti avanzati nel foglio `screens/discover/Topics.svelte`, solo con `DEV_TOOLS`. "Ricomincia da zero" scrive `resetAt` in `feed_settings`: client (`loadPool`) e server (`buildProfile`) ignorano gli eventi precedenti.

**Tech Stack:** Svelte 5, Vite, `node:test`; Edge Function Deno/TypeScript.

**Spec:** `docs/superpowers/specs/2026-12-06-impostazioni-discover-design.md`

## Global Constraints

- Stesse chiavi localStorage e formati della vecchia app; `feed_settings` cambiato solo con ops (`changeSettings`), mai riscritto intero.
- Ogni testo visibile con `t()`, in `it-*.js` e `en-*.js`; testo ≥ 11px; tocchi ≥ 44×44.
- Componenti `ListGroup` / `ListRow` / `Switch` come `screens/impostazioni/PageAllenamenti.svelte`.
- Niente commit né push finché l'utente non lo dice (i passi "Commit" di questo piano si saltano).
- Test nuova UI: `cd app && npm test`. Flake noto: timer di recupero in `allenamento-data.test.js` (rilanciare).
- Controllo sintassi di `index.ts`: `stripTypeScriptTypes` → `.mjs` → `node --check` (vedi `docs/handoff-20261206.md`).

## Review Focus

- Offline / cloud che non risponde durante Rigenera, Smetti di seguire, elenco modelli: messaggio, niente stato a metà (pagina che resta "in corso").
- `resetAt` non valido o futuro in `feed_settings`: va ignorato, non deve nascondere tutti gli eventi per sempre.
- Profilo scritto a mano e poi "Ricomincia da zero": `profileManual` torna false, niente testo vecchio rimasto.
- Pagina aperta da utente non loggato (`disc.status === 'out'`): niente chiamate, righe con spiegazione.
- Build tester: nessuna stringa né componente del gruppo Sviluppatore raggiungibile (il flag è una costante, Vite elimina il ramo).

---

### Task 1: Flag di build `DEV_TOOLS`

**Files:**
- Modify: `app/src/lib/features.js`, `app/vite.config.js`, `app/package.json`
- Test: `app/test/features.test.js`

**Interfaces:**
- Produces: `parseDevTools(v: string|undefined) → boolean` (false solo per `'0'`, `'false'`, `'off'`, case-insensitive, spazi ignorati); `DEV_TOOLS: boolean` (costante esportata da `features.js`, da `import.meta.env.VITE_DEV_TOOLS`).

- [ ] **Step 1: Test** `parseDevTools: acceso di default, spento solo con 0/false/off`
```js
assert.equal(parseDevTools(undefined), true);
assert.equal(parseDevTools(''), true);
assert.equal(parseDevTools('1'), true);
assert.equal(parseDevTools(' OFF '), false);
assert.equal(parseDevTools('0'), false);
assert.equal(parseDevTools('false'), false);
```
- [ ] **Step 2:** `cd app && node --import ./test/register.js --test test/features.test.js` → FAIL (`parseDevTools` non esportato).
- [ ] **Step 3:** Implementa in `features.js`, aggiungi a `export { … }`, commento in testa al file. `vite.config.js`: `mode === 'tester'` e `VITE_DEV_TOOLS` non impostato → `process.env.VITE_DEV_TOOLS = '0'` (come `planner`); commento in testa aggiornato. `package.json`: `"build:tester": "vite build --mode tester"`.
- [ ] **Step 4:** Test → PASS. `npm run build:tester` termina senza errori.

### Task 2: Operazioni Discover in `discover-data.js`

**Files:**
- Modify: `app/src/lib/discover-data.js` (API in testa al file aggiornata), `_mock-supabase.js` (radice, non tracciato: `mode: 'models'` restituisce 3 modelli `{ name: 'models/gemini-2.5-flash', displayName }` ecc. nel formato già letto dal client della vecchia app)
- Test: `app/test/discover-data.test.js`

**Interfaces:**
- Consumes: `changeSettings`, `setStore`, `feedPrefs`, `loadFollows`, `fnFetch`, `httpError`, `discError`, `loadPool`, `VIEWED_LS`, `VOTES_LS`, `PREFS_LS`, `MODEL_LS`, `AREAS`.
- Produces (tutte esportate):
  - `feedSettingsView() → { area: 'misto'|'italia'|'europa'|'mondo', profile: string, profileAt: string, profileManual: boolean, resetAt: string, prefs: { moreSub, lessSub, blockedSources } }` (area sconosciuta → `'misto'`).
  - `setArea(area: string) → boolean` (false se non in `AREAS`; op `{ k: 'area', v }`).
  - `removePref(list: 'moreSub'|'lessSub'|'blockedSources', v: string)` (op `{ list, del: v }`).
  - `unfollowStory(followId: string) → Promise<'ok'|'err'>` (update `active: false` su `feed_follows`, poi toglie da `disc.follows`).
  - `resetTastes()` → ops `profile ''`, `profileManual false`, `profileAt ''`, `resetAt <ISO adesso>`, `{ list: 'moreSub', del }` / `lessSub` per ogni voce; rimuove `PREFS_LS` e `VOTES_LS`; svuota `disc.votes`; `blockedSources` e storie seguite restano.
  - `saveProfile(text: string)` → testo trimmato, max 1500; ops `profile`, `profileManual: !!text`, `profileAt` adesso.
  - `regenProfile() → Promise<{ ok: true } | { ok: false, error: { key, params } }>` (`mode: 'profile'`; 422 → `error.key = 'discover.set.fewSignals'` con `{ signals }`; altrimenti `discError(e)`); su ok aggiorna solo la copia locale (`s.s`) e toglie dalle ops in coda quelle su `profile`/`profileAt`/`profileManual`, come `regenFeedProfile` in `js/discover-settings.js`.
  - `listModels() → Promise<{ ok: true, models: [{ id, label }] } | { ok: false, error }>` (`mode: 'models'`; solo id che passano `GEMINI_MODEL_RE`).
  - `setModel(id: string) → boolean` (salva in `MODEL_LS`; id non valido → false).
  - `poolStats() → { pool: number, left: number, queued: number }` (notizie 72h nel pool caricato, ancora da vedere, eventi in coda).
  - `clearViewed()` (rimuove `VIEWED_LS`, svuota `D.viewedIds`).
  - `eventsSince(events, resetAt: string) → events` (pura: tiene solo `created_at >= resetAt`; `resetAt` vuoto, non valido o nel futuro → tutti). `loadPool` legge anche `created_at` degli eventi e passa a `topicWeights` solo `eventsSince(...)`.

- [ ] **Step 1: Test** (uno per voce, nello stile dei test esistenti con `FAKE`):
  - `feedSettingsView: area sconosciuta → misto, prefs vuote` — `assert.equal(D.feedSettingsView().area, 'misto')`.
  - `setArea: valida salva l'op, sconosciuta no` — `assert.equal(D.setArea('europa'), true)`; `feedSettingsView().area === 'europa'`; `assert.equal(D.setArea('marte'), false)`.
  - `resetTastes: profilo e più/meno svuotati, fonti bloccate restano, voti e interessi tolti` — prima: profilo 'x' manuale, moreSub ['tech:ia'], lessSub ['sport:calcio'], blockedSources ['ilgiornale.it'], `VOTES_LS` e `PREFS_LS` pieni; dopo: `profile === ''`, `profileManual === false`, moreSub/lessSub `[]`, blockedSources `['ilgiornale.it']`, `localStorage.getItem(D.VOTES_LS) === null`, `resetAt` è una data ISO valida.
  - `eventsSince: resetAt vuoto/non valido/futuro → tutti; valido → solo i successivi`.
  - `saveProfile: vuoto torna automatico; lungo tagliato a 1500`.
  - `regenProfile: 422 → fewSignals con signals; ok → profilo locale aggiornato` (risposta finta di `fnFetch` come negli altri test).
  - `unfollowStory: update active false e sparisce da disc.follows; errore → 'err' e resta`.
  - `setModel: id valido salvato, non valido rifiutato`.
- [ ] **Step 2:** `cd app && npm test` → i test nuovi FAIL.
- [ ] **Step 3:** Implementa le funzioni sopra in `discover-data.js` + mock.
- [ ] **Step 4:** `npm test` → PASS (salvo il flake noto).

### Task 3: `resetAt` nella Edge Function

**Files:**
- Modify: `supabase/functions/generate-feed/index.ts` (`type Settings`, `readSettings`, `buildProfile`), `docs/riferimento-backend.md`

**Interfaces:**
- Produces: `Settings.resetAt?: string`; `readSettings` lo tiene solo se `Date.parse` è valido e non nel futuro. `buildProfile` legge `profiles.feed_settings` e usa come inizio il più recente fra `now − PROFILE_DAYS` e `resetAt`.

- [ ] **Step 1:** Modifica (nessun test automatico per `index.ts`: il comportamento client è coperto dal Task 2).
- [ ] **Step 2:** Controllo sintassi → nessun errore.
- [ ] **Step 3:** `docs/riferimento-backend.md`: modo `profile` e cron del mattino ignorano gli eventi prima di `feed_settings.resetAt`.

### Task 4: Argomenti avanzati nel foglio (solo `DEV_TOOLS`)

**Files:**
- Modify: `app/src/lib/discover-data.js`, `app/src/screens/discover/Topics.svelte`, `app/src/i18n/it-discover.js`, `app/src/i18n/en-discover.js`
- Test: `app/test/discover-data.test.js`

**Interfaces:**
- Consumes: `DEV_TOOLS` (Task 1), `normalizeTopic`, `saveTopics`, `geminiRequest`.
- Produces: `updateTopic(id: string, fields: { label?, emoji?, focus?, exclude?, area?: string|null, level?: 'divulgativo'|'tecnico' }) → boolean` (passa da `normalizeTopic`, salva con `saveTopics`); `topicFromPhrase(phrase: string) → Promise<{ ok: true, draft: topic } | { ok: false, error }>` (stesso prompt e schema di `createFeedTopicFromPhrase` in `js/discover-topics.js`, via `geminiRequest` con `responseMimeType: 'application/json'` e `responseSchema`; frase vuota → `{ ok: false, error: { key: 'discover.set.phraseEmpty' } }`; 10 argomenti → `discover.topicsMax`). La bozza si salva con `addTopic` + `updateTopic`.

- [ ] **Step 1: Test** `updateTopic: campi normalizzati e salvati; id sconosciuto → false` e `topicFromPhrase: frase vuota rifiutata; risposta JSON → bozza normalizzata`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implementa; in `Topics.svelte`, solo `{#if DEV_TOOLS}`: ✎ su ogni riga apre un editor in linea (nome, emoji, focus, esclusioni, zona propria con "come le altre" = null, livello) con Salva/Annulla, e in fondo "Crea da una frase" (textarea max 300 + bottone, poi l'editor sulla bozza). Commento in testa aggiornato.
- [ ] **Step 4:** `npm test` → PASS.

### Task 5: `PageDiscover.svelte`

**Files:**
- Create: `app/src/screens/impostazioni/PageDiscover.svelte`
- Modify: `app/src/screens/Impostazioni.svelte` (ramo `shown === 'discover'` invece di `PageSoon`), `app/src/i18n/it-impostazioni.js` (o `it-discover.js`, chiavi `discover.set.*`), `app/src/i18n/en-*.js`
- Test: `app/test/i18n.test.js` (le chiavi it/en devono combaciare, già controllato dal test esistente)

**Interfaces:**
- Consumes: tutto il Task 2, `DEV_TOOLS`, `Topics.svelte` (montato dentro la pagina con `bind:open`), `disc`, `loadFollows`, `syncSettings`.

- [ ] **Step 1:** Pagina per i tester, nell'ordine dello schizzo della spec: Argomenti (riga con i primi 3 nomi + "+N" → apre `Topics`), Zona (select misto/italia/europa/mondo), Storie che segui (titolo, argomento · "fino al …", ✕ con conferma leggera), Fonti nascoste ("Mostra"), Cosa ha capito di te (profilo in sola lettura, testo d'attesa se vuoto, "Ricomincia da zero" con dialogo di conferma). All'apertura: `syncSettings()` e `loadFollows(true)`; non loggato → righe di spiegazione, nessuna chiamata.
- [ ] **Step 2:** `{#if DEV_TOOLS}` gruppo "Sviluppatore": profilo modificabile (textarea, Salva, ↻ Rigenera con stato "in corso"), elenchi Di più / Di meno con ×, modello (elenco da `listModels`, modello attuale sempre presente anche se l'elenco fallisce), stato del pool (`poolStats`) + "Azzera visti".
- [ ] **Step 3:** Testi it + en; `cd app && npm test` → PASS (compreso `i18n.test.js`).
- [ ] **Step 4:** `npm run build` e `npm run build:tester` → entrambi ok; nel bundle tester `grep` di una stringa solo-sviluppatore (es. il titolo del gruppo) → nessun risultato.

### Task 6: Prova nel browser e documenti

**Files:**
- Modify: `docs/riferimento-ui-nuova.md`, `docs/ui-nuova-giro3-discover.md` ("Cosa manca": togliere ciò che è fatto)

- [ ] **Step 1:** `preview_start` `dayflow-nuova-mock` (scheda propria, chiusa alla fine): Impostazioni → Discover; prova zona, smetti di seguire (prima segui una storia da Discover), mostra fonte, Ricomincia da zero, Rigenera, modello, ✎ argomento, crea da frase. Console senza errori. Screenshot all'utente.
- [ ] **Step 2:** Documenti aggiornati (flag `VITE_DEV_TOOLS` / `build:tester`, pagina, funzioni nuove).
