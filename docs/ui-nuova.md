# UI nuova — documento base

Riferimento unico per portare gli spike (`spike/`) nel codice vero. Branch di lavoro: `ui-nuova`.
Gli spike sono la specifica visiva: misure, colori, gesti e animazioni si copiano da lì. Dove uno spike non copre un caso (dati veri, errori, offline, desktop, tastiera iOS) si propone una soluzione nello stesso stile e la si mostra prima di chiuderla.

## Stack (deciso 3 dic 2026)

- **Svelte + Vite**, nuova app in una cartella a parte; la vecchia resta online su main finché la nuova non è completa, poi si passa in un colpo solo.
- La logica esistente (`state`, `sync`, `allenamenti-data`, `coach-data`, `feedrank` e i loro test) si riusa come moduli importati.
- PWA tramite plugin Vite; pubblicazione con build automatica su GitHub. Capacitor per gli store più avanti.
- **Store (deciso 4 dic 2026)**: niente riscrittura nativa. Si finisce la PWA, poi la si impacchetta con Capacitor (iOS, poi Android). Le parti che il web non copre si aggiungono accanto: notifiche locali/push (promemoria, fine recupero a telefono bloccato), widget Home e Live Activity del recupero in Swift, HealthKit / Health Connect, acquisti in-app (RevenueCat o StoreKit). Prima di investire sugli store: prova su TestFlight della build impacchettata per giudicare gesti, scroll e tastiera.
- Un componente per schermata, CSS degli spike dentro il componente: gli agenti in parallelo lavorano su file separati.
- Backend Supabase invariato (vedi sotto le eventuali modifiche).

## Backend (deciso 3 dic 2026)

- Resta Supabase: stesse tabelle, RLS, Edge Function, Gemini. Vecchia e nuova app usano lo stesso database.
- **Giro 1**: Supabase CLI, SQL esistenti come migrazioni in `supabase/migrations/`, GitHub Action che pubblica migrazioni ed Edge Function (fine del copia-incolla nel dashboard). Il mock locale si adatta a Vite quando serve (giro 2).
- **Giro Flow**: dividere `generate-feed/index.ts` in funzioni separate (feed, proxy AI, agente); decidere come l'agente scrive le giornate (`days` jsonb + last-write-wins client → timestamp server o coda).
- **Prima del lancio**: piani/abbonamenti, accesso anonimo per il gratis, webhook pagamenti, feed condiviso per argomento e lingua.

## Principi

- Semplicità radicale, niente sensi di colpa, poco attrito (pubblico ADHD).
- Poco testo: un'informazione per riga, il resto si apre al tocco.
- Fraunces per titoli e saluti, Inter per tutto il resto. Niente più DM Sans / DM Mono.
- Tema chiaro "alba" come base. La scelta utente in Aspetto è solo l'**accento** (terracotta default, salvia, blu…). I 4 temi scuri attuali si tolgono; la modalità scura generale arriverà dopo (la palette scura del focus è già pronta).
- Tap target ≥44px, nessun testo sotto 11px, input a 16px su mobile (regole di `CLAUDE.md` invariate).

## Lingue (i18n)

Per ora esiste solo l'italiano, ma la nuova UI nasce pronta per altre lingue (inglese più avanti):

- **Nessun testo visibile scritto direttamente nel codice** (HTML, template JS, toast, dialog, `aria-label`, placeholder): ogni testo passa da un catalogo (`js/i18n/it.js`, poi `en.js`) tramite una funzione `t('chiave', { parametri })`.
- Plurali gestiti dal catalogo (`Intl.PluralRules`), non con `if (n === 1)` sparsi.
- Date, ore e numeri con `Intl.DateTimeFormat` / `Intl.NumberFormat` sulla lingua corrente (niente nomi di mesi/giorni scritti a mano).
- La lingua corrente sta in un solo punto (`state`), salvata sul dispositivo; il default viene dal browser.
- I prompt dell'AI (feed, articoli, agente Flow) ricevono la lingua come parametro; il feed condiviso è separato per lingua.
- Le schermate vecchie non ancora rifatte restano come sono: la regola vale per tutto il codice nuovo o riscritto.

## Token

Chiaro (base):

