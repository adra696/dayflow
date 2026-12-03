# Passata di fedeltà agli spike (Oggi, Calendario, Impostazioni, shell)

Confronto riga per riga di `spike/home.html`, `calendario.html`, `impostazioni.html` con `app/src`. Quasi tutto era già
riportato (fascia alba, soglie 0–30 / 15–50 / 95–135 px, capsula + sfumatura, barra capsula + tondo, icone doppio tono,
cerchi con riempimento a 280 ms, tendina Focus 0,4 s, uscita di lato, swipe sulla fascia, chip settimana, mese a tendina,
timeline, scena sottopagine con velo e swipe dal bordo). Cosa ho aggiunto o corretto:

## Shell (`DawnBand`, `PageSheet`)
- Interlinea "normale" come negli spike (l'app aveva 1,5 ereditato dal body): capsule, chip e riquadri tornano all'altezza
  originale. Vale per fascia e foglio, per Calendario e Impostazioni (scena).
- Titolo lungo ("Tra 12 giorni", > 14 caratteri): 34px / -.8px come `.hello.long`.
- Variante `compact` (Impostazioni): titolo 32px / -.6px, padding 62 in alto e 34 in basso come lo spike.
- Capsula della data: cursore a mano.

## Oggi
- Abitudine fatta: resta l'emoji dentro il cerchio con anello e alone (come lo spike), non più la spunta.
- Pillola Focus acceso: `#0c0908` / `#f3c7a6` con filo `rgba(243,199,166,.25)` come `#A4.focus .focus-pill`.
- Pillole: altezza 32px come lo spike (area di tocco 44px con `inset: -7px 0`); "n di N" delle settimanali a 3px dal nome.

## Calendario
- Interlinea normale: chip settimana e blocchi evento tornano alle misure dello spike (prima i chip erano ~3px più alti).

## Impostazioni
- Fascia compatta (vedi sopra) e interlinea normale per pillola di sync, righe e sottopagine.
- NON toccata la pagina Aspetto (rifatta più avanti).

## Lasciato fuori
- Colonna orari agenda a 52px invece di 44px: voluta (regge "Tutto il giorno" a 11px).
- Pagina Abitudini in Impostazioni con l'elenco delle abitudini/impegni e "+ Nuova abitudine": è contenuto/logica (arriva con Pianifica).
- Sfondo alba dietro il rimbalzo in cima (overscroll iOS): servirebbe un colore sul `html` legato alla route, cioè `App.svelte`/router (fuori ambito).
- Barra di stato finta e zoom .7 degli spike: sostituiti da `env(safe-area-inset-top)`, come da brief.
- Non verificato in browser (solo `npm test` e `npm run build`).
