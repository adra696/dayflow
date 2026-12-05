# Flow sulle giornate (+ vocale) · design

5 dic 2026. Nuova UI (`app/`, branch `ui-nuova`). Base: `docs/ui-nuova-giro4-flow.md` (frontend di Flow già fatto),
`docs/ui-nuova.md` (punto 94: strumenti giornate/calendario), CLAUDE.md (sezione `supabase/` → `mode: 'coach'`).

## Perché

Flow sostituisce il Coach come assistente unico. Oggi sa solo di allenamenti. Per un'app per persone con ADHD il valore
è togliere attrito: dire una cosa in chat (o a voce) invece di aprire Calendario o Pianifica, e farsi aiutare quando la
giornata è troppa, senza sensi di colpa.

## Cosa fa (4 usi, in ordine di importanza)

1. **Butta dentro al volo.** "domani alle 15 dentista", "devo chiamare la banca", "ho fatto la meditazione" → Flow lo
   esegue subito: card con data grande (impegno) / compito / abitudine, e **Annulla per 5 s**.
2. **"Cosa faccio oggi?"** Flow legge la giornata (impegni, compiti, abitudini, allenamento) e propone **al massimo 3
   compiti** → card con righe spuntabili, **"Applica (n)"** applica solo quelle scelte.
3. **"Oggi non ce la faccio."** Flow propone come alleggerire: compiti spostati a domani, abitudine settimanale saltata,
   allenamento spostato → stessa card con spunte. Tono: niente colpa.
4. **"Com'è andata la settimana?"** Card con i numeri della settimana + un solo consiglio.

Fase 2: **vocale** (vedi sotto).

## Obiettivi, non obiettivi, anti-obiettivi

- Obiettivi: i 4 usi; Annulla affidabile; nessun conflitto con la sincronizzazione delle giornate; costi per messaggio
  dell'ordine di oggi (Coach).
- Non obiettivi (ora): promemoria/notifiche; "Annulla" sulle azioni allenamenti già scritte dal server (restano con
  "Apri ›"); memoria per ambito (le note del Coach restano come sono); funzione server separata; lingue diverse
  dall'italiano (il parametro lingua però c'è).
