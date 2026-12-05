# Flow sulle giornate · Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Flow (new UI, `#/flow`) captures events/tasks/habits from chat with Annulla, proposes and lightens the day with checkable rows, gives a weekly recap, keeps old conversations, and runs full screen.

**Architecture:** New `mode: 'flow'` in the Edge Function `generate-feed`, reusing the Coach loop. The day tools write nothing: they return actions. The client applies them with the existing data-layer functions (`data.js`, `pianifica-data.js`), so they go through the same sync queue as a user tap, and Annulla is a local inverse operation. Pure logic lives in a new `app/src/lib/flow-actions.js`; `flow-data.js` handles transport, conversations and recovery; `Flow.svelte` renders the cards.

**Tech Stack:** Svelte 5 + Vite (`app/`), Node `node:test`, Supabase Edge Function (Deno, TypeScript), Gemini function calling, Postgres migration.

**Spec:** `docs/superpowers/specs/2026-12-05-flow-giornate-design.md` (approved 5 Dec 2026, including Claude's choices 1–8 and the user's answers to the open questions).

## Global Constraints

- Phase 1 only. Voice is a separate plan; the request just leaves room for an `audio` field (server ignores it).
- **No commit, no push** until the user says so. Every task ends with "tests green", never with a commit.
- `mode: 'coach'` must behave exactly as today (the old app still uses it).
- The server **never writes `days`**. Workout tools stay server-side, except the workout move, which in `mode: 'flow'` is a client action.
- Every visible string goes through `t()`; new keys go in `app/src/i18n/it-flow.js`.
- **No toast in Flow.** Errors appear inline under the field. "Annullato" / "Già cambiato, non annullo" appear on the card, in place of its buttons.
- No subtitle under "Flow". The tab bar is hidden on `#/flow`. Back works with a swipe from the left edge, or with the back button.
- At most **3 new tasks** per proposal. At most **7 tasks** per day (`MAX_TASKS` in `pianifica-data.js`). Habit skip applies to weekly habits only.
- Never invent a time: an event without a time is `tuttoIlGiorno: true`.
- Allenamenti off (`isOn('allenamenti')` false): the client sends `allenamenti: false`. The server then offers no workout tools and no `allenamento_sposta`.
- Conversations need a new migration. The app message names it "SQL 09" (old numbering, after 08).
- Never import `js/coach.js`, `discover-*.js` or `app.js` into `app/`.
- Tests: `cd app && npm test` (all green before and after each task).
- Build check: `cd app && npx vite build --outDir "C:/Users/andre/AppData/Local/Temp/claude/2a8a2bc43da00d12/b0c3f8fb-6d82-429b-9f01-ee2289aae0c1/scratchpad/bld" --emptyOutDir`. Expected: no error and no "unused" warnings. Never build into `app/dist`.

## Review Focus

1. **Reply that never arrives** (app closed or timeout after the server saved): on the next history load, on the same device, the actions are applied once and only once. Test in Task 5: `recovers pending actions once`.
2. **Annulla after the user edited the same thing**, e.g. a task ticked within the 5 s, or an event moved: Annulla does nothing and reports `changed`. Tests in Task 3: `undo is a no-op when the task was edited`, `undo is a no-op when the event changed`.
3. **Proposal applied the next day, or after a newer reply:** "Applica" is not offered. Test in Task 4: `proposal is stale when not the latest or another day`.
4. **Habit id unknown, or a habit deleted between reply and apply:** the action fails with reason `habit` and the card says "Non fatto". Test in Task 3: `unknown habit fails`.
5. **SQL 09 missing:** sending still works (no conversation filter); "+" shows the inline notice "serve lo SQL 09" and deletes nothing. Test in Task 5: `new conversation without column`.

---

### Task 1: Conversations migration + mock

**Files:**
- Create: `supabase/migrations/20261203000008_flow_conversazioni.sql`
- Modify: `_mock-supabase.js` (column `conversazione` in `coach_messages`; `window.__mockNoConv = true` simulates the missing column with error `42703` "column coach_messages.conversazione does not exist")

**Interfaces:**
- Produces: `coach_messages.conversazione uuid null` + index `coach_messages_user_conv_created (user_id, conversazione, created_at desc)`. Existing rows stay `null` (= the old conversation).

