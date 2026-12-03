# Nuova UI — giro 4: Allenamento

Rotta `#/allenamento` (modulo `allenamenti` di `features.js`), schermata secondaria aperta dal tondo della barra.
Dati veri (`workout_plans`, `workout_sessions`, `cardio_logs`) attraverso la logica della vecchia app.

## File

- `app/src/lib/allenamento-data.js`: lo strato dati, con l'API descritta in cima al file. Usa `@legacy/allenamenti-data.js` (funzioni pure) e `@legacy/allenamenti-sync.js` (cache WK + sync, già avviata da `data.js`). Le azioni sono riscritte uguali a quelle di `allenamenti.js` / `allenamenti-schede.js`, che non vengono importati. Ogni azione chiama `bump()` + `refreshSync()` di `data.js`. Non è servito nessun hook nuovo in `data.js`.
- Il recupero non usa `allenamenti-timer.js`, che tocca il DOM della vecchia app. È riscritto qui (`restStart/Add/Clear/Tick/Sanity`) sulla stessa chiave `dayflow_wk_rest` e con la stessa forma, più il campo `target`. Le due app quindi si passano il recupero. Beep, vibrazione e Wake Lock stanno in `screens/allenamento/fx.js`, con le stesse regole della vecchia app.
- Schermate:
  - `screens/Allenamento.svelte`: capsula delle viste, parametri dell'hash e vista in corso;
  - `screens/allenamento/`: `Giornata`, `InCorso`, `Schede`, `SchedaEditor`, `Storico`, `CardioSheet`, `Cover` e i formati in `fmt.js`.
- Testi in `i18n/it-allenamento.js`.
- Test in `app/test/allenamento-data.test.js`.
- `router.js` ha in più `hashParams()`.

## Scelte

### Navigazione

- In alto c'è una riga fissa con una capsula a 3 voci, **Giornata · Schede · Storico**, nello stile della capsula di DawnBand (vetro, blur 16, ombra dello spike).
- Il pulsante a destra cambia con la vista: ⋯ (azioni del giorno) su Giornata, + (nuova scheda) su Schede.
- Scorrendo, dietro la riga compare la sfumatura alba, come in Oggi.
- La barra in basso resta visibile. La vista "in corso" la copre: è a tutto schermo con z 50, sotto fogli, toast e conferme.
- L'indirizzo resta allineato con `replaceState`, quindi un ricaricamento riapre lo stesso posto senza aggiungere voci alla cronologia.

### Giornata

- **Copertina:**
  - in alto il giorno, piccolo ("Oggi · 3 dicembre");
  - il nome della scheda grande (Fraunces 56, oppure 48 se è lungo o è una frase);
  - una capsula di stato (Da fare / In programma / Non fatto / Lasciato a metà, più "Spostato da…");
  - una riga "N esercizi · N serie".
- **Stato fatto:** spunta e tre numeri grandi (durata, serie, volume).
- **Stato in corso:** cronometro, barra e "x/y serie".
- **Sotto la copertina:**
  - un elenco compatto con nome e "3 × 10 · 60 kg" e le superserie con il bordo accento;
  - "Ultima volta" per esercizio solo quando è diverso da quello scritto, più una riga sola per l'ultima volta della scheda;
  - il cardio: fatto con ✓, previsto con il bordo tratteggiato e il pulsante **Fatto**, ✕ per eliminare.
- **Un solo pulsante fisso in basso**, che cambia con lo stato:
  - Inizia allenamento / Riprendi / Segna le serie (giorno passato);
  - Riapri (oggi finito);
  - Mi alleno lo stesso (recupero);
  - Vai a X / Annulla spostamento;
  - Vai alle schede (nessuna scheda).
