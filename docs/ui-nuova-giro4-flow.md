# UI nuova · giro 4 · Flow (frontend)

Schermata `#/flow` (modulo `flow` di `features.js`) della nuova app. Sostituisce il Coach; per ora usa il backend del Coach.

## File

- `app/src/lib/flow-data.js` — strato dati (API in testa al file): store `flow`, cronologia, invio, svuota, modello, errori, `actionCard()`.
- `app/src/screens/Flow.svelte` — chat (spike `agente-a1.html`).
- `app/src/components/flow/` — `FlowCard` (guscio), `CardFoot` (stato + Annulla a tempo / "Apri ›"), `ActionCard` (azioni del backend di oggi), `EventCard`, `ProposalCard`, `WeekCard` (tipi futuri), `FlowDemo` (sezione di `#/prova`), `FlowIcon`, `day.js`.
- `app/src/i18n/it-flow.js` — testi (`flow.*`, `provaFlow.*`).
- `app/test/flow-data.test.js` — 12 test (fetch finto, client Supabase finto).

## Scelte

- **Backend**: fetch scritto a mano a `SUPA_URL/functions/v1/generate-feed`, `mode: 'coach'`, stesse intestazioni di `feedFnFetch` (Bearer JWT dell'utente + `apikey`), timeout 150 s con `AbortController`. Logica copiata da `js/coach.js` (che tocca il DOM); funzioni pure da `@legacy/coach-data.js`.
- **Cronologia**: ultime 50 di `coach_messages` + cache `dayflow_coach_msgs` `{ uid, msgs }`, **condivisa con la vecchia app** (stesso formato, `mergeHistory`). Ricarica all'apertura (al più ogni 5 s) e al ritorno in primo piano.
- **Utente**: `flow-data.js` segue lo store `session` di `data.js`; uscita o cambio utente alzano il contatore di generazione (risposte e letture in volo scartate). La cache la toglie già `logout()` di `data.js`.
- **Invio**: bolla ottimistica + "Flow sta pensando…", prima `wkFlushAll(5000)` (solo se il modulo allenamenti è acceso e c'è un utente), dopo azioni su allenamenti `wkLoadAll(true)`. Errore → bolla tolta, testo rimesso nel campo, riquadro con Riprova.
- **Errori**: i casi comuni (SQL mancante, limite orario, sessione, offline, timeout, rete, 429, 5xx, generico) hanno chiavi `flow.err.*`; quelli di configurazione del server (chiave Gemini, funzione non ripubblicata, modello) mostrano il testo di `coachErrorMessage` (italiano, tecnico). Sotto c'è sempre la riga tecnica (`HTTP 503 · …`).
- **"+" in alto = Nuova conversazione** = svuota la chat (delete filtrato per `user_id`) dopo `ConfirmDialog`. Le note restano.
- **Modello**: `dayflow_coach_model`, altrimenti `dayflow_gemini_model` (Discover), altrimenti nessuno (decide il server). Nessuna UI per cambiarlo in questo giro (`setFlowModel` è pronta).
- **Layout**: schermo fisso alto quanto il `visualViewport` (tastiera iOS: la chat si accorcia, il campo resta sopra la tastiera); solo il log scorre, con sfumatura in alto/basso. La barra in basso dell'app resta (App.svelte non si tocca); con la tastiera aperta viene nascosta (`html.flow-kb nav.tb`). Campo = textarea che cresce fino a 140px; Invio invia solo con puntatore fine.
- **Dallo spike**: misure, raggi, ombre, animazioni copiate (comparsa bolle `.28s ease-out` translateY 8px, puntini 1.1s con ritardi .18/.36s, card a2). Aggiunti: stati premuti (scale .92–.985), sfumatura del log, `prefers-reduced-motion` (niente comparsa, puntini fermi). Colori via token (ombra del pulsante con `color-mix` sull'accento, fascia con `--sky` mascherata).
- **Tolti dallo spike**: microfono (nessun backend vocale); "Annulla" sulle azioni vere (il backend non sa annullare).

## Azioni → card

| Azione backend | Card | Tocco |
|---|---|---|
| `spostamento` (da, a) | titolo + giorno di partenza → arrivo (a2 "mer → gio") | `#/allenamento?d=<a>` |
| `allenamento` registrato / eliminato | data grande + titolo | `#/allenamento?d=<data>` |
| `cardio` registrato / previsto | data grande + titolo | `#/allenamento?d=<data>` |
| `proposta` | nome scheda, "Da accettare in Schede" | `#/allenamento?vista=schede` |
| `scheda` modificata / archiviata | nome scheda | `#/allenamento?vista=schede` |
| `nota` salvata / aggiornata / archiviata | titolo nota | `#/impostazioni` |

Data mancante → oggi. Modulo allenamenti spento → card senza link. La card intera è il link ("Apri ›" nel piede).
Il routing di `?d=` / `?vista=` è dell'altro agente (Allenamento): qui si scrivono solo gli href.

## Cosa serve dal backend (giro successivo)

1. Funzione separata per l'agente (non più `generate-feed` `mode: 'coach'`), nome e prompt "Flow", lingua come parametro.
2. Nuovi tipi di azione con i dati per le card già pronte: `impegno` (`{ data, ora, durata, titolo }` → `EventCard`), `proposta_giornata` con `items[]` e un modo per applicare solo le righe scelte (`ProposalCard` chiama `onapply(righe)`), `settimana` (`stats[]` + consiglio → `WeekCard`).
3. **Annulla per 5 s**: ogni azione eseguita deve restituire un id/operazione inversa e un endpoint (o strumento) per annullarla; `CardFoot` ha già `undoMs` + `onundo`.
4. Scritture su `days` (impegni, compiti, abitudini saltate) con la regola decisa in `ui-nuova.md` (timestamp server o coda), e flush della coda dei giorni prima dell'invio (oggi si fa solo quello degli allenamenti).
5. Note → "memoria per ambito".

## Domande aperte → risposte (5 dic 2026, piano `docs/superpowers/plans/2026-12-05-flow-giornate.md`)

- **Barra in basso**: Flow è a tutto schermo, senza barra. Si torna con la freccia in alto o con uno swipe dal bordo sinistro (entro 30 px; segue il dito, oltre il 35 % o con un colpo veloce torna indietro: `history.back()` se la voce prima è dell'app, altrimenti `#/oggi`; `lib/screen-swipe.js`, indice `dfIdx` nello state della cronologia).
- **"+"**: apre una conversazione nuova senza cancellare nulla (colonna `coach_messages.conversazione`, SQL 09; id in `localStorage` `dayflow_flow_conv`). Senza SQL 09 un avviso sopra il campo dice che serve. La cronologia vecchia si potrà cancellare più avanti (per esempio dopo un mese).
- **Sottotitolo**: tolto.
- **Toast**: niente toast in Flow. Gli avvisi (messaggio troppo lungo, "+" non riuscito, SQL 09 mancante) stanno in una riga sopra il campo; gli esiti delle azioni nel piede della card ("Annullato", "Già cambiato, non annullo", "Non fatto · motivo").
- **Microfono**: fase 2, piano a parte (messaggio vocale stile WhatsApp).

## Flow sulle giornate (mode `flow`)

- Backend: `mode: 'flow'` della Edge Function (vedi `supabase/SETUP.md` §9): strumenti su impegni, compiti, abitudini, proposta della giornata e settimana, che diventano azioni applicate dal client; con gli allenamenti accesi anche gli strumenti del Coach.
- Client: `lib/flow-actions.js` (contesto della giornata mandato al server, normalizzazione delle azioni, `applyAction`/`undoAction`, righe della proposta `applyRows`/`undoRows`, `rowLabel`, `isProposalLive`, `weekStats`); `lib/flow-data.js` applica le azioni immediate una volta sola per dispositivo (`dayflow_flow_applied`), con Annulla solo se la risposta è vista dal vivo (store `live`, 5 s dalla comparsa); una risposta persa (app chiusa, timeout dopo il salvataggio) viene applicata al caricamento successivo, senza Annulla (`dayflow_flow_pending`).
- Card: impegno → `EventCard`; compito/abitudine → `ActionCard` (link a Oggi); spostamento dell'allenamento → card `move`; proposta → `ProposalCard` (righe spuntabili e "Applica (n)" solo se è l'ultima risposta di oggi; applicata → "n modifiche applicate" e le righe saltate con il motivo; dopo un ricaricamento "Applicato" senza pulsanti); settimana → `WeekCard` (numeri calcolati dall'app, un consiglio dal modello).
- Suggerimenti: "Cosa faccio oggi?", "Oggi non ce la faccio", "Com'è andata la settimana?".