- [ ] **Step 1:** Write the migration: `alter table … add column if not exists`, `create index if not exists`, plus a final check `select` returning `colonna = 1`. Re-runnable; nothing else changes.
- [ ] **Step 2:** Mock: `.eq('conversazione', v)` / `.is('conversazione', null)` filter, insert stores the field. With `__mockNoConv`, any select/insert/filter naming `conversazione` returns the 42703 error above.
- [ ] **Step 3:** Run `cd app && npm test`. Expected: all pass (no test depends on this yet).

### Task 2: Day context and week stats (pure, read-only)

**Files:**
- Create: `app/src/lib/flow-actions.js` (API documented at the top, like `flow-data.js`)
- Test: `app/test/flow-actions.test.js` (imports `./setup.js` first, like `flow-data.test.js`)

**Interfaces:**
- Consumes: `getS()` and `dayView(ds)` from `data.js`; `calcPct` from `@legacy/state.js`; `offsetDate`/`todayStr` from `@legacy/utils.js`; `workoutView(ds, today)` from `pianifica-data.js`.
- Produces:
  - `buildFlowContext(today: string, { allenamenti: boolean }) → { oggi, allenamenti, abitudini, giorni, settimana }`:
    - `abitudini: [{ id, nome, freq: 'giornaliera'|'settimanale', obiettivo? }]`;
    - `giorni: [{ data, impegni: [{ id, titolo, tipo, ora|null, durata, tutto, fatto }], compiti: [{ t, fatto }], abitudini: { [id]: 'fatta'|'saltata' }, allenamento?: { stato: 'scheda'|'riposo'|'spostato'|'in_corso'|'fatto', nome } }]`, covering today−1 … today+7, only days with content (today always included);
    - `settimana: [{ data, pct, fatte, totali }]`, covering today−7 … today−1, `pct` from `calcPct` (`null` = day never opened);
    - titles and texts cut to 80 chars; `allenamento` omitted when `allenamenti` is false.
  - `weekStats(today: string, { allenamenti }) → [{ n: string, l: string /* i18n key */ }]`: average % of the opened days, habits done/total, tasks done/total, and workouts finished (only when on). Used by `WeekCard`.

- [ ] **Step 1: Write failing tests.**
  - `context covers yesterday to +7 and skips empty days`: seed days −2, −1, +3, +9 → `giorni` dates = [−1, today, +3].
  - `context cuts long texts`: an 200-char title → length 80.
  - `context omits workouts when off`.
  - `context size stays small`: 7 habits, 7 tasks/day, 5 events/day on all 9 days → `JSON.stringify(ctx).length < 12000`.
  - `week stats skip unopened days`: pct 50 and 100 on two days, others never opened → first stat `n === '75%'`.
- [ ] **Step 2:** Run `cd app && npm test`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `buildFlowContext` and `weekStats`. Add their i18n keys (`flow.week.pct`, `flow.week.habits`, `flow.week.tasks`, `flow.week.workouts`).
- [ ] **Step 4:** Run `cd app && npm test`. Expected: PASS.

### Task 3: Immediate actions — normalize, apply, undo

**Files:**
- Modify: `app/src/lib/flow-actions.js`
- Test: `app/test/flow-actions.test.js`

**Interfaces:**
- Consumes: `saveEvento`, `deleteEvento`, `toggleHabit`, `toggleHabitSkip`, `setTaskText`, `toggleTask`, `getS` (`data.js`); `carryIn`, `removeTask`, `setTask`, `MAX_TASKS`, `moveWorkout`, `undoMoveWorkout` (`pianifica-data.js`).
- Produces: action shapes, as the server sends them (Task 6) and as they are stored in `coach_messages.azioni`.
  - `{ tipo: 'impegno', id, data, titolo, ora: 'HH:MM'|null, durata: number, tuttoIlGiorno: bool, tipoEvento: 'impegno'|'scadenza' }`
  - `{ tipo: 'compito', id, data, testo }`
  - `{ tipo: 'abitudine', id, data, abitudine_id, nome, stato: 'fatta'|'saltata' }`
  - `{ tipo: 'allenamento_sposta', id, da, a, titolo }`
  - `{ tipo: 'proposta_giornata', id, data, titolo, righe: Riga[] }` (Task 4)
  - `{ tipo: 'settimana', id, consiglio }`
  - Functions:
    - `normalizeFlowAction(a) → action|null`: unknown type → `null`; the old Coach types pass through unchanged, using `normalizeAction` from `@legacy/coach-data.js`.
    - `normalizeFlowActions(list) → action[]`.
    - `isImmediate(a) → bool`: true for `impegno`, `compito`, `abitudine`, `allenamento_sposta`.
    - `applyAction(a) → { ok: true, undo: UndoRec } | { ok: false, reason: 'habit'|'full'|'date'|'workout'|'bad' }`.
    - `undoAction(rec: UndoRec) → { ok: true } | { ok: false, reason: 'changed' }`.
  - `UndoRec` = `{ kind, ds, … what was written }`; the implementer picks the shape.

