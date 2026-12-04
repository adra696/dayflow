# UI nuova — giro 3: Pianifica + cambi di logica 1–2

Rotta `#/pianifica` (prima Placeholder). Spike: `spike/pianifica.html` (P2, "rituale a passi").

## File

- `app/src/screens/Pianifica.svelte` — schermata (CSS dello spike dentro il componente).
- `app/src/lib/pianifica-data.js` — dati e azioni (API in testa al file).
- `app/src/i18n/it-pianifica.js` — testi `pianifica.*`, uniti in `it.js`.
- `app/test/pianifica-data.test.js` — 11 test.
- Ritocchi minimi: `App.svelte` (ramo `pianifica` + import), `it.js` (import + spread), commento in testa a `lib/data.js`.

## Cosa fa (come lo spike)

- **Fascia**: riga data ▾ (giorno scelto · oggi/domani/ieri) sopra il titolo, settimana a chip (swipe = settimana), trascinando giù o toccando la riga/maniglia si apre il mese (stesso codice del Calendario). Pallino sotto i giorni: pieno = pianificato, anello = da pianificare (oggi e futuro), niente sui giorni passati. Dopo le 18 domani ha l'anello d'accento e il titolo diventa "Prepara domani". Niente riga anteprima sotto la settimana.
- **Rituale a 3 passi** con pallini di avanzamento, swipe orizzontale tra i passi, riquadro che si adatta all'altezza del passo, Indietro/Avanti fissi sopra la barra in basso (sfumatura sul foglio).
  1. *Le tre cose*: domanda "Cosa conta davvero oggi?/domani?/lunedì?", chip "Rimaste da ieri" (↩ = il compito non fatto del giorno prima va nella prima riga vuota, o in una riga nuova; la riga lampeggia, il chip si riduce), tre righe, "+ Aggiungi un'altra" solo con le tre compilate, righe "In più" con ✕ fino a 7, poi "Bastano così 🙂".
  2. *Abitudini*: cerchi 4 per riga, tocco = saltata (bordo tratteggiato, "saltata").
  3. *Impegni*: ricorrenti + eventi del calendario (etichetta "calendario") in un'unica lista per ora, "+ Aggiungi impegno" (apre l'editor eventi del Calendario su quel giorno), card allenamento (solo modulo acceso e chi ha schede): Recupero / scheda · N esercizi (tocco = `#/allenamento?d=…`) / "Spostato a …" con Annulla; "Sposta a…" apre i chip dei giorni validi (al posto di X / libero / era recupero) e sposta subito (stesse funzioni della schermata Allenamento: `moveTargets`/`moveTo`/`undoMoveDay`).
- **Pronto ✓**: compatta i compiti, segna il giorno pianificato, il pallino vola dal bottone al giorno della settimana (prima richiude il mese se aperto), pulsazione, toast, riepilogo.
- **Riepilogo** "Giornata pronta": tre card (compiti numerati senza buchi + "In più", abitudini con le saltate, impegni in riga + allenamento) con "Modifica" che riapre quel passo; "Vai alla giornata →" (oggi) o "Torna a oggi". Giorni passati: "Giornata passata", sola lettura, compiti fatti con ✓.

## Cambi di logica