| Token | Valore | Uso |
|---|---|---|
| `--ink` | `#2b211c` | Testo principale |
| `--ink2` | `#6e5a4d` | Testo secondario |
| `--ink3` | `#a8968a` | Hint, meta, elementi spenti |
| `--paper` | `#fdfaf6` | Foglio / sfondo contenuti |
| `--tile` | `#f5ece2` | Riquadri, card, campi |
| `--line` | `#efe4d8` | Separatori |
| `--acc` | `#b4603c` | Accento (terracotta) |
| `--acc-soft` | `#f3dccd` | Accento tenue (voce attiva, bolle utente) |
| `--alert` | `#d1553a` | Errori, azioni distruttive |
| `--sky` | `linear-gradient(170deg, #f7d9b8 0%, #f3c7a6 40%, #eab9a0 100%)` | Fascia alba in cima |
| `--on-sky` | `#8a5f48` | Testo sulla fascia |
| `--glass` | `rgba(255,255,255,.55)` | Capsule in vetro |
| `--bar-bg` / `--bar-edge` / `--bar-shadow` | `rgba(253,250,246,.72)` / `rgba(255,255,255,.7)` / `0 10px 30px rgba(90,45,20,.16)` | Barra in basso |
| `--r-md` / `--r-lg` | `16px` / `28px` | Raggi (più "pieno" = 999px) |

Scuro (focus, poi dark mode): `--ink #f3e9e0`, `--ink2 #c9b3a3`, `--ink3 #8c786a`, `--paper #161211`, `--tile #251d19`, `--line #2c231f`, `--acc #e8936a`, `--acc-soft #3a2a22`, `--sky radial-gradient(120% 60% at 80% 0%, #4a2a1c 0%, #1d1512 55%, #141010 100%)`, `--on-sky #c99a7c`, `--glass rgba(255,255,255,.08)`, barra `rgba(30,24,21,.72)` / `rgba(255,255,255,.08)` / `0 10px 30px rgba(0,0,0,.5)`.

Spaziature su griglia 4px: tra sezioni 32, titolo → contenuto 12. Font: `Inter 400/500/600/700`, `Fraunces opsz 9..144, 400/500/600`.

## Struttura comune

- **Fascia alba** in cima a ogni schermata principale (data piccola + titolo Fraunces), foglio chiaro sotto.
- **Scorrendo** la fascia se ne va; sotto la barra di stato resta una sfumatura alba + **capsula** centrata in vetro con la data (compare legata allo scroll: data grande sfuma 0–30px, sfumatura piena 15–50px, capsula 95–135px). Tocco sulla capsula = torna in cima.
- **Barra in basso "capsula + tondo"**: capsula fluttuante in vetro sfocato con 4 icone + etichette in quest'ordine: **Oggi · Pianifica · Discover · Calendario** (come `home.html`; gli altri spike hanno Calendario prima di Discover, da ignorare) (voce attiva = capsula `--acc-soft`), tondo a destra per le schermate secondarie (Allenamenti, Flow). Icone a doppio tono (tratto 1.7, attiva riempita ~22%). Sostituisce la barra a 4 colonne e la maniglia del lanciatore.
- Ingranaggio impostazioni sotto la barra di stato, in alto a destra.

## Schermate

