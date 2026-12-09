# Discover nel cloud: configurazione dalla Dashboard Supabase

Tutto si fa da browser su https://supabase.com/dashboard, progetto `iqlxjazrshqzqrltkjoz`. Ci vogliono circa 15 minuti. I file da incollare sono in questa cartella (`supabase/`).

Gli SQL sono in `migrations/` (nell'ordine del nome) tranne `sql/03-feed-test.sql`, che è solo una prova manuale. I passi qui sotto descrivono il primo impianto fatto a mano dal dashboard: da quando il **deploy automatico** è attivo (sezione in fondo), migrazioni nuove e funzione si pubblicano da sole a ogni push su `main`.

Cosa si ottiene: ogni mattina alle 6:00 (ora di Roma) una funzione nel cloud chiede a Gemini, con la ricerca Google, circa 40 notizie vere sui tuoi argomenti e le salva nella tabella `feed_items`. L'app non le legge ancora: il collegamento è la fase 3. Nel frattempo Discover continua a funzionare come oggi.

---

## 1. Tabelle e segreto del cron

1. Menu a sinistra → **SQL Editor** → **New query**.
2. Incolla tutto `migrations/20261203000001_feed_schema.sql` → **Run**.
3. Leggi il segreto del cron con questa query, da eseguire da sola, e **copia** la stringa lunga: serve al passo 3. Si può rieseguire quando serve:
   `select decrypted_secret from vault.decrypted_secrets where name = 'feed_cron_secret';`

Se compare l'avviso "creates a table without enabling Row Level Security", scegli l'opzione che attiva RLS: lo script lo attiva comunque.

Controllo, da eseguire da solo. Il risultato atteso è `2 | feed_events:true, feed_items:true, feed_runs:true | 5 | 1`:

```sql
select
  (select count(*) from information_schema.columns where table_schema='public' and table_name='profiles' and column_name in ('feed_topics','feed_settings')) as colonne_profilo,
  (select string_agg(tablename || ':' || rowsecurity, ', ') from pg_tables where schemaname='public' and tablename like 'feed_%') as tabelle_rls,
  (select count(*) from pg_policies where schemaname='public' and tablename like 'feed_%') as policy,
  (select count(*) from vault.secrets where name='feed_cron_secret') as segreto;
```

Se manca qualcosa, lo script si è fermato a metà: riesegui le sezioni mancanti una alla volta. Si possono ripetere senza problemi.

Crea:
- le colonne `feed_topics` e `feed_settings` su `profiles`;
- la tabella `feed_items` (notizie);
- la tabella `feed_events` (registro delle interazioni);
- la tabella `feed_runs` (log di ogni generazione);
- il segreto del cron nel Vault.

Tutte le tabelle sono protette da RLS: ognuno vede solo le proprie righe.

## 2. Estensioni per il cron

1. Menu → **Database** → **Extensions**.
2. Cerca **pg_cron** → attivala (schema proposto: lascia quello di default).
3. Cerca **pg_net** → attivala.

(In alcune versioni della dashboard pg_cron si attiva da **Integrations → Cron → Enable**: è la stessa cosa.)

## 3. Segreti della funzione

Menu → **Edge Functions** → **Secrets** (se non lo trovi: **Project Settings → Edge Functions**). Aggiungi:

| Nome | Valore |
|---|---|
| `GEMINI_API_KEY` | la tua chiave Gemini (la stessa dell'app va bene: la quota è condivisa) |
| `FEED_CRON_SECRET` | la stringa copiata al passo 1 |
| `GEMINI_MODEL` | *(facoltativo)* ad esempio `gemini-2.5-flash`, che è il default |

`SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` ci sono già: non vanno aggiunti.

## 4. La funzione `generate-feed`

1. Menu → **Edge Functions** → **Deploy a new function** → **Via Editor**.
2. Nome: **`generate-feed`**, esattamente così (il cron chiama questo indirizzo).
3. Cancella il codice di esempio e incolla tutto `functions/generate-feed/index.ts`.
4. **Deploy**.
5. Nei dettagli della funzione (**Details** / **Settings**) **disattiva Verify JWT** (o "Enforce JWT verification") e salva. Il gateway rifiuta la chiave anon del cron con `UNAUTHORIZED_INVALID_JWT_FORMAT`. I controlli li fa la funzione stessa: il segreto del cron, oppure il login dell'utente verificato con `auth.getUser`.

Per aggiornarla in futuro: apri la funzione → scheda **Code** → incolla la nuova versione → **Deploy**. Va rifatto a ogni modifica di `index.ts`.

## 5. Il cron delle 6:00

SQL Editor → nuova query → incolla `migrations/20261203000002_feed_cron.sql` → **Run**. L'ultima riga del risultato deve mostrare il job `dayflow-feed-morning` con `active = true`.

Il job parte alle 4:00 e alle 5:00 UTC e la funzione lavora solo quando a Roma sono le 6, così l'ora legale è gestita da sola.

## 6. Prova manuale

Apri `sql/03-feed-test.sql` ed esegui **una query alla volta**: selezionala nell'editor e premi Run.

- **A. Argomenti.** Se `feed_topics` è vuoto (`NULL`), apri DayFlow → Discover → Argomenti e cambia qualcosa (aggiungine uno e toglilo): l'app li copia su Supabase. Senza argomenti salvati, il cron salta l'utente.
- **B. Avvio.** Lancia subito una generazione, ignorando l'orario.
- **C. Risposta.** Deve esserci `status_code = 202` e `{"started":true}`.
  - `401` `UNAUTHORIZED_INVALID_JWT_FORMAT`: Verify JWT è ancora attivo, disattivalo (passo 4.5).
  - `403`: `FEED_CRON_SECRET` non corrisponde al segreto del Vault.
  - `500`: manca `GEMINI_API_KEY`.
- **D. Esito, dopo 1-2 minuti.** `ok = true` e `inserted` > 0. In `detail` trovi modello, ricerche fatte, token ed eventuali errori per argomento.
- **E. Le notizie.** Controlla che titoli, fonti e link siano veri e sensati.

I log dettagliati sono in **Edge Functions → generate-feed → Logs**.

**Mandami in chat il risultato di D ed E.** Una foto o un copia-incolla di qualche riga basta.

## 7. Fase 4: storie seguite, profilo dei gusti, preferenze

1. SQL Editor → nuova query → incolla tutto `migrations/20261203000003_feed_phase4.sql` → **Run** (se compare l'avviso RLS, scegli l'opzione che lo attiva). Si può rieseguire. L'ultima query deve restituire `follow_id = 1` e `policy = 4`.
   Crea la colonna `feed_items.follow_id` e la tabella `feed_follows` (storie seguite, scadono dopo 14 giorni).
2. Ripubblica la funzione: **Edge Functions** → `generate-feed` → scheda **Code** → incolla tutto il nuovo `functions/generate-feed/index.ts` → **Deploy**. Verify JWT resta disattivato.

Cosa fa in più la funzione:
- **Ogni mattina, per ogni utente**, in quest'ordine:
  1. rigenera il **profilo dei gusti** se non l'hai modificato a mano e ha più di 7 giorni (servono almeno 5 segnali negli ultimi 30 giorni: aperture, chat, salvate, condivise, 👍, "di più", 👎, "meno così"); gli errori qui non fermano il resto;
  2. genera le notizie come prima, tenendo conto di livello per argomento, sotto-argomenti "di più"/"di meno", fonti bloccate e profilo;
  3. controlla al massimo 6 **storie seguite** (le meno recenti per prime): per ognuna cerca novità dall'ultimo controllo, al massimo 2 notizie, che finiscono in `feed_items` con `follow_id` (nell'app: badge "Aggiornamento").
- **Nuovo mode `profile`** dall'app (JWT dell'utente, massimo 6 all'ora): rigenera subito il profilo. Risposta `200 { profile, profileAt }`, oppure `422 { error: 'dayflow-few-signals', signals }` se i segnali sono meno di 5.
- Il profilo, la data (`profileAt`), `profileManual` e le preferenze (`prefs`: `moreSub`, `lessSub`, `blockedSources`) stanno in `profiles.feed_settings`.

Nuovi `kind` in `feed_runs`: `follows` (controllo storie seguite; `detail.follows` ha le notizie trovate per ogni storia) e `profile` (`ok = false` con `detail.error = 'dayflow-few-signals'` se i segnali non bastano). Controllo:

```sql
select started_at, kind, ok, inserted, detail from public.feed_runs
where kind in ('follows', 'profile') order by started_at desc limit 20;
```

---

## 8. Voce del cloud per "Ascolta" (Google Cloud Text-to-Speech)

"Ascolta" legge gli approfondimenti con le voci italiane **Chirp 3 HD** di Google, generate dalla funzione (la chiave resta nei segreti Supabase). Senza questa configurazione l'app usa la voce del dispositivo come prima.

1. **Google Cloud Console** → scegli (o crea) un progetto con la **fatturazione attiva** (serve anche per la parte gratuita) → **API e servizi** → **Libreria** → cerca **Cloud Text-to-Speech API** → **Abilita**.
2. **API e servizi** → **Credenziali** → **Crea credenziali** → **Chiave API**. Poi **Modifica chiave** → **Restrizioni API** → **Limita chiave** → seleziona solo **Cloud Text-to-Speech API** → **Salva**. Non servono restrizioni per sito web: la chiave la usa solo la funzione.
3. **Supabase** → **Edge Functions** → **Secrets** → aggiungi `GOOGLE_TTS_KEY` = la chiave del passo 2.
   Se nei log (`feed_runs`, kind `tts`) compare *"API keys are not supported by this API. Expected OAuth2 access token"*, usa un service account (preferito, ha la precedenza sulla chiave): Google Cloud → **IAM e amministrazione** → **Service account** → **Crea** (nessun ruolo necessario) → apri il service account → **Chiavi** → **Aggiungi chiave** → **JSON** → scarica il file e incolla **tutto il contenuto** nel segreto `GOOGLE_TTS_SA`. Poi ripubblica la funzione. Facoltativo: `TTS_MONTH_CAP` (default `900000`) per cambiare il tetto mensile di caratteri.
4. Ripubblica la funzione: **Edge Functions** → `generate-feed` → **Code** → incolla il nuovo `functions/generate-feed/index.ts` → **Deploy** (Verify JWT resta disattivato).
5. Nell'app: **Impostazioni** → **Discover** → "Voce di Ascolta" deve mostrare "Google Cloud · consigliata" con l'elenco delle voci; "▶ Prova" legge una frase.

Come funziona:
- **Mode `tts`** (JWT dell'utente): `{ mode: 'tts', text, voice? }` → `200 { audio, chars, voice }` (`audio` = MP3 in base64). Testo massimo 1500 caratteri (l'app divide l'articolo in pezzi); `voice` deve essere `it-IT-…` (default `it-IT-Chirp3-HD-Aoede`). Errori: `503 dayflow-tts-off` (mancano `GOOGLE_TTS_SA` e `GOOGLE_TTS_KEY`), `429 dayflow-tts-quota` (tetto del mese raggiunto), `429 dayflow-rate` (più di 400 pezzi in un'ora per utente), `400` testo/voce non validi, `502` errore di Google. In tutti questi casi l'app passa alla voce del dispositivo.
- **Mode `tts-voices`**: `{ voices: [{ name, gender }], monthChars, cap, defaultVoice }`, voci italiane Chirp 3 HD (elenco tenuto in memoria 24 ore). Non ha limite orario e non scrive in `feed_runs`.
- **Tetto mensile**: la quota gratuita di Google è di 1.000.000 di caratteri al mese per tutto il progetto (oltre: 30 $ per milione). La funzione somma i caratteri di tutti gli utenti dal primo del mese (UTC) e si ferma a `TTS_MONTH_CAP` (900.000), con un margine per le righe registrate in ritardo.
- Ogni chiamata è registrata in `feed_runs` con `kind = 'tts'`, `inserted` = caratteri sintetizzati (0 se fallita) e `detail.voice`.

Consumo del mese:

```sql
select sum(inserted) from public.feed_runs where kind = 'tts' and started_at >= date_trunc('month', now());
```

(`date_trunc` usa il fuso del database, di solito UTC come la funzione.) Attenzione: il cron cancella le righe di `feed_runs` più vecchie di 60 giorni, quindi lo storico del consumo dura due mesi.

---

## 9. Allenamenti e Coach

1. **Allenamenti** (fase 1): SQL Editor → nuova query → incolla tutto `migrations/20261203000004_allenamenti.sql` → **Run**. Si può rieseguire. L'ultima query deve restituire `tabelle = 3`, `policy = 12`, `trigger = 2`, `funzione = 1`.
2. **Coach** (fase 2, dopo il passo 1): SQL Editor → nuova query → incolla tutto `migrations/20261203000005_coach.sql` → **Run** (se compare l'avviso RLS, scegli l'opzione che lo attiva). Si può rieseguire. L'ultima query deve restituire `tabelle = 2`, `policy = 7`, `trigger = 1`.
   Crea `coach_notes` (memoria del Coach: note per ambito `allenamento` / `nutrizione` / `generale`, archiviabili) e `coach_messages` (cronologia della chat, con le azioni del Coach in `azioni`). RLS: ognuno vede e scrive solo le proprie righe, anche quando scrive la funzione (usa il JWT dell'utente).
3. **Coach con più poteri + cardio previsto** (v39, dopo i passi 1-2): SQL Editor → nuova query → incolla tutto `migrations/20261203000006_coach_poteri.sql` → **Run**. Si può rieseguire. L'ultima query deve restituire `colonna_stato = 1`, `check_stato = 1`, `fonte_coach = 1`.
   Aggiunge a `cardio_logs` la colonna `stato` (`'fatto'` di default, oppure `'previsto'` per il cardio pianificato) e permette `fonte = 'coach'`. Niente nuove tabelle o policy. Senza questo passo l'app funziona, ma il cardio previsto resta solo sul telefono (Impostazioni → Allenamenti lo segnala) e gli strumenti cardio del Coach rispondono «serve lo SQL 07».
4. **Spostare un allenamento** (v40, dopo il passo 1): SQL Editor → nuova query → incolla tutto `migrations/20261203000007_sposta_allenamenti.sql` → **Run**. Si può rieseguire. L'ultima query deve restituire `colonne = 2`, `check_spostata = 1`.
   Aggiunge a `workout_sessions` le colonne `spostata_a` (sul giorno di partenza) e `spostata_da` (sul giorno di arrivo), con un check che non siano uguali a `data`. Niente nuove tabelle o policy. Senza questo passo l'app funziona, ma gli allenamenti spostati restano solo sul telefono (pallino e Impostazioni → Allenamenti dicono «serve lo SQL 08») e lo strumento `sposta_allenamento` del Coach risponde «serve lo SQL 08». Eliminare una sessione non richiede SQL nuovo (la policy di delete c'è già da 05).
5. **Flow sulle giornate** (nuova UI, dic 2026, dopo il passo 2): SQL Editor → nuova query → incolla tutto `migrations/20261203000008_flow_conversazioni.sql` → **Run**. Si può rieseguire. L'ultima query deve restituire `colonna = 1`, `indice = 1`.
   È lo «SQL 09» dei messaggi dell'app. Aggiunge a `coach_messages` la colonna `conversazione` (uuid, null = la conversazione di prima, anche quella della vecchia app) e un indice. Niente nuove tabelle o policy. Senza questo passo Flow funziona, ma il "+" non apre una conversazione nuova: mostra «serve lo SQL 09» e si continua quella di sempre.
6. **Pulizia delle conversazioni di Flow** (SQL 10, dopo il passo 5): `migrations/20261203000009_flow_pulizia.sql`, applicata dal deploy automatico (a mano: SQL Editor → incolla → **Run**; rieseguibile; l'ultima query deve restituire `funzione = 1`, `job = 1`). Ogni notte alle 3:30 UTC cancella le conversazioni ferme da più di 30 giorni, tranne la più recente di ogni utente. Fermarla: `select cron.unschedule('dayflow-flow-pulizia');`
7. **Feedback e dati d'uso dei tester** (SQL 11): `migrations/20261203000010_feedback.sql`, applicata dal deploy automatico (a mano: SQL Editor → incolla → **Run**; rieseguibile; l'ultima query deve restituire `feedback = 1`, `usage = 1`, `policy = 2`). L'app può solo inserire: feedback e check-in si leggono in Table Editor → `feedback`, la retention in `usage_events` (per esempio `select user_id, count(distinct at::date) from usage_events where evento = 'apertura' group by 1`).
8. Ripubblica le funzioni: dal 9 dic 2026 sono tre (`generate-feed`, `flow` e `account`, che elimina l'account dall'app) e importano il codice comune di `functions/_shared/`, quindi non si incollano più nel dashboard: le pubblica il workflow `supabase.yml` (sotto), oppure a mano con la CLI `npx supabase functions deploy generate-feed --no-verify-jwt --use-api` , `npx supabase functions deploy flow --no-verify-jwt --use-api` e `npx supabase functions deploy account --no-verify-jwt --use-api`. Verify JWT resta disattivato su tutte. I segreti (Gemini, TTS, cron) sono del progetto e valgono per tutte; `SUPABASE_ANON_KEY` c'è già in ogni Edge Function: non va aggiunto.

Come funziona la **funzione `flow`** (nuova UI, `functions/flow/index.ts` + `functions/_shared/flow.ts`; fino al 6 dic 2026 era `generate-feed` con `mode: 'flow'`, che ora risponde 410). Stesso limite di 60 messaggi all'ora, contati a parte con `kind: 'flow'`:
- Richiesta `{ text | audio, model?, lang, oggi, allenamenti, conversazione?, contesto }`: `contesto` = la giornata vista dall'app (abitudini, compiti e impegni per giorno, al massimo 16 000 caratteri, nella systemInstruction); `allenamenti: false` toglie gli strumenti del Coach.
- Stesso ciclo del Coach, con in più `aggiungi_impegno`, `aggiungi_compito`, `segna_abitudine`, `proponi_giornata`, `riepilogo_settimana` e, con gli allenamenti, `sposta_allenamento_cliente` al posto di `sposta_allenamento`. Questi strumenti **non scrivono nel database**: controllano i dati sul contesto e diventano azioni (`impegno`, `compito`, `abitudine`, `allenamento_sposta`, `proposta_giornata`, `settimana`, ognuna con un id) che applica l'app, con "Annulla" per 5 secondi.
- Le due righe di `coach_messages` portano `conversazione` quando c'è (SQL 09); senza la colonna si salvano senza.

Come funziona il **mode `coach`** (JWT dell'utente, massimo 60 messaggi all'ora):
- Richiesta `{ mode: 'coach', text, model? }`: `text` da 1 a 2000 caratteri; `model` facoltativo (altrimenti `GEMINI_MODEL` o `gemini-2.5-flash`), con lo stesso sostituto automatico se è ritirato.
- La funzione legge le ultime 30 battute di `coach_messages` e le note attive di `coach_notes`, poi chiama Gemini con gli strumenti `storico_allenamenti`, `schede`, `cardio`, `proponi_scheda` (scheda validata come nell'app e inserita in `workout_plans` con `stato = 'proposta'`, `fonte = 'coach'`, al massimo 3 per messaggio), `leggi_note`, `salva_nota`, `aggiorna_nota`, `archivia_nota` e, dalla v39, `modifica_scheda` (scrive subito; solo schede attive o proposte; una scheda attiva toglie i suoi giorni alle altre attive), `archivia_scheda` ("eliminare" = archiviare), `registra_allenamento` (giorno non futuro, al massimo un anno fa: crea la sessione chiusa o aggiunge esercizi/serie a quella che c'è), `registra_cardio` (svolto) e `pianifica_cardio` (oggi o fino a 120 giorni avanti, `stato = 'previsto'`) e, dalla v40, `sposta_allenamento` (sposta la scheda di oggi o di un giorno futuro a uno dei 7 giorni dopo, una volta sola: due righe in `workout_sessions` come l'app, serve lo SQL 08) ed `elimina_allenamento` (cancella la sessione di un giorno, solo se l'utente l'ha chiesto o confermato; il cardio resta); al massimo 10 scritture per messaggio e 5 giri di strumenti, poi una risposta solo testo. Tutte le letture e scritture usano il **JWT dell'utente** (valgono le RLS); nessuno strumento cancella schede o cardio (solo `elimina_allenamento` cancella una sessione).
- Risposta `200 { testo, azioni, messaggi, model }`: `azioni` = `[{ tipo: 'proposta', id, titolo }` | `{ tipo: 'nota', id, titolo, op: 'salvata' | 'aggiornata' | 'archiviata' }` | `{ tipo: 'scheda', id, titolo, op: 'modificata' | 'archiviata' }` | `{ tipo: 'allenamento', id, data, titolo, op? }` (`op: 'eliminato'` da `elimina_allenamento`) | `{ tipo: 'spostamento', id: '', da, a, titolo }` | `{ tipo: 'cardio', id, data, titolo, op: 'registrato' | 'previsto' }]`, `messaggi` = le due righe salvate in `coach_messages` (utente e coach: `id, ruolo, testo, azioni, created_at`), header `x-dayflow-model` con il modello usato. Se Gemini fallisce non viene salvato nessun messaggio (ma le note/proposte scritte prima dell'errore restano).
- Errori (`{ error: { message } }`): `503 dayflow-coach-off` (manca `migrations/20261203000005_coach.sql`), `429 dayflow-rate` (più di 60 messaggi in un'ora), `401 dayflow-auth`, `400` testo mancante o troppo lungo, `500` se manca `SUPABASE_ANON_KEY`; gli errori di Gemini tornano con il loro status (429, 5xx…).
- Ogni messaggio (anche fallito) è registrato in `feed_runs` con `kind = 'coach'` e `detail` = modello, `rounds`, strumenti chiamati, token (`usage`) ed eventuale errore.

Controllo:

```sql
select started_at, ok, ms, detail->>'model' as model, detail->'rounds' as giri, detail->'tools' as strumenti, detail->>'error' as errore
from public.feed_runs where kind = 'coach' order by started_at desc limit 20;
```

---

## Note

- **Quota Gemini**: ogni generazione fa una chiamata con ricerca per argomento. Al mattino, con 4 argomenti, sono 4 chiamate, più una per ogni storia seguita (massimo 6) e una senza ricerca per il profilo dei gusti (al massimo una a settimana). Le richieste "more" e "profile" dall'app sono al massimo 6 all'ora ciascuna.
- **Pulizia**: le notizie più vecchie di 30 giorni vengono cancellate ogni mattina. Gli eventi in `feed_events` restano, perché tengono una copia di argomento, tipo e tag.
- **Modello ritirato da Google**: la funzione se ne accorge da sola. Se il modello non esiste più, sceglie il più adatto tra quelli disponibili, preferendo i modelli stabili e la stessa famiglia (Flash resta Flash), e continua a lavorare. Lo registra in `feed_runs` come `kind = 'model-fallback'`, con `detail` che dice da quale modello a quale. Anche l'app passa al nuovo modello e mostra un avviso. Per rendere definitivo il cambio, imposta il segreto `GEMINI_MODEL` con il nuovo nome. Controllo rapido:
  `select started_at, detail from public.feed_runs where kind = 'model-fallback' order by started_at desc;`
- **Fermare il cron**: `select cron.unschedule('dayflow-feed-morning');`
- **Rigenerare il segreto del cron**:
  1. `select vault.update_secret((select id from vault.secrets where name = 'feed_cron_secret'), 'NUOVO_VALORE');`
  2. Aggiorna anche `FEED_CRON_SECRET` al passo 3.

---

## Deploy automatico (una tantum)

Da qui in poi le **migrazioni** (`supabase/migrations/`) e la funzione **`generate-feed`** si pubblicano da sole quando arrivano su `main` (workflow `.github/workflows/supabase.yml`): niente più copia-incolla nel dashboard. Il sito (vecchia app + nuova UI in `/nuova/`) si pubblica con `.github/workflows/pages.yml`.

**Attenzione:** le 7 migrazioni attuali sono **già applicate** in produzione (le hai eseguite a mano dal SQL Editor). Supabase però non lo sa: senza il passo 4 il primo `db push` proverebbe a rieseguirle tutte. Il workflow se ne accorge e si ferma senza toccare il database, ma va sistemato una volta sola così:

1. **Token di accesso Supabase.** https://supabase.com/dashboard/account/tokens → **Generate new token** → nome per esempio `github-dayflow` → copia il token (si vede una volta sola).
2. **Password del database.** È quella scelta alla creazione del progetto. Se non la ricordi: Dashboard → **Project Settings** → **Database** → **Reset database password** (l'app non la usa, quindi cambiarla non rompe niente).
3. **Secret su GitHub.** Repository `dayflow` → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**, due volte:
   - `SUPABASE_ACCESS_TOKEN` = il token del passo 1;
   - `SUPABASE_DB_PASSWORD` = la password del passo 2.
4. **Segna le migrazioni come già applicate**, una volta sola, dal computer (PowerShell o terminale nella cartella del progetto, serve Node). Ogni comando può chiedere conferma: rispondi `y`.
   ```
   npx supabase login
   npx supabase link --project-ref iqlxjazrshqzqrltkjoz
   npx supabase migration repair --status applied 20261203000001 20261203000002 20261203000003 20261203000004 20261203000005 20261203000006 20261203000007 --remote
   npx supabase migration list --remote
   ```
   - `login` apre il browser (oppure `npx supabase login --token <token del passo 1>`).
   - `link` chiede la password del database (passo 2); se `migration repair` o `migration list` la richiedono, è la stessa.
   - Nell'elenco finale ogni riga deve avere **la stessa versione sia in "Local" sia in "Remote"**, da `20261203000001` a `20261203000007`. Se una colonna "Remote" è vuota, rifai `migration repair` per quella versione.
   - Comandi scritti per la Supabase CLI 3.x (la stessa che usa il workflow, versione 3.5.0): `--remote` = il progetto collegato con `link`.
5. **GitHub Pages dalle Actions.** Repository → **Settings** → **Pages** → **Build and deployment** → **Source** = **GitHub Actions**. Finché resta "Deploy from a branch" il sito continua a essere pubblicato come prima e il workflow `Pages` fallisce al passo di deploy. Dopo il cambio l'indirizzo della vecchia app resta identico; la nuova UI è in `…/dayflow/nuova/`.
6. **Prova.** Repository → **Actions** → **Supabase** → **Run workflow** (lascia spuntate le due voci). Il job delle migrazioni mostra l'elenco, controlla che le 7 di base risultino applicate e fa `db push` (che non deve trovare niente da applicare); il job della funzione pubblica `generate-feed` con Verify JWT disattivato. Poi **Actions** → **Pages** → **Run workflow**.

Da quel momento:
- **Nuovo SQL** = nuovo file in `supabase/migrations/` con nome `AAAAMMGGhhmmss_descrizione.sql` (successivo all'ultimo). Al push su `main` viene applicato una volta sola. Non modificare le migrazioni già pubblicate: serve sempre un file nuovo.
- **Modifica a `functions/`** (`generate-feed/`, `flow/` o il codice comune `_shared/`) = al push su `main` il workflow controlla i tipi (`deno check`) e ripubblica tutte e due le funzioni. I segreti della funzione (Gemini, TTS, cron) restano quelli del dashboard.
- Se i secret GitHub mancano, i job si fermano subito con un messaggio e non toccano niente.
- Finché questo setup non è fatto, vale ancora il metodo a mano: SQL incollato nel SQL Editor, funzioni pubblicate con la CLI (passo 7 sopra: con `_shared/` non basta più incollare un file nel dashboard).
