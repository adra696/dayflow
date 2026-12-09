# CLAUDE.md

Guidance for Claude Code in this repository. Kept short on purpose: it is loaded in every session. Details live in the reference docs below; read the one you need before touching that area.

## Project

**DayFlow**: ADHD-focused habit tracker and daily planner. Principles: radical simplicity, no guilt, low friction. UI language Italian. Personal use on iPhone (PWA) for now.

**What is live**: the new UI in `app/` (Svelte 5 + Vite, JavaScript). `.github/workflows/pages-beta.yml`, on push to `main` or `ui-nuova`, runs both test suites, builds `app/` and publishes `app/dist` (+ the `dayflow1_0.html` redirect) at the site root (owner version: other accounts see only a link to the tester version once the repo variable `DAYFLOW_OWNER_IDS` is set), the `build:tester` version at `/dayflow/tester/` and the static beta-tester site `sito/` at `/dayflow/sito/`. The old app (root `index.html`, `js/`, `css/`, `sw.js`) is no longer published (last state in branch `vecchia-app`), but `app/` still imports its DOM-free modules, so they are live code.

## Reference docs (read before working on that area)

| Area | Doc |
|---|---|
| New UI: data layer, screens, Flow, Discover, Allenamento, Pianifica, mock, settings, deploy | `docs/riferimento-ui-nuova.md` |
| Backend: Edge Functions `supabase/functions/generate-feed/index.ts` (modes: morning, more, profile, proxy, models, tts, tts-voices, coach), `flow/index.ts` (Flow) and `account/index.ts` (account deletion), shared code in `supabase/functions/_shared/` (`base.ts`, `gemini.ts`, `agent.ts`, `flow.ts`, `schede.js`), migrations, model fallback, deploy workflow, `days.eventi` column | `docs/riferimento-backend.md` (+ manual steps in `supabase/SETUP.md`) |
| Old app: module map, import graph, hooks, `window` bridge, sync/persistence rules, progress formula, Impostazioni, Discover, Calendario, Allenamenti, Coach, design system, old tests | `docs/riferimento-vecchia-app.md` |
| Specs and design notes | `istruzioni.txt` (original spec: skip logic, progress, analytics), `docs/ui-nuova.md`, `docs/ui-nuova-giro*.md`, `docs/allenamenti-design.md`, `docs/superpowers/specs|plans/` |
| Visual references | `spike/` (prototypes; icons chosen blind in `spike/icone-*`) |

When you change behaviour a reference doc describes, update that doc in the same change.

## Run and test

- **New UI** (`cd app`): `npm run dev` (port 5173, launch config `dayflow-nuova`), `npm run dev:mock` (port 5174, `dayflow-nuova-mock`: fake Supabase from the root `_mock-supabase.js`, never in the build; DB in `localStorage` `mock_db`; `window.__mock*` switches listed in the reference docs), `npm test` (`app/test/*.test.js`, `node --import ./test/register.js` + `app/test/setup.js`), `npm run build` → `app/dist` (gitignored), `npm run build:planner` = Allenamenti, Discover and Flow off, `npm run build:tester` = developer options off (`DEV_TOOLS`, `lib/features.js`; the main build keeps them on).
- **Old app / legacy modules**: `npm test` at the root (`node --test test/*.test.js`, Node ≥ 22, only `node:test` + `node:assert/strict`; `test/setup.js` must be the first import). Static serve for the old app: launch config `dayflow-static` (port 8765).
- Known flake: the rest-timer timing test in `app/test/allenamento-data.test.js` (`recupero` 60 vs 59); rerun before investigating.
- Tests describe the current behaviour. A function private only for the tests is exported by adding it to the module's `export { … }` block.

## Map of the new UI (`app/src/`)

- `lib/data.js`: data layer over the legacy modules (API documented at the top). Stores `dataVersion`, `selectedDate`, `session`, `syncState`; actions = mutation + `scheduleSync(ds)` + bump; `dayView(ds)` read-only.
- `lib/features.js`: module switches `allenamenti`, `discover`, `flow` (off → no tab, route rewritten to `#/oggi`, no network calls). Decision 5 Dec 2026: keep building everything, Discover included; switch it off later only if needed.
- Screens in `screens/` (Oggi, Pianifica, Calendario, Flow, Discover, Allenamento, Impostazioni), data modules in `lib/*-data.js`, Flow actions in `lib/flow-actions.js`, router `lib/router.js` (`hashParams()`), screen swipe `lib/screen-swipe.js`, strings in `i18n/`.

## Rules that break easily