Undo rules (spec, choice 8). Annulla acts only if the thing is still as Flow left it:
- event: still present, with the same `titolo`/`ora`/`durata`/`tuttoIlGiorno`;
- task: same text at the same index, and not ticked;
- habit: still in the state Flow wrote;
- workout move: `undoMoveWorkout(da)` returns true.

A task undo removes the task: `removeTask` for index ≥ 3, `setTask(ds, i, '')` below that.

- [ ] **Step 1: Write failing tests.**
  - `applies an event without time as all-day`: `{ tipo:'impegno', ora:null }` → the day has an event with `tuttoIlGiorno === true`.
  - `applies a task into the first empty slot`.
  - `task on a full day fails`: 7 tasks already → `{ ok:false, reason:'full' }`.
  - `unknown habit fails`: `reason: 'habit'`.
  - `skip only weekly habits`: skip on a daily habit → `reason: 'habit'`.
  - `undo removes exactly what was added`: two tasks before, apply, undo → same `compiti` as before.
  - `undo is a no-op when the task was edited`: apply, `toggleTask` on it, undo → `reason: 'changed'`, task still there.
  - `undo is a no-op when the event changed`: apply, `saveEvento` with another `ora`, undo → `reason: 'changed'`.
  - `normalize drops unknown types and keeps coach types`.
- [ ] **Step 2:** Run `cd app && npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Validate dates with `/^\d{4}-\d{2}-\d{2}$/`, else `reason: 'date'`. Titles longer than 120 chars are cut.
- [ ] **Step 4:** Run `cd app && npm test`. Expected: PASS.

### Task 4: Day proposal — rows, staleness, apply set, undo set

**Files:**
- Modify: `app/src/lib/flow-actions.js`
- Test: `app/test/flow-actions.test.js`

**Interfaces:**
- Consumes: Task 3 apply helpers; `saveEvento(ds, ev, fromDs)` to move an event.
- Produces:
  - `Riga` is one of:
    - `{ op: 'compito_aggiungi', data, testo }`
    - `{ op: 'compito_sposta', da, a, testo }` (moves the task with that text from `da` to `a`; matched by trimmed text, case-insensitive)
    - `{ op: 'abitudine_salta', data, abitudine_id, nome }`
    - `{ op: 'impegno_sposta', evento_id, da, a, ora: 'HH:MM'|null }`
    - `{ op: 'allenamento_sposta', da, a, titolo }`
  - `rowLabel(r) → { key, params }` (i18n key for the row's text, e.g. `flow.row.move`).
  - `checkRow(r) → { ok, reason? }`: re-checks a row against current data (task still there and not done, habit weekly and not done, event still there, workout `moveTargets(da)` has `a` with `ok`).
  - `applyRows(rows: Riga[]) → { results: [{ ok, reason? }], undo: UndoRec[] }`: rows that fail `checkRow` are skipped with their reason.
  - `undoRows(undo: UndoRec[]) → { ok: bool, changed: number }`: undoes in reverse order; rows that changed in the meantime are left alone and counted.
  - `isProposalLive(msg, msgs, today) → bool`: true only when `msg` is the latest `coach` message in `msgs` **and** its `created_at` falls on `today` (local day).

- [ ] **Step 1: Write failing tests.**
  - `moves a task to tomorrow`: the task disappears from today and appears tomorrow.
  - `skips rows no longer valid and says why`: the task is ticked before apply → `results[0]` is `{ ok:false, reason:'done' }`.
  - `undo set restores both days`.
  - `proposal is stale when not the latest or another day`: three cases, two give false, one gives true.
  - `server limit mirrored`: 4 `compito_aggiungi` rows → only the first 3 are applied, the 4th gets `reason: 'limit'`.
- [ ] **Step 2:** Run `cd app && npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `cd app && npm test`. Expected: PASS.