1. **Compiti fino a 7.** Nessun cambio a `js/state.js` né a `js/sync.js`: `compiti`/`altaPriorita`/`completatiTask` sono già array paralleli di lunghezza libera (la vecchia Pianifica aggiunge e toglie slot senza limite), `ensureSlotArrays` li riallinea, `calcPct`/`atdDoneCount` contano **tutti** i compiti non vuoti, `sbSaveDay` carica `attivitaDelGiorno` intero. Le azioni nuove toccano sempre i tre array insieme (`setTask` allunga fino a 7, `addTask`, `removeTask` solo dalla quarta, `compactTasks`). Un giorno con 4–7 compiti salvato dalla nuova app nella vecchia app si vede tutto (Pianifica mostra tutti gli slot, Oggi tutti i compiti non vuoti) e il % è lo stesso. Un giorno con più di 7 compiti (fatto nella vecchia app) si vede intero; si possono togliere righe, non aggiungerne. Testato in `app/test/pianifica-data.test.js` (anche l'upload: 7 compiti + flag nel payload `days`).
2. **Via `altaPriorita` dalla nuova UI**: nessun toggle, pallino o banner. Il campo resta nei dati: segue il suo compito quando l'ordine cambia, i compiti nuovi lo hanno `false`.
3. **Oggi fino a 7**: `screens/oggi/Tasks.svelte` + `oggiView` mostravano già tutti i compiti non vuoti (dal quarto sotto "In più"): nessuna modifica.

**Campo nuovo `attivitaDelGiorno.pianificato: true`** (messo da "Pronto"). Facoltativo e retrocompatibile: la vecchia app non lo legge, lo conserva (modifica `attivitaDelGiorno` sul posto, `sbLoadDay*` lo legge come jsonb intero) e un giorno senza campo = non pianificato. Serve per il pallino pieno e per aprire il riepilogo invece del rituale.

## Scelte

- **Giorno**: `$selectedDate` di `data.js` (come Calendario). Dopo le 18, se si apre su oggi, propone domani; se l'utente non sceglie un giorno, uscendo il giorno condiviso torna a oggi (Oggi non resta su domani di nascosto).
- **Riepilogo o rituale** si decide quando si sceglie il giorno (pianificato o passato → riepilogo); se i dati del cloud arrivano dopo l'apertura e l'utente non ha ancora toccato nulla, si ridecide.
- **Giorni passati in sola lettura** (lo spike lo fa solo per le settimane passate): più semplice e coerente con "Rimaste da ieri", che vale solo da oggi in avanti.
- **Saltare**: solo le abitudini settimanali (regola di `istruzioni.txt` e di `toggleHabitSkip`); le giornaliere si vedono ma un tocco spiega che non si saltano. Se non ci sono settimanali, l'hint lo dice.
- **"Modifica"** di abitudini e impegni ricorrenti: la gestione non esiste ancora nella nuova UI → toast "per ora nella vecchia app".
- **Sposta allenamento** in linea senza dialog (come lo spike): toast + "Annulla" sulla card.
- Colori legati all'accento scritti con `color-mix(var(--acc) …)` (anello di domani, alone del pallino che vola) invece dei `rgba(180,96,60,…)` dello spike. Fraunces/Inter dai token (`--serif`/`--sans`).
- La pagina scorre sul documento (come Oggi); una striscia del colore dell'alba copre la barra di stato quando si scorre.

## Cosa manca / non verificato

- Nessuna prova nel browser (richiesto: niente browser): fedeltà allo spike, gesti touch, volo del pallino e animazioni vanno guardati a 390px affiancati allo spike (`npm run dev:mock`).
- Gestione abitudini e impegni ricorrenti nella nuova UI.
- Toccare un evento del calendario nel passo 3 non lo apre (lo spike non lo prevede).
- Desktop e scuro non curati.
- Rischio già esistente (anche Oggi/Calendario): scrivere su un giorno lontano non ancora caricato dal cloud crea il giorno in locale con timestamp nuovo, che vince sul remoto (last-write-wins). Spostandosi di settimana `setSelectedDate` carica in background ±4 giorni, quindi i giorni vicini sono quasi sempre già allineati.

## Domande

1. Saltare anche le abitudini **giornaliere** in Pianifica? (I dati lo reggono già: `calcPct` ignora qualsiasi abitudine `saltato`; oggi la regola è solo UI.)
2. Giorni passati: sola lettura o modificabili (correzioni)?
3. "Modifica" abitudini/impegni: portarle in Impostazioni → Abitudini della nuova UI (giro Impostazioni)?
4. Dopo le 18 va bene che Pianifica apra su domani anche se oggi non è stato pianificato?

## Decisioni aperte (4 dic 2026)

- Giorni passati in Pianifica in sola lettura o modificabili: **rimandato alla fase di test** (utente).
- "Prepara domani": ora di default 18, modificabile in Impostazioni → Oggi → "Prepara domani dalle" (12–23, `localStorage` `dayflow_plan_evening`, solo su questo dispositivo).