- **Menu ⋯** (foglio dal basso): Sposta a… (i 7 giorni dopo, ognuno con la sua nota o col motivo per cui non si può), Cambia scheda, Giorno di recupero, Schede, Elimina allenamento.
- Il cardio si apre in un foglio: fatto, previsto, o previsto che diventa fatto.
- **Swipe** orizzontale sulla copertina = giorno prima o dopo, con gli stessi valori della fascia di Oggi. Funzionano anche le frecce ← → quando la copertina ha il focus.

### In corso

È lo spike w1b con le misure, gli easing e le animazioni copiati:

- pagina da ±70 px in 0,28 s;
- evidenziatore e righe che scorrono con WAAPI in 250 ms;
- anello 272/122/16;
- uscita del recupero in 0,28 s, flash di 0,7 s, ping della capsula;
- chiusura automatica 1,9 s dopo la fine.

Sulla logica:

- Le superserie seguono la vecchia app: nessun recupero dentro il gruppo, si passa subito all'esercizio dopo.
- La card con i numeri grandi apre un foglio con ± e i campi digitabili (kg a passi di 2,5, ripetizioni). Il valore vale anche per le serie dopo.
- **Giorno passato:** è una correzione, senza cronometro né recupero, con "Fine" al posto di "Termina".
- **Termina:** chiede conferma se mancano serie, poi mostra il riepilogo.

`prefers-reduced-motion` toglie animazioni e transizioni, anche durante il trascinamento.

### Schede

Nessuno spike: ho usato gli stessi valori della Giornata (copertina, card `--tile` r-md, pulsanti da 44–48 px).

- In alto le proposte del Coach: "Dal Coach", nome, giorni e conteggi, nota del Coach, esercizi in capsule, **Accetta / Scarta**, e "Modifica prima di accettare".
- Poi le attive, poi le archiviate, richiudibili.
- **Editor** a tutto schermo con Annulla / Salva. Se ci sono modifiche, Annulla chiede conferma.
  - Nome e giorni come 7 cerchi, con un avviso se il giorno è di un'altra scheda.
  - Esercizi: su, giù, elimina; unisci al precedente o separa (superserie); recupero; nota.
  - Serie kg × ripetizioni: aggiungi, duplica l'ultima, elimina.
  - In fondo: Archivia, oppure Riattiva / Elimina per le archiviate.

### Storico

- Mesi come titoli.
- Righe compatte: giorno grande, scheda o cardio, "x/y serie · durata".
- Il tocco apre un foglio di dettaglio: tre numeri, serie per esercizio (quelle non fatte barrate), cardio, **Apri il giorno**, Elimina allenamento.

## Cosa manca / non verificato

- **Nessuna prova nel browser.** Il brief lo vietava. Sono verificati la build, i test e la compilazione in dev con il mock sulla porta 5181. Restano da provare a mano soprattutto:
  - gli swipe (esercizi, recupero, giorni);
  - l'evidenziatore delle righe;
  - il recupero col telefono bloccato o rientrando;
  - il Wake Lock su iPhone;
  - il tema scuro.
- Gli errori di `validatePlan` e `moveCheck` arrivano dalla vecchia app in italiano e si mostrano così come sono, fuori dall'i18n. Per tradurli servirebbero codici di errore in `allenamenti-data.js`.
- L'eliminazione del cardio fatto chiede sempre conferma. La vecchia app cancellava il fatto senza conferma.
- Mancano l'indicatore di sync delle tabelle allenamenti (la vecchia app aveva un pallino) e "Riprova ora". Resta solo la nota quando le tabelle mancano. Mancano anche gli avvisi per SQL 07/08 assenti.
- Mancano le impostazioni di Allenamento (recupero predefinito, suono, schermo acceso). Si leggono le preferenze già salvate (`wkPref`), ma nella nuova app non si cambiano.

## Domande aperte

- Il Coach (Flow) deve poter aprire anche l'editor di una scheda precisa (`?scheda=<id>`)?
- "Giorno di recupero" va bene anche nel menu dei giorni futuri, o solo per oggi?
- Il riepilogo a fine allenamento deve confrontarsi con l'ultima volta (lo spike g1 aveva un "delta")?