### Task 5: flow-data — `mode: 'flow'`, conversations, recovery

**Files:**
- Modify: `app/src/lib/flow-data.js` (API header updated)
- Test: `app/test/flow-data.test.js`

**Interfaces:**
- Consumes:
  - `buildFlowContext`, `normalizeFlowActions`, `isImmediate`, `applyAction` from Task 2–3;
  - the fake Supabase in `app/test/setup.js`, extended for `conversazione` and for the 42703 error when `globalThis.__noConv` is set.
- Produces:
  - Store `flow` gains these fields:
    - `conv: string|null`: active conversation id, `null` = the old one;
    - `convOff: bool`: SQL 09 is missing;
    - `inline: { key, params }|null`: the inline message under the field, which replaces the toasts;
    - `live: { [actionId]: { undo: UndoRec|null, result } }`: in memory only.
  - `sendFlow(text)` posts:
    ```
    { mode: 'flow', text, model?, lang: 'it', oggi, allenamenti, conversazione?, contesto: buildFlowContext(...) }
    ```
    - Before the fetch it writes `localStorage` `dayflow_flow_pending` = `{ uid, conv, text, at }`. It removes it after the success has been handled.
    - Immediate actions from the live reply are applied with `applyAction`. Their result goes into `live`, and their ids go into `dayflow_flow_applied` = `{ uid, ids }` (the last 200).
  - `newConversation() → { ok, error?: 'off'|'busy'|'out' }`:
    - It deletes nothing. It sets `conv = crypto.randomUUID()` and saves it in `localStorage` `dayflow_flow_conv` = `{ uid, id }`.
    - It empties `msgs` on screen.
    - If SQL 09 is missing, it returns `error: 'off'` and sets `inline` to `flow.convOff`.
    - It replaces `clearFlowChat` in the UI. Keep `clearFlowChat` exported, but unused by the UI.
  - `loadHistory(force)`: when `conv` is set, it reads only `.eq('conversazione', conv)`; with `conv` null it reads `.is('conversazione', null)`.
    - If the select fails with 42703, it retries without the filter and sets `convOff: true`.
    - The cache `dayflow_coach_msgs` holds only the active conversation.
  - Recovery, inside `loadHistory` after the merge:
    - It runs only if `dayflow_flow_pending` exists for this uid, is younger than 24 h, and its `text` matches a `utente` message created at or after `at − 60 s` and followed by a `coach` message.
    - It applies that coach message's immediate actions whose id is not in `dayflow_flow_applied`, without undo, then removes the pending marker.
    - Older than 24 h → the marker is removed and nothing is applied.
  - `undoLive(actionId) → 'done'|'changed'|'gone'` and `applyProposal(actionId, rows) → { results }` / `undoProposal(actionId)`: these wrap Task 3–4, keep the state in `live`, and bump the store.
  - Logout or user switch clears `dayflow_flow_pending`, `dayflow_flow_applied` and `dayflow_flow_conv` (as with `dayflow_coach_msgs`).

- [ ] **Step 1: Write failing tests.**
  - `sends mode flow with context and conversation`: asserts the fetch body has `mode:'flow'`, a `contesto.giorni` array and `conversazione`.
  - `applies live immediate actions once`: the reply carries a `compito` → the day has the task; the id is in `dayflow_flow_applied`.
  - `recovers pending actions once`: pending marker plus a history containing the reply → applied once; a second `loadHistory(true)` adds nothing.
  - `stale pending is dropped`: `at` is 25 h ago → nothing applied, marker removed.
  - `new conversation keeps old messages`: after `newConversation()`, `coach_messages` still holds the old rows, and `msgs` is empty.
  - `new conversation without column`: with `__noConv` → `{ ok:false, error:'off' }`, `inline.key === 'flow.convOff'`, no rows deleted.
  - `history of the old conversation`: with `conv` null, the select uses `is('conversazione', null)`.