**New UI**
- Every visible string goes through `t()` (`app/src/i18n/`).
- Import legacy code only through the Vite alias `@legacy`, never copy it, and only DOM-free modules: `utils`, `state`, `sync`, `eventi`, `allenamenti-data`, `allenamenti-sync`, `coach-data`, `feedrank`. Never `app`, `auth`, `settings`, `oggi`, `plan`, `calendario`, `discover*`, `allenamenti.js`, `-schede.js`, `-timer.js`.
- Read `S` inside a `$derived` that depends on `dataVersion`; change data only through the `data.js` actions (or module data layers), never by writing `S` from a component.
- Optional fields added to habits/days (`emoji`, `icona`, `pianificato`) survive only because the old app uploads those objects whole. Check that before adding a new one.
- Copies that must stay aligned by hand:
  - `parseArticleText` / `articleFromBlocks` / `ttsArticleParts` in `app/src/lib/discover-data.js` ↔ `js/discover-article.js` / `js/discover-tts.js`;
  - move rules: `toolSpostaAllenamento` in `supabase/functions/_shared/agent.ts` ↔ `moveCheck` / `buildMove` in `js/allenamenti-data.js`.
- Plan code (`PLAN_LIMITS`, `normalizePlan`, `validatePlan`, `planForDay`, `lastExercise`, `sessionFromPlan` and their helpers) lives only in `supabase/functions/_shared/schede.js` (plain JS + JSDoc, no imports): `js/allenamenti-data.js` imports and re-exports it, the Edge Functions import it. Change it there.
- Text never below 11px; tap targets at least 44×44.

**Data and sync** (legacy `js/sync.js`, used by both apps; full rules in the old-app doc → Persistence)
- `day.timestamp` is set **only** in `scheduleSync()`; every remote → local merge goes through `adoptRemoteDay()` (remote wins only if strictly newer; a day in `pendingSync` is never overwritten).
- Every async save/load captures `syncEpoch` and stops after an `await` if it changed (logout bumps it). Keep this pattern in new sync code.
- Never upload an empty profile (habits/commitments).

**Backend**
- A new SQL change is a **new migration file** in `supabase/migrations/` (`2026120300000N_<name>.sql`), never an edit to a published one. The app's "serve lo SQL 0N" messages use the old SQL numbers (migration 8 = "SQL 09").
- Deploy: `.github/workflows/supabase.yml` on push to `main` touching `supabase/migrations/**` or `supabase/functions/**` (or a manual run) applies migrations, runs `deno check` and deploys `generate-feed`, `flow` and `account`. Local type check: `cd supabase/functions && DENO_NO_PACKAGE_JSON=1 deno check generate-feed/index.ts flow/index.ts account/index.ts`. The GitHub secrets are set and a run succeeded on 4 Dec 2026; check with `gh run list --workflow supabase.yml`. If it cannot run, functions go in with the CLI (`supabase functions deploy <name> --no-verify-jwt --use-api`; pasting one file in the dashboard no longer works because of `_shared/`) and SQL in the SQL Editor.
- Gateway Verify JWT stays OFF for `generate-feed`, `flow` and `account` (`config.toml`); the function checks the user JWT itself. Client code talks to it with the same headers as `feedFnFetch`.
- Never paste or print Supabase tokens or keys in chat. `SUPA_KEY` in `js/state.js` is the public anon key (RLS-gated), not a secret.

**Old app (only if you edit root `index.html` / `js/` / `css/` / `sw.js`)**
- Every release bumps `CACHE` in `sw.js` (`dayflow-vNN`) and `APP_VERSION` in `js/state.js` to the same value (`test/version.test.js`). New or renamed assets go in `STATIC`.
- A function called from an inline `onclick` must be added to the `Object.assign(window, { … })` bridge at the end of `js/app.js`.
- Upward calls go through the `set*Hooks()` objects registered in `app.js`, never through a new import (no cycles). Shared top-level variables are written only through their setters.
- `css/desktop.css` must stay the last stylesheet. Never hardcode accent or surface colours: use the CSS variables.
- Do not delete `dayflow1_0.html` (redirect kept for the PWA already installed on iPhone).

## Data model (`S`, `localStorage` `dayflow_v3`, Supabase `profiles` + `days`)

```javascript
S = {
  habits: [ { id, nome, frequenza: "giornaliera"|"settimanale", targetSettimanale, ordine, attiva, emoji?, icona? } ],
  days: {
    "YYYY-MM-DD": {
      data, timestamp,
      abitudini: { [habitId]: { completato: boolean, saltato?: boolean } },
      attivitaDelGiorno: { compiti: [str…], altaPriorita: [bool…], completato, pianificato? },
      eventi: [ { id, titolo, tipo: "impegno"|"scadenza", tuttoIlGiorno, ora: "HH:MM", durata, completato } ],
      note: string
    }
  }
}
```

Day % = done / total over: active non-skipped habits, non-empty daily tasks (1 each), recurring commitments of that weekday, and the workout item (0 or 1). `calcPct()` returns `null` for a day never opened. Events do not count. Workouts live in their own tables (`workout_plans`, `workout_sessions`, `cardio_logs`), not in `days`.
