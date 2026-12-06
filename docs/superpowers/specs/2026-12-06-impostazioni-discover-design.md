# Impostazioni → Discover (nuova UI) + modalità sviluppatore

Approvato dall'utente il 6 dic 2026 (in chat). Implementa: `docs/ui-nuova-giro3-discover.md` → "Cosa manca", parte
Impostazioni.

## Perché

La pagina Discover in Impostazioni oggi è `PageSoon` ("in arrivo"). Serve ai **tester** (10–20 persone con ADHD,
vedi monetizzazione): corta, chiara, niente gergo. Ma su `main` l'utente vuole per ora l'app **in modalità
sviluppatore**, con tutte le opzioni della vecchia app; la versione da distribuire si fa dopo, dallo stesso codice.

## Obiettivi

- Pagina Discover corta per i tester.
- Gruppo "Sviluppatore" in fondo, con il resto delle opzioni della vecchia app, presente solo nella build sviluppatore.
- Interruttore di build "sviluppatore": acceso nella build di `main` (`npm run build`, GitHub Pages), spento nella build
  da distribuire. Pensato per ospitare in futuro altre opzioni da sviluppatore, non solo Discover.

Non obiettivi: pubblicare la build da distribuire (indirizzo a parte, più avanti); voce cloud di Ascolta (la nuova app
usa solo la voce del telefono); chiave Gemini locale (la nuova UI è solo cloud).
Anti-obiettivi: un tester che vede opzioni tecniche; una pagina lunga che bisogna leggere.

## Approcci

- **Interruttore di build (scelto).** Variabile Vite come `VITE_FEATURES_OFF` in `lib/features.js`: nella build da
  distribuire il gruppo non c'è proprio. Costo: per vedere la versione tester serve un'altra build.
- Tasto nascosto nell'app (es. 7 tocchi sulla versione in Info): una sola build, ma il tester può aprirlo per sbaglio
  e le opzioni restano nel bundle. Scartato.
- Due pagine separate (tester / sviluppatore): codice doppio. Scartato.

## Pagina per i tester (sempre presente con Discover acceso)

```
ARGOMENTI
  Tech · Sport · Scienza · +2           ›   apre il foglio argomenti che c'è già (Topics.svelte)
  Zona delle notizie            Misto  ▾    misto / italia / europa / mondo (feed_settings.area)
STORIE CHE SEGUI
  «titolo»  (argomento · fino al …)     ✕   smetti di seguire; vuoto → una riga che spiega come si segue
FONTI NASCOSTE
  dominio                          Mostra   toglie da blockedSources; vuoto → riga "Nessuna"
COSA HA CAPITO DI TE
  testo del profilo, sola lettura          vuoto → spiega che si crea da solo dopo qualche reazione
  Ricomincia da zero                        con conferma
```

**Ricomincia da zero** = svuota profilo (`profile` '', `profileManual` false), `moreSub`, `lessSub`, interessi locali
(`dayflow_feed_prefs`) e voti (`dayflow_feed_votes`); le fonti nascoste e le storie seguite restano (hanno il loro
gruppo). Gli eventi `feed_events` non si possono cancellare (nessuna policy DELETE) e guidano sia i pesi degli
argomenti sia il profilo rigenerato: il reset salva `resetAt` (ISO) in `feed_settings` e da lì in poi **client**
(`topicWeights`) e **server** (`buildProfile` e il profilo automatico del mattino in `generate-feed`) ignorano gli
eventi precedenti. Senza questo, il giorno dopo tornerebbe lo stesso profilo.

## Gruppo "Sviluppatore" (solo build sviluppatore)

- Profilo dei gusti modificabile (max come la vecchia app) con Salva e "↻ Rigenera" (`mode: 'profile'`; 422
  `dayflow-few-signals` → messaggio); svuotarlo = torna automatico. Stessa logica di `js/discover-settings.js`
  (`saveFeedProfile`, `regenFeedProfile`).
- Elenchi "Di più su" / "Meno su" con × (`changeSettings([{ list, del }])`).
- Argomenti avanzati per argomento: focus, esclusioni, zona propria, livello (campi già in `normalizeTopic`);
  "Crea da una frase" come nella vecchia app.
- Modello AI: elenco da `mode: 'models'`, scelta salvata in `dayflow_gemini_model`.
- Stato del pool: quante notizie nelle ultime 72 ore / ancora da vedere, eventi in coda; "Azzera visti"
  (`dayflow_feed_viewed`).

## Vincoli

- Stesse chiavi localStorage e stessi formati della vecchia app (`feed_settings` via ops, come `syncSettings`).
- Testi con `t()` (it + en), testo ≥ 11px, tocchi ≥ 44×44; componenti `ListGroup` / `ListRow` / `Switch` come le altre
  pagine di Impostazioni (es. `PageAllenamenti.svelte`).
- Discover spento → nessuna pagina (già così: `MODULES` in `Impostazioni.svelte`).
- La modifica a `generate-feed` (`resetAt`) è piccola e va con questa funzionalità, non in `docs/backend-da-fare.md`.
- Aggiornare `docs/riferimento-ui-nuova.md`, `docs/riferimento-backend.md` e `docs/ui-nuova-giro3-discover.md`.

## Lasciato a chi costruisce

- Nome della variabile e del comando di build (proposta: `VITE_DEV`, default acceso; `npm run build:tester` la spegne)
  e dove si legge (accanto a `features.js`).
- Funzioni nuove in `discover-data.js` (smetti di seguire per id della storia, reset, profilo, modelli) e i loro test.
- Struttura dei componenti (una pagina `PageDiscover.svelte` più eventuali sottocomponenti) e il foglio per gli
  argomenti avanzati.
- Testi esatti.