- [ ] **Step 2:** Run `cd app && npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Keep `wkFlushAll(5000)` before the fetch. Keep `afterActions` for the server-written workout actions.
- [ ] **Step 4:** Run `cd app && npm test`. Expected: PASS. All the existing `flow-data` tests still pass, apart from those that assert `mode: 'coach'`: update them to `'flow'`.

### Task 6: Edge Function `mode: 'flow'`

**Files:**
- Modify: `supabase/functions/generate-feed/index.ts`
- Modify: `_mock-supabase.js` (the fake function `mode: 'flow'`)

**Interfaces:**
- Consumes the request from Task 5. Produces the action shapes from Task 3–4. Each action gets `id: crypto.randomUUID()` on the server.
- Server changes:
  - **Mode wiring:**
    - Add `'flow'` to `MODES`.
    - The hourly limit `MAX_COACH_PER_HOUR` is counted on `kind: 'flow'`.
    - Logged as `kind: 'flow'`.
    - `flowChat(admin, userId, token, body)` sits next to `coachChat`. Extract the shared loop into one function used by both, parameterised by system, tools, tool runner and conversation. `coachChat` must keep exactly today's behaviour and response.
  - **History:**
    - `coachLoadContext(db, conv?)` filters by `conversazione` when `body.conversazione` is a valid UUID, else by `is null`.
    - On error 42703 it retries without the filter.
    - Both rows are inserted with `conversazione` (retry without it on 42703).
  - **System prompt** `FLOW_PROMPT`: Italian; the spec's rules from "regole del prompt" and choice 4:
    - an appointment → `aggiungi_impegno`; something to do → `aggiungi_compito`;
    - no time → all day, and say so;
    - "ho fatto X" with no habit match, or several matches → one short question;
    - a word that sounds wrong → pick the sensible one, or ask;
    - at most 3 new tasks;
    - no guilt;
    - `riepilogo_settimana` only gives the tip.

    Then append, in this order:
    - today's Rome date and weekday;
    - `lang`;
    - the active notes;
    - `CONTESTO (JSON):` + `JSON.stringify(body.contesto)`, cut to 16 000 chars.
  - **Tools:**
    - When `allenamenti !== false`: all `COACH_TOOLS` except `sposta_allenamento`, plus `sposta_allenamento_cliente(da, a)`, which emits an immediate action `allenamento_sposta` and checks only the dates.
    - Always: `aggiungi_impegno`, `aggiungi_compito`, `segna_abitudine`, `proponi_giornata`, `riepilogo_settimana`.
    - Day tools never touch the database. They validate against `body.contesto` and return `{ errore }` to the model on failure:
      - dates `aggiungi_impegno`/`aggiungi_compito` today … +60, `segna_abitudine` today−7 … today;
      - `abitudine_id` must be present in `contesto.abitudini`; a skip needs `freq === 'settimanale'`;
      - day tasks + new ones ≤ 7 when the day is in the context;
      - `ora` matches `^([01]\d|2[0-3]):[0-5]\d$`, else null;
      - `proponi_giornata` keeps ≤ 3 `compito_aggiungi` and ≤ 8 rows.
    - Day actions count against `COACH_MAX_WRITES`.
  - **Fallback text:** `coachFallbackText` gets one line for each new type.
- [ ] **Step 1:** Mock: `mode: 'flow'` echoes the conversation, saves both rows with `conversazione`, and replies according to `window.__mockFlowScenario`:
  - `'impegno'` (an event tomorrow without time);
  - `'compito'`;
  - `'abitudine'` (the first habit of the context);
  - `'proposta'` (2 tasks + 1 move);
  - `'settimana'`;
  - `'sposta'` (`allenamento_sposta` today → tomorrow).

  Default: plain text, no actions.
- [ ] **Step 2:** Implement the server part.
- [ ] **Step 3:** Run `deno check supabase/functions/generate-feed/index.ts` if `deno` is installed. Expected: no errors. If it is not installed, say so and rely on review plus the deploy step below.
- [ ] **Step 4:** Run `cd app && npm test`. Expected: PASS (unchanged).

### Task 7: Flow screen — cards, Annulla, inline messages, full screen

**Files:**
- Modify: `app/src/screens/Flow.svelte`
- Modify: `app/src/App.svelte` (hide `TabBar` on `flow`)
- Modify: `app/src/lib/screen-swipe.js` (on `#/flow`: an edge swipe from the left goes back, see below)
- Modify: `app/src/i18n/it-flow.js`
- Modify: the card components in `app/src/components/flow/` only where a prop is missing