- Anti-obiettivi: Flow che cambia la giornata senza che l'utente lo veda (ogni modifica = una card visibile);
  orari o dati inventati (se manca l'ora non se ne mette una); più di 3 compiti proposti; tono da coach severo.

## Vincoli

- `days` è un jsonb per giorno con **last-write-wins sul timestamp del client** e una coda locale (`sync.js`): una
  scrittura del server su `days` si scontrerebbe con modifiche locali non ancora caricate.
- Il deploy di `generate-feed/index.ts` oggi è a mano (incolla nel dashboard) finché il workflow
  `.github/workflows/supabase.yml` non ha i secret; nessun SQL nuovo previsto da questo design.
- La vecchia app usa ancora `mode: 'coach'` e la stessa tabella `coach_messages`: non va rotta.
- Moduli spegnibili (`features.js`): con Allenamenti spento Flow non deve proporre azioni sugli allenamenti.

## Approcci considerati

- **A · Flow propone, l'app esegue (scelto).** Il client manda il contesto dei giorni; il server risponde con azioni
  strutturate sulle giornate; il client le applica con le funzioni che usa già la UI (`data.js`, `pianifica-data.js`,
  `allenamento-data.js`), quindi stessa coda/sync di un tocco dell'utente. Annulla = operazione inversa locale.
  Svantaggio: le modifiche alle giornate avvengono solo con l'app aperta (ok per una chat).
- **B · Il server scrive su `days`.** Richiede timestamp server o una seconda coda, un endpoint di annullamento e una
  regola di merge nuova. Più rischio e lavoro, nessun vantaggio visibile. Scartato.
- **C · Funzione server separata `flow`.** Più pulita, ma un secondo deploy manuale da impostare. Rimandata a quando il
  deploy automatico funziona; per ora **nuovo `mode: 'flow'` dentro `generate-feed`** (scelta di Claude).

Scelto dall'utente: A (+ C rimandato), vocale come fase 2.

## Come funziona (deciso)

### Richiesta

`mode: 'flow'` con `{ text, model?, lang: 'it', oggi: 'YYYY-MM-DD', contesto }`.
`contesto` = istantanea **locale** costruita dal client (le giornate non vengono lette dal server):

- abitudini attive: `id`, nome, frequenza (giornaliera/settimanale + obiettivo);
- giorni da ieri a oggi+7: impegni (`id`, titolo, tipo, ora, durata, tutto il giorno, fatto), compiti (testo, fatto),
  stato abitudini (fatta/saltata), allenamento previsto o in corso (nome scheda / riposo / spostato) se Allenamenti è
  acceso;
- per l'uso 4: i 7 giorni passati con la % del giorno (`calcPct`) e i conteggi abitudini.

Dimensione tenuta bassa (testi tagliati, solo giorni con contenuto). Va nel `systemInstruction`, non in `coach_messages`.

### Server (`mode: 'flow'`)

Riusa il ciclo del Coach (cronologia ultime 30 `coach_messages`, note, function calling ≤5 giri, limite orario,
log in `feed_runs`, salvataggio dei due messaggi solo a successo). Differenze:

- prompt "Flow" (assistente di giornata + allenamenti, ADHD, niente colpa, data/ora di Roma, lingua dal parametro);
- tutti gli strumenti allenamenti del Coach restano (scrittura lato server come oggi), solo se il client dice che
  Allenamenti è acceso;
- **strumenti giornata nuovi, che non scrivono nulla**: ognuno valida gli argomenti e aggiunge un'azione alla risposta.
  - `aggiungi_impegno(data, titolo, ora?, durata?, tipo?, tutto_il_giorno?)` → azione immediata `impegno`;
  - `aggiungi_compito(data, testo)` → azione immediata `compito`;
  - `segna_abitudine(data, abitudine_id, fatta|saltata)` → azione immediata `abitudine`;
  - `proponi_giornata(titolo, righe[])` → azione `proposta_giornata`, righe con `op` tra: `compito_aggiungi`,
    `compito_sposta` (da → a), `abitudine_salta` (solo settimanali), `impegno_sposta`, `allenamento_sposta`; max 3
    compiti nuovi;
  - `riepilogo_settimana(consiglio)` → azione `settimana` con **solo il consiglio**: i numeri li calcola il client dai
    propri dati (il modello non deve inventarli).
- regole del prompt: ora mancante → impegno senza ora (tutto il giorno) o una domanda breve, mai un'ora inventata;
  richiesta ambigua → una domanda breve invece di un'azione; parole che suonano male trascritte → scegliere quella
  sensata nel contesto, o chiedere.
- `mode: 'coach'` resta identico per la vecchia app.

### Client (`flow-data.js` + card)

- Azioni immediate (`impegno`, `compito`, `abitudine`) applicate **solo quando arrivano dalla risposta viva**, mai
  ricaricando la cronologia (altro dispositivo, riapertura). Ogni applicazione registra la propria operazione inversa;
  `CardFoot` mostra Annulla 5 s (`undoMs` + `onundo` esistono già).
- `proposta_giornata` → `ProposalCard`: "Applica (n)" esegue le righe scelte con le funzioni esistenti (es.
  `carryIn`/`setTask`, `toggleHabitSkip`, `saveEvento`, `moveWorkout`), poi Annulla 5 s sull'insieme.
- `settimana` → `WeekCard`: numeri dal client, consiglio dal server.
- Card dalla cronologia: mostrano cosa è stato fatto/proposto ma senza riapplicare; una proposta vecchia non si applica.
- Prima dell'invio resta `wkFlushAll(5000)` (gli allenamenti li scrive ancora il server); il flush dei giorni non serve
  (il server non li scrive).

### Fase 2 · vocale

Prova fatta (`app/public/prova-audio.html`, iPhone Safari 18.7): `audio/mp4` accettato da Gemini senza conversioni,
4 s di audio = 97 KB, 103 token, risposta in 2,9 s con 2.5 Flash. Costo trascurabile.

- Composer di Flow: tasto microfono, **tieni premuto per parlare** (scorri per annullare, timer), tocco-tocco come
  alternativa; massimo ~60 s.
- Il client manda `audio: { mime, data base64 }` al posto di `text`; il server lo passa a Gemini come `inline_data` e si
  fa restituire anche la trascrizione, che diventa il testo del messaggio utente salvato. L'audio non si salva.
- Stesse azioni/card del testo.
- Problemi visti nella prova (es. "scena" per "cena", ora 20:00 inventata da "sera") gestiti dalle regole del prompt
  sopra; l'utente ha detto che un modo per aggirarli si trova.
- Informativa privacy: la voce va a Google come già il testo.

## Scelte di Claude dopo la revisione (da confermare)

1. **Risposta persa** (app chiusa, uscita da Flow, timeout dopo che il server ha salvato): prima dell'invio il client
   segna "in attesa" in `localStorage`; al caricamento della cronologia, se la risposta a quel messaggio c'è e le sue
   azioni immediate non risultano applicate, le applica una volta (ogni azione ha un `id`, insieme degli id applicati
   salvato in locale). Solo sul dispositivo che ha mandato il messaggio, solo entro 24 h.
2. **Proposta vecchia** = qualsiasi proposta che non sia nell'ultima risposta di Flow, o di un giorno diverso da oggi.
   Anche quando è valida, "Applica" ricontrolla ogni riga sui dati attuali e salta (con motivo sulla card) quelle non
   più applicabili.
3. **Validazione doppia.** Il server controlla dal contesto (id abitudine esistente, date in un intervallo, max 7
   compiti al giorno, salto solo per abitudini settimanali) e risponde con un errore al modello, che può correggersi o
   chiedere. Il client ricontrolla; se un'azione fallisce comunque, la card dice "Non fatto: motivo".
4. **Impegno vs compito.** Impegno = evento del Calendario (`days.eventi`), mai impegno ricorrente. Regola del prompt:
   c'è un appuntamento (un'ora o "dal/alla/appuntamento") → impegno; una cosa da fare → compito (oggi, o il giorno
   detto). Impegno senza ora → tutto il giorno, e la risposta lo dice. "Ho fatto X": nessuna abitudine corrispondente
   o più di una → domanda breve.
