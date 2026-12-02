# Allenamenti + menu schermate + PT Claude — design

Stato: **bozza v2** (1 dic 2026), aggiornata dopo la revisione. Niente codice finché non è approvato.

## Obiettivo

1. Un menu per aprire schermate oltre alle 4 tab (al massimo 2-3 in più).
2. Una schermata **Allenamenti**: ogni giorno vedi la scheda del giorno, segni serie, ripetizioni e carichi, con timer di recupero e cronometro della sessione.
3. Un **Coach** dentro DayFlow, basato su Gemini (già usato da Discover): una chat che legge il tuo storico e salva su Supabase (proposte di schede, note). In futuro anche la nutrizione.

Vincolo: DayFlow si usa **solo da iPhone**, un dispositivo alla volta.

## Fasi

| Fase | Contenuto |
|---|---|
| 1 | Menu schermate + Allenamenti nell'app (schede, sessione, recuperi, storico, cardio a mano, %) + SQL 05 |
| 2 | Schermata **Coach** (chat) + modalità `coach` nella Edge Function con strumenti Gemini + SQL 06 |
| 3 (futuro) | Nutrizione (tabelle nuove + strumenti in più per il Coach), import cardio da Salute con Comando rapido iOS |

---

## 1. Menu schermate

- **Registro** in `js/launcher.js`: `SCREENS = [{ id, label, icon, main }]`. Le 4 tab attuali `main: true`, Allenamenti `main: false`. Schermata futura = una riga qui + il suo modulo. Il launcher non importa `app.js`: `goScreen` gli arriva con un hook (`setLauncherHooks`).
- **Mobile**: maniglia (pillola) **fuori dalla griglia a 4 colonne** di `#nav`, posizionata sul suo bordo alto; area di tocco piccola (56×21 px, al massimo 14 px sopra la nav, per non rubare tap al contenuto); il trascinamento in su parte da **tutta la nav** (`touchstart` su `#nav`, blocco verticale a 6 px, `preventDefault()` solo dopo il blocco; un tap sulle tab resta un tap). Trascinamento in su (segue il dito; rilascio oltre ~30% o flick → apre) oppure tap → pannello dal basso con **una riga di icone**. Chiusura: trascinamento in giù, tap fuori, Esc, scelta di una schermata.
- **Desktop**: niente pannello; sezione "Altro" nella sidebar sotto le 4 principali.
- **Schermate secondarie fuori dal carosello**: `#screen-allenamenti` sta sopra `#screen-area` a tutta altezza (sotto la nav).
  - `goScreen('allenamenti')`: `curScreen = 'allenamenti'`, `lastMainScreen` resta l'ultima tab, il carosello non si muove, nessuna tab evidenziata, puntino sulla maniglia.
  - `goScreen(<tab>)` o uno swipe sul carosello nascondono la secondaria.
  - Il listener `resize` e i re-render dopo i caricamenti remoti (`app.js`, `sync.js`) si limitano alle tab principali; Allenamenti ha il suo ramo, che **non** ridisegna mentre stai scrivendo in un campo né tocca il timer.
- Accessibilità: pannello `role="dialog"`, focus trap come le Impostazioni.

## 2. Dati (tutto in tabelle proprie, `days` non cambia)

Le tabelle separate evitano il last-write-wins sul giorno intero, permettono di leggere lo storico con una query (senza aspettare il caricamento di tutti i giorni) e sono quello che legge il PT. Il modello è lo stesso per la nutrizione futura.

### `workout_plans` — schede (una riga per scheda)

```
id uuid pk, user_id uuid default auth.uid(), nome text,
giorni int[]        -- 1=Lun … 7=Dom
esercizi jsonb
stato text          -- 'attiva' | 'proposta' | 'archiviata'
fonte text          -- 'app' | 'coach'
nota_coach text
created_at, updated_at timestamptz
```