**Interfaces:**
- Consumes: Task 5 store and functions; `weekStats` (Task 2); `isProposalLive`, `rowLabel` (Task 4); `EventCard`, `ActionCard`, `ProposalCard`, `WeekCard`, `CardFoot` (existing props: `undoMs`, `onundo`, `undone`).

Rendering, per action in a `coach` message:
- `impegno` → `EventCard`:
  - `ds = data`, `title = titolo`;
  - `sub` = time, or the "tutto il giorno" key;
  - `undoMs = 5000` only when `live[id]` holds an undo.
- `compito` / `abitudine` → `ActionCard` with a new `kind: 'task'|'habit'` built by an extended `actionCard()`; `href` = `#/oggi`.
- `allenamento_sposta` → the existing `move` card.
- `proposta_giornata` → `ProposalCard`:
  - `items` from `rowLabel`;
  - "Applica (n)" only when `isProposalLive`, else read-only;
  - `onapply` → `applyProposal`; `onundo` → `undoProposal`;
  - skipped rows show their reason.
- `settimana` → `WeekCard` with `stats = weekStats(today)` and `tip = consiglio`.

Card outcomes:
- Annulla result `'changed'` → the card foot says `flow.card.alreadyChanged` ("Già cambiato, non annullo"); `'done'` → `flow.card.undone` ("Annullato").
- A failed immediate action → `flow.card.notDone` + reason key.
- Cards loaded from history (no `live` entry) → no Annulla.

Screen:
- Remove every `toast(...)` call and the `toast` import.
- `tooLong`, the `newConversation` errors and the `inline` message render as a `<p class="inline" role="status">` above the composer.
- "+" → `newConversation()` with no confirmation dialog: nothing is deleted.
- Remove `<small>{t('flow.sub')}</small>` and the `flow.sub` key.
- Full screen: `App.svelte` does not render `TabBar` when `$route === 'flow'`; Flow's log bottom padding no longer adds `--tabbar-h`.
- Back: the existing back link, plus a swipe that starts within 30 px of the left edge (`EDGE`). It follows the finger and commits past 35 % or on a flick, the same constants as `screen-swipe.js`. It goes to `history.back()` when the previous entry is in the app, else to `#/oggi`. Add this as a `flow` case in `screen-swipe.js`, reusing its gesture code; the carousel neighbours don't apply to `flow`.

- [ ] **Step 1:** Implement the screen.
- [ ] **Step 2:** Run `cd app && npm test` (`i18n.test.js` checks the keys). Expected: PASS.
- [ ] **Step 3:** Run the build check from Global Constraints. Expected: no errors or "unused" warnings.
- [ ] **Step 4:** Browser check on the mock (`dayflow-nuova-mock`, port 5174, in a tab of your own, closed afterwards). For each `__mockFlowScenario`:
  - the card appears;
  - Annulla within 5 s restores the data (check Oggi / Calendario);
  - ticking the task before Annulla gives "Già cambiato, non annullo";
  - the proposal applies only the ticked rows;
  - reloading the page shows the cards without Annulla, and "Applica" is gone on an old proposal;
  - "+" leaves the old messages in the mock table;
  - with `__mockNoConv` → the inline notice appears;
  - no tab bar on `#/flow`, and the edge swipe goes back.

  Take one screenshot as proof.

### Task 8: Docs and deploy notes

**Files:**
- Modify: `CLAUDE.md`. In the `supabase/` paragraph: `mode: 'flow'`, migration 8, the `index.ts` deploy still by hand. In the "New UI → Flow" part: `flow-actions.js`, conversations, recovery keys, no toast, full screen.
- Modify: `docs/ui-nuova-giro4-flow.md` (the "Domande aperte" section → answered)
- Modify: `supabase/SETUP.md` (SQL 09 = migration `20261203000008_flow_conversazioni.sql`)

- [ ] **Step 1:** Write the docs.
- [ ] **Step 2:** Tell the user what they must do by hand:
  - run the migration in the Supabase SQL Editor;
  - paste `index.ts` into the dashboard;

  plus a short test list for the iPhone. No commit or push until the user says.
