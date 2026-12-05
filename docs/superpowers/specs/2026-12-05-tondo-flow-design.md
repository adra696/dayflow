# Barra con Flow al centro · design breve

5 dic 2026. Nuova UI (`app/`, branch `ui-nuova`). Da costruire **dopo** il lavoro su Flow giornate
(`2026-12-05-flow-giornate-design.md`), da una sola sessione: tocca file che l'altra potrebbe toccare (`router.js`,
`i18n/`, `TabBar.svelte`). Mockup: `spike/barra-flow/index.html` (opzione A) e `spike/barra-flow/tendina.html`
(transizione agenda → mese, approvata).

## Perché

Flow è la funzione principale ma oggi sta nel menu del tondo (accanto ad Allenamento), dietro un'icona generica: di
fatto invisibile, 3-4 tocchi. Per un'app ADHD "dico una cosa e via" deve essere a un tocco da qualsiasi schermata.

## Approcci

- **Barra nuova con Flow al centro + Calendario dentro Pianifica (scelto dall'utente, opzione A).**
- B · Calendario dentro Oggi: Oggi diventa troppo lungo e mescola "cosa fare" con "quando". Scartato.
- C · Nessuna fusione, Allenamento nascosto altrove (solo pillola su Oggi): Allenamento perde l'accesso diretto. Scartato.
- Varianti scartate prima: tondo a destra che diventa Flow (resta poco visibile); Flow quinta voce uguale alle altre
  (sembra una schermata qualunque).

## Barra

- Voci: **Oggi · Pianifica · [Flow] · Discover · Allenamento**. Calendario esce dalla barra.
- Flow al centro è un **cerchio più grande e colorato** (accento terracotta, ~70px, sporge sopra la capsula di ~14px),
  con l'icona `flow` (onde) e l'etichetta "Flow". Il menu del tondo sparisce.
- Tocco = `#/flow`. **Pressione lunga** (~180 ms, niente menu contestuale): fase 1 → apre Flow con il campo già a fuoco
  (es. `#/flow?scrivi=1`; su iOS se la tastiera non si apre fuori dal gesto, Flow si apre senza: accettato); fase 2 →
  vocale stile WhatsApp (design di Flow giornate, sezione vocale).
- La goccia trascinabile resta sulle 4 voci laterali; il cerchio di Flow non fa parte del trascinamento.
- Flow è a tutto schermo senza barra (decisione già presa): si esce con lo swipe dal bordo o "indietro".
- Moduli spenti (`features.js`): Flow spento → niente cerchio, 4 voci; Allenamento spento → la sua voce sparisce;
  Discover spento → idem. `router.js`: `MORE_ROUTES` non serve più (o resta vuoto).

## Pianifica con Calendario

- Nella fascia alba di Pianifica uno switch **"Rito · Calendario"**. "Rito" = la Pianifica di oggi (3 passi);
  "Calendario" = la schermata `Calendario.svelte` di oggi riusata così com'è (settimana nella fascia + timeline del giorno).
- **La tendina del mese resta**: tirando giù la fascia si apre il mese (come oggi). Transizione approvata
  (`spike/barra-flow/tendina.html`), tutta legata al dito (0 = settimana, 1 = mese):
  - la fascia si allarga dalla riga della settimana al mese intero;
  - le linee e le etichette delle ore dell'agenda **svaniscono** (spariscono prima della metà del gesto);
  - i blocchi colorati degli impegni **si compattano in una lista** (stessa altezza, allineati a sinistra, uno sotto
    l'altro) con l'intestazione "Sabato 5 · 3 impegni" che compare nella seconda metà;
  - il titolo passa da "Sabato 5" a "Dicembre";
  - al rilascio si ferma aperta o chiusa (velocità > 0.4 px/ms decide la direzione, altrimenti oltre/sotto metà).
- Rotta `#/calendario` resta valida e apre Pianifica sulla vista Calendario (link vecchi, card di Flow).

### Accesso rapido al Calendario (proposte di Claude, da confermare in costruzione)

- Pianifica si apre su Calendario quando il rito di oggi è già fatto ("Pronto"), su Rito altrimenti.
- Secondo tocco su Pianifica nella barra mentre si è già lì = cambia vista.
- La pillola degli impegni su Oggi porta al Calendario su quel giorno.

## Allenamento

Voce propria della barra. La pillola su Oggi (`screens/oggi/Pills.svelte`) resta come oggi. Le card di Flow portano
ad Allenamento ("Apri ›").

## Lasciato a chi costruisce

Misure esatte del cerchio e safe area, animazione della pressione lunga, testi, accessibilità (etichette, ordine del
focus: Flow al centro anche per la tastiera), test (`router`, TabBar con moduli accesi/spenti, switch Rito/Calendario).