`esercizi`:
```json
[{ "id": "e1", "nome": "Panca piana", "gruppo": null, "recupero": 90, "nota": "",
   "serie": [{ "reps": 12, "kg": 50 }, { "reps": 10, "kg": 55 }, { "reps": 8, "kg": 60 }] }]
```
- Serie diverse una per una (piramidale ok); `gruppo` uguale su esercizi consecutivi = **superserie** (solo visiva); `recupero` in secondi, default 90.
- **Caricamento**: all'avvio (serve per il badge delle proposte), all'apertura della schermata, al ritorno dell'app in primo piano. Il remoto sostituisce la cache locale (`localStorage`), tranne le schede modificate e non ancora salvate.
- **Salvataggio**: diretto, per riga; se fallisce la scheda resta "da salvare" e si riprova su `online` / apertura. Niente coda complessa (modifiche rare).
- **Proposte del PT**: badge su "Schede". "Accetta" chiama la funzione SQL `accetta_scheda(id)`, **atomica**: la proposta diventa `attiva` e le attive che condividono almeno un giorno diventano `archiviate`. "Scarta" → `archiviata`. In lettura, se per errore due attive condividono un giorno, vince la più recente.

### `workout_sessions` — una riga per sessione

```
id uuid pk, user_id uuid default auth.uid(), data date,
scheda_id uuid null, scheda_nome text,
inizio timestamptz null, fine timestamptz null, riposo bool default false, nota text,
esercizi jsonb      -- copia della scheda al momento dell'inizio, con le serie fatte
updated_at timestamptz
```
`esercizi[].serie[]` = `{ "reps": 12, "kg": 50, "fatto": true, "ts": "2026-12-01T18:05:00Z" }`.

- La scheda viene **copiata** nella sessione: modificarla dopo non cambia lo storico.
- **Sync**: cache in `localStorage` + salvataggio con debounce (~1,5 s) dopo ogni modifica, riprova su `online` / ritorno in primo piano / app nascosta. Un solo dispositivo → vince l'ultimo salvataggio della riga, senza merge.
- **Storico**: query su `workout_sessions` (tutte, ordinate per data; sono poche righe).
- **"Riposo oggi"** = una riga con `riposo: true`.

### `cardio_logs`

```
id uuid pk, user_id uuid default auth.uid(), data date,
tipo text, min int, km numeric, kcal int, nota text, fonte text default 'app', created_at
```
Inserimento a mano in fase 1; in fase 3 un Comando rapido iOS ci scrive da Salute (`fonte: 'salute'`).

RLS su tutte e tre: `user_id = auth.uid()` per select/insert/update.

## 3. Allenamenti — schermata

Tre segmenti: **Oggi · Schede · Storico**. Testi in sans; cronometro, timer, reps e kg in mono (dati). Cerchio serie, "+15 s", "Salta" ≥44×44.

**Oggi**
- Navigazione date (‹ data ›). Mostra la scheda assegnata al giorno della settimana; "Cambia scheda"; "Riposo oggi".
- "Inizia allenamento" → `inizio`, cronometro totale in alto. Il primo tap su una serie avvia la sessione se non è già iniziata.
- Ogni esercizio: nome, parentesi superserie, **"Ultima volta: 50×12 · 55×10 · 60×8"** (ultima sessione con esercizio dello stesso nome, normalizzato). Serie con reps e kg **precompilati dall'ultima volta** (altrimenti dal target); tap sul cerchio = fatta; numeri modificabili.
- **Recupero**: dopo una serie fatta parte il countdown; barra in basso con tempo, "+15 s", "Salta". Basato sull'ora di fine salvata in `localStorage`, quindi giusto anche dopo il background. Fine con app aperta → suono (WebAudio sbloccato nel tap, come `ttsUnlock`) + flash. Con schermo bloccato iOS non suona: al rientro "Recupero finito da 40 s".
- **Schermo acceso** (Wake Lock): interruttore 🔆 nell'intestazione della sessione, acceso di default e ricordato; si riattiva al ritorno in primo piano; si spegne a fine sessione.
- "Termina allenamento" → `fine`.
- **Chiusura automatica**: nessuna scrittura. In lettura `fineEffettiva = fine ?? (ultima serie + 2 h < adesso ? ora dell'ultima serie : null)`. Una sessione iniziata con 0 serie e più vecchia di 2 h conta come non fatta.
- Sezione Cardio (lista + aggiungi).

**Schede**: attive, proposte del PT (con la sua nota, Accetta / Scarta), archiviate; editor: nome, giorni, esercizi (aggiungi, riordina, superserie, recupero, serie una per una). Testo delle proposte sempre con escape.