5. **Spostare l'allenamento** in `mode: 'flow'` non passa più dallo strumento server `sposta_allenamento`: diventa
   un'azione immediata applicata dal client (`moveWorkout`) con Annulla, o una riga di `proponi_giornata`. Così una
   mossa non viene scritta due volte e ha sempre l'Annulla. Gli altri strumenti allenamenti restano lato server.
6. **Cronologia condivisa.** I nuovi tipi vanno in `coach_messages.azioni`; la vecchia app li scarta già
   (`normalizeAction` restituisce `null` per i tipi sconosciuti), quindi niente patch. Attenzione: la nuova UI non deve
   usare `normalizeActions` di `coach-data.js` per i tipi nuovi (li perderebbe): serve una normalizzazione propria in
   `flow-data.js`.
7. **Vocale** = un piano separato, dopo la fase 1. In questa fase la richiesta lascia solo spazio a `audio`.
8. **Annulla dopo una modifica.** Ogni azione registra lo stato precedente e quello che ha scritto. Annulla agisce solo
   se la cosa è ancora come l'ha lasciata Flow (compito con lo stesso testo e non spuntato, evento non modificato,
   abitudine ancora nello stato scritto); altrimenti non fa nulla e mostra "Già cambiato, non annullo".

## Risposte dell'utente alle domande aperte di `ui-nuova-giro4-flow.md` (5 dic)

1. Flow a tutto schermo: la barra in basso sparisce; si torna con lo swipe dal bordo sinistro o con il tasto indietro.
2. "+" = **nuova conversazione**, la vecchia resta in archivio (serve un identificativo di conversazione in
   `coach_messages`: nuova migrazione). Il contesto mandato al modello è solo quello della conversazione attiva.
   Pulizia delle conversazioni più vecchie di ~1 mese: da decidere più avanti, guardando i costi.
3. Niente sottotitolo sotto "Flow".
4. **Niente toast in Flow.** "Troppo lungo" ed errori come scritta sotto il campo; "Annullato" / "Già cambiato, non
   annullo" scritti sulla card al posto dei bottoni; nuova conversazione = chat vuota, nessun messaggio.

Documento approvato dall'utente il 5 dic 2026 (scelte 1–8 incluse).
5. Microfono come WhatsApp (tieni premuto, animazione durante la registrazione). Cosa resta in chat si decide dopo;
   l'audio non si salva (costo di archiviazione).

## Lasciato a chi costruisce

- Forma esatta del contesto e dei payload delle azioni; nomi definitivi degli strumenti.
- Come rappresentare l'operazione inversa e cosa fare se nel frattempo l'utente ha già modificato la stessa cosa
  (regola minima: Annulla tocca solo ciò che l'azione ha creato/cambiato).
- Card per `compito` e `abitudine` (riuso di `ActionCard` o variante di `EventCard`).
- Mock (`_mock-supabase.js`, `mode: 'flow'` finto con scenari) e test (`app/test/flow-data.test.js`).
- Se tenere un'unica cronologia con la vecchia app (oggi sì: stessa tabella e cache).