| Schermata | Spike | Decisioni chiave |
|---|---|---|
| Oggi (home) | `home.html` (A4) | Saluto Fraunces "Buongiorno ☀︎", swipe sulla fascia = cambio giorno (niente frecce). Etichette su una riga (% > prossimo impegno > allenamento, si nascondono da destra; "Recupero" non "Riposo"; allenamento in corso → solo cronometro). Tocco su "% fatto" = **Focus** (UI scura, tendina dall'alto ~0,4 s, voci fatte nascoste). Spunta tenendo premuto ~280 ms. Abitudini = cerchi 4 per riga. Impegni = agenda unica con orari in colonna. Tre cose vuote = "Niente per oggi" + "Scrivi" → Pianifica. Card allenamento in fondo tolta. |
| Pianifica | `pianifica.html` (P2) | Rituale a 3 passi (tre cose → abitudini da saltare → impegni) + riepilogo. Menu settimana a chip, mese a tendina come il Calendario. "Rimaste da ieri", "Prepara domani" dopo le 18, "+ Aggiungi un'altra" fino a 7. **Priorità alta tolta.** |
| Calendario | `calendario.html` (C3) | Settimana a chip, trascina giù la fascia → mese. Timeline del giorno con ricorrenti/allenamento attenuati, pallini solo per eventi veri. |
| Discover | `discover-d2e.html` | Reel a schede piene di testo, capsula argomenti in alto, titolo Fraunces 26 mai troncato, colonna azioni (Piace, Meno, Salva, Ascolta, Dopo) dentro ogni scheda. Articolo = foglio dal basso, pull-to-close, barra fissa "Chiedi su questa notizia…" + cuffie + campanella. Niente "Perché conta". |
| Impostazioni | `impostazioni.html` | Fascia alba + profilo, 4 riquadri, lista Oggi/Dati/Info, Esci. Aspetto = solo accento. |
| Allenamento in corso | `allenamento-w1b.html` | Un esercizio alla volta, swipe tra esercizi, serie in colonna (fatte ✓, corrente in card con numeri grandi, future grigie), "Fatta ✓" in basso. Recupero = anello a tutto schermo; swipe = torna alla scheda, conto alla rovescia nella capsula in alto (tocco = riapre). |
| Giornata allenamento | `giornata-g1.html` | **Da ripensare**: troppo testo. Base: copertina con nome scheda grande, esercizi, Inizia fisso. Schede e Storico da progettare direttamente qui. |
| Agente "Flow" | `agente-a1.html` + card di `agente-a2.html` | Sostituisce il Coach. Chat a schermo intero, bolle utente a destra, agente testo pieno, suggerimenti a chip sopra il campo. Azioni come **card interattive** (impegno con data grande, spostamento mer→gio, proposta con righe spuntabili + "Applica (n)", numeri della settimana). Azioni eseguite con "Annulla" per 5 s. Backend da progettare. |

## Cambi di logica (separati dal restyling)

Da fare in passi propri, con test:

1. Compiti del giorno da 3 fissi a **massimo 7** (righe "In più").
2. Via `altaPriorita` e il banner "priorità alta attiva".
3. Pianifica a passi.
4. Lanciatore → tondo nella barra.
5. Temi scuri → solo accento.
6. Coach → agente Flow (backend: strumenti giornate/calendario, flush coda prima dell'invio, timestamp server, note → memoria per ambito).

## Ordine di lavoro

1. **Base**: token, font, fascia alba + capsula allo scroll, barra capsula + tondo (al posto di nav e lanciatore), impostazioni Aspetto solo accento.
2. Oggi (home).
3. Pianifica (+ cambi 1–3).
4. Calendario.
5. Discover.
6. Impostazioni.
7. Allenamenti (in corso, giornata, schede, storico).
8. Agente Flow (frontend + backend).
9. Desktop e dark mode.

Ogni passo lascia l'app funzionante. Verifica: `_mock.html` + spike affiancati a 390px di larghezza, screenshot a confronto; `npm test` verde; bump `CACHE`/`APP_VERSION` solo al momento del rilascio su main.

## Cosa manca per finire la PWA (4 dic 2026)

La vecchia app non è più pubblicata, quindi tutto ciò che rimanda a lei è un buco vero. In ordine:

1. **Gestione abitudini e impegni ricorrenti** (crea, modifica, ordina, elimina; frequenza e obiettivo settimanale; giorni e ora degli impegni). Oggi non si possono creare dalla nuova app.
2. **Prova sul telefono vero** di tutte le schermate (swipe, recupero a telefono bloccato, Wake Lock, tastiera iOS in Flow, animazioni di Pianifica) e correzioni.
3. **Rifiniture Allenamento**: pallino di sync e "Riprova ora" nella schermata, avvisi SQL 07/08, errori di `validatePlan`/`moveCheck` nell'i18n.
4. **Discover completo**: area, profilo dei gusti, storie seguite, liste preferenze, modello, argomenti avanzati e "Crea da una frase", voce cloud di Ascolta, condividi, pull-to-refresh, blocca fonte.
5. **Backend Flow**: funzione separata, scritture sulle giornate (regola timestamp server o coda), Annulla per 5 s, nuovi tipi di azione per le card già pronte.
6. **Desktop e modalità scura**.

Poi: impacchettamento Capacitor e parti native (vedi Stack → Store).