**Storico**: elenco sessioni passate (data, scheda, durata, n. serie); tap → dettaglio con serie e carichi. Niente grafici.

**Apertura automatica**: la cache locale delle sessioni è disponibile subito all'avvio (un solo dispositivo), quindi `initApp` apre Allenamenti invece di Oggi se oggi c'è una sessione con `fineEffettiva` nulla.

**Percentuale del giorno** (`calcPct`, via hook da `state.js` verso `allenamenti-data.js`):
- giorno con sessione `riposo` → nessuna voce;
- giorno con sessione iniziata → +1 voce, fatta se `fineEffettiva` c'è;
- **oggi e futuro** senza sessione ma con scheda assegnata → +1 voce non fatta;
- **passato** senza sessione → nessuna voce (cambiare i giorni di una scheda non riscrive il passato).

## 4. Coach Gemini (fase 2)

Al posto del connettore Claude: la chat sta **dentro DayFlow** e usa Gemini tramite Supabase, come Discover. Niente token da gestire: l'accesso è il tuo login.

- **Schermata Coach**: seconda schermata secondaria del menu (accanto ad Allenamenti; servirà anche alla nutrizione). Chat con cronologia, campo di testo, risposte che mostrano le azioni fatte ("📋 Proposta scheda «Gambe B»" → apre Schede; "📝 Nota salvata").
- **Edge Function**: nuova modalità `coach` in `generate-feed` (riusa `callGemini()`, fallback modello, limiti orari in `feed_runs`; limite `coach` 60/h). Chiamata con il JWT dell'utente; il client Supabase della funzione usa **quel JWT**, quindi le RLS valgono anche per il Coach (niente service role).
- **Ciclo strumenti lato server** (function calling di Gemini, massimo ~5 giri per messaggio): la funzione riceve il messaggio, carica le ultime ~30 battute della chat e le note del Coach, chiama Gemini con gli strumenti, esegue quelli richiesti e restituisce `{ testo, azioni[] }`.
- **Strumenti** (a sezioni: nutrizione = una sezione in più):
  - Allenamento: `storico_allenamenti(giorni)`, `schede(stato?)`, `proponi_scheda(nome, giorni, esercizi, nota)` (validazione di forma e dimensioni → `stato: 'proposta'`, `fonte: 'coach'`), `cardio(giorni)`.
  - Note: `leggi_note(ambito?)`, `salva_nota(ambito, titolo, testo)`, `aggiorna_nota(id, testo)`, `archivia_nota(id)`.
  - Futuro nutrizione: es. `registra_pasto`, `diario_pasti(giorni)`, `proponi_piano`.
- **Regola**: i **piani** entrano come **proposte** da approvare in app; i **registri** (note, pasti) il Coach li scrive direttamente. Nessuno strumento cancella o modifica i dati dell'app.
- **Istruzioni del Coach** (system prompt nella funzione): ruolo da personal trainer, legge sempre le note prima di proporre, progressione dei carichi basata sullo storico, formato scheda, risponde in italiano e in breve, non dà consigli medici.
- **Tabelle (SQL 06)**:
  - `coach_notes (id, user_id, ambito 'allenamento'|'nutrizione'|'generale', titolo, testo, archiviata, created_at, updated_at)`: la memoria del Coach tra una chat e l'altra; visibili e modificabili anche in app (Impostazioni → Allenamenti → Note del Coach).
  - `coach_messages (id, user_id, ruolo 'utente'|'coach', testo, azioni jsonb, created_at)`: cronologia della chat.
  - RLS `user_id = auth.uid()` su entrambe.
- **Modello**: selettore dedicato "Modello Coach" in Impostazioni → Allenamenti (`localStorage` `dayflow_coach_model`; vuoto = modello di Discover, default Flash), inviato alla funzione che lo valida con la stessa regex e passa per `callGemini()` (fallback modello). `thinkingConfig` come il proxy. Nel ciclo strumenti la funzione rimanda a Gemini il `content` del modello **intero** (parti `functionCall` con le loro `thoughtSignature`), obbligatorio per Gemini 3 e innocuo per 2.5.
- **Risposta**: tutta insieme (niente streaming). In attesa, indicatore "Il Coach sta pensando…".
- **Cronologia**: ultime 30 battute di `coach_messages` a ogni messaggio; il resto della memoria sta nelle note.

## 4b. Coach con più poteri + cardio previsto (v39)

Richiesta del 1 dic 2026: il Coach può modificare/eliminare schede, registrare allenamenti e cardio, e pianificare il cardio di un giorno. Supera la regola "solo proposte" del §4 per queste azioni.

- **Schede**: `modifica_scheda(id, nome?, giorni?, esercizi?, nota?)` scrive **subito** (stessa validazione di `proponi_scheda`); se una scheda attiva prende un giorno di un'altra attiva, il giorno viene tolto all'altra (come l'editor in app) e il risultato lo dice. `archivia_scheda(id)` = "elimina": la sposta tra le archiviate (recuperabile con Riattiva); niente cancellazione vera. Le proposte non accettate restano proposte.
- **Allenamenti**: `registra_allenamento(data, esercizi: [{ nome, serie: [{ reps, kg }] }], scheda_nome?, minuti?, nota?)`. Giorno senza sessione → nuova riga in `workout_sessions` con serie `fatto: true, ts: null` e `fine` esplicita (sessione chiusa). Giorno con sessione → **aggiunge**: esercizi nuovi in coda, serie in più su un esercizio con lo stesso nome; ciò che c'era non si tocca. Data futura → rifiutata.
- **Cardio svolto**: `registra_cardio(data, tipo, min?, km?, kcal?, nota?)` → `cardio_logs` con `stato 'fatto'`, `fonte 'coach'`.
- **Cardio previsto**: `pianifica_cardio(data, tipo, min?, km?, nota?)` → `cardio_logs` con `stato 'previsto'`. Anche a mano in app: "Pianifica cardio" in Allenamenti → Oggi (anche su giorni futuri). Si vede solo in Allenamenti → Oggi del giorno: "Previsto: Corsa · 5 km" con **Fatto** (apre il modulo cardio precompilato; salvando la riga diventa `fatto` con i valori reali) e **✕** (elimina). Un previsto passato e non fatto resta visibile come "non fatto". Non va in Calendario né nella percentuale. Storico e strumento `cardio` del Coach distinguono fatto/previsto.
- **SQL 07**: `cardio_logs.stato text not null default 'fatto' check (stato in ('fatto','previsto'))`; check di `fonte` esteso a `'coach'`. Niente nuove tabelle.
- **Azioni nella risposta**: "✏️ Scheda modificata «X»", "🗄️ Scheda archiviata «X»" → Schede; "🏋️ Allenamento registrato (data)" e "🏃 Cardio registrato/previsto (data)" → Allenamenti → Oggi su quella data.
- **Sync con l'app**: prima di inviare un messaggio il client fa `wkFlushAll()` (niente modifiche locali in sospeso che sovrascrivano quelle del Coach); dopo una risposta con azioni sugli allenamenti forza `wkLoadAll(true)`. Resta il caso raro di modifiche fatte in app mentre il Coach risponde: vince l'ultima scrittura.
- **System prompt**: rimuovere "non puoi modificare"; chiedere conferma prima di archiviare o di cambiare giorni a una scheda attiva solo se l'utente non l'ha chiesto esplicitamente; riassumere sempre cosa ha scritto.

## 4c. Spostare un allenamento, eliminare una sessione, Oggi a due livelli (v40)

Richiesta del 2 dic 2026.

- **Spostare la scheda di un giorno a un altro (una volta sola)**, dal Coach e a mano ("Sposta a…" nella scheda del giorno, solo prima di iniziare; scelta tra i prossimi 7 giorni).
  - Dati (SQL 08): `workout_sessions.spostata_a date` e `spostata_da date`. Giorno di partenza → riga con `spostata_a = <destinazione>`, nessun esercizio: in app "Allenamento spostato a domani" + "Annulla spostamento"; per la percentuale conta come il riposo (nessuna voce, niente colpa); il cardio del giorno resta normale. Giorno di arrivo → riga non iniziata con la scheda spostata (`sessionFromPlan`, `scheda_id`/`scheda_nome`, `spostata_da = <partenza>`): prende il posto della scheda di quel giorno **solo per quel giorno** ("Spostata da ieri"); la settimana dopo tutto torna normale.
  - Destinazione con sessione già iniziata → rifiutato. Destinazione già "spostata_da" un altro giorno → rifiutato (un arrivo per giorno). Partenza già iniziata → rifiutato (usa Elimina).
  - "Annulla spostamento": cancella il segno sulla partenza e, se l'arrivo non è ancora iniziato, lo riporta alla sua scheda normale.
  - Coach: `sposta_allenamento(da, a)` (stesse regole; da = oggi o futuro). Azione "↪️ Allenamento spostato · 2 dic → 3 dic" → Allenamenti su quella data.
- **Eliminare una sessione iniziata o finita**: "Elimina allenamento" (conferma, irreversibile) nella sessione aperta e nel dettaglio dello Storico; cancella la riga del giorno (le serie fatte si perdono, il cardio resta). Sync: coda di cancellazione per data in `allenamenti-sync.js`, come per i piani. Coach: `elimina_allenamento(data)`, solo dopo conferma esplicita dell'utente (regola nel prompt). Azione "🗑️ Allenamento eliminato · data".
- **Allenamenti → Oggi a due livelli**:
  - **Riepilogo** (apertura normale): scheda del giorno come card compatta (nome, n esercizi, gruppi/superserie, "Ultima volta" sintetico; stato: da fare / spostata / in corso / fatto con durata e serie fatte) + cardio del giorno + navigazione date. Tap sulla card → **dettaglio**.
  - **Dettaglio**: la vista attuale (esercizi, serie, Inizia/Termina, Cambia scheda, Sposta a…, Riposo, Elimina) con "‹ Oggi" per tornare. Stato in `WKUI.detail` (data aperta).
  - **Sessione in corso** (oggi, iniziata e non finita): aprendo la schermata (anche con l'apertura automatica all'avvio) si va dritti al dettaglio. Tornando al riepilogo la card mostra "In corso · 23:15" e si riapre con un tap.
  - Giorni passati/futuri: stesso schema (riepilogo → dettaglio per correggere o vedere la scheda).

## 5. File toccati (fase 1)

| File | Cosa |
|---|---|
| `js/launcher.js` (nuovo) | Registro schermate, maniglia, pannello, gesto; `setLauncherHooks` |
| `js/allenamenti.js` (nuovo) | Schermata, editor schede, sessione, timer, Wake Lock, storico, cardio, sync delle 3 tabelle |
| `js/allenamenti-data.js` (nuovo, senza import) | Funzioni pure: ultima volta, precompilazione, `fineEffettiva`, voce %, scheda del giorno, normalizzazione/validazione scheda |
| `js/state.js` | `calcPct` + hook per la voce allenamento |
| `js/app.js` | Hook, `goScreen`/`lastMainScreen`, `resize` e re-render solo per le tab, apertura automatica, voci nel bridge `window` |
| `js/sync.js` | Rami di re-render che escludono le secondarie |
| `js/settings.js` | Pagina "Allenamenti" (recupero di default, suono, schermo acceso) nel menu, in `openSettings` e nel valore della riga |
| `index.html` | Markup schermata, maniglia, pannello, voce sidebar, `modulepreload` dei 3 moduli |
| `css/*` | Stili (desktop.css resta ultimo); nessun testo sotto 11 px |
| `sw.js`, `js/state.js` | `STATIC` + `CACHE`/`APP_VERSION` **v33** (`test/version.test.js`) |
| `supabase/sql/05-allenamenti.sql` | 3 tabelle + RLS + `accetta_scheda()` |
| `test/allenamenti.test.js` | Test delle funzioni pure + `calcPct` |
| `CLAUDE.md` | Documentazione |

## Domande aperte

- Nessuna.

## Decisioni chiuse

- Cardio da **Nike Run Club**: attivare in NRC la scrittura su Salute; in fase 3 un Comando rapido legge da Salute le corse del giorno e le invia a `cardio_logs`. Da verificare in fase 3 quali dati degli allenamenti il Comando rapido riesce a leggere (durata, distanza, kcal).

- Una sola scheda per giorno.
- Coach con Gemini dentro l'app (non connettore Claude): niente token, accesso con il login.
