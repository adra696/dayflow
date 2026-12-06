# Sito di presentazione per i beta tester (6 dic 2026)

## Perché
Spiegare DayFlow a persone con ADHD e raccogliere 10–20 beta tester (piano reclutamento a parte). Promessa, con le parole di Andrea: DayFlow è la prima app che apri al mattino, poi ti accompagna e tiene insieme compiti, organizzazione e obiettivi, così non perdi niente.

## Narrazione (decisa con Andrea)
- Apertura sul problema: note sparse (post-it, vocali, chat, scontrini) che volano nel telefono e diventano la schermata Oggi. Titolo "Non perdere più niente."
- Una giornata: 08:15 mattino (Flow propone la giornata), 11:00 giorno (tutto in un posto, calendario), 18:30 pomeriggio (allenamento dentro la giornata, Flow lo sposta), 21:10 sera (com'è andata, senza sensi di colpa). Il cielo della pagina va dall'alba al crepuscolo.
- Perché per l'ADHD (3 punti), poi candidatura.
- Fuori: Discover. Niente promesse di notifiche o promemoria (non esistono; arriveranno con la versione iOS e una promo nuova).

## Come
- Approcci considerati: pagina statica nello stesso repo in `/dayflow/sito/` (scelta: zero costi, un solo flusso di pubblicazione); repo separato (un secondo progetto per una pagina); dominio proprio (si può aggiungere dopo).
- HTML/CSS/JS senza build, font e colori dell'app (Fraunces, Inter, tema alba, terracotta), font serviti dal sito (niente Google Fonts).
- Schermate vere dell'app catturate con dati finti (`sito/cattura/`).
- Movimento ridotto: niente animazioni, stato finale subito.
- Candidature: costante `CANDIDATURA_URL` in `sito/main.js` (Tally consigliato). Vuota = il pulsante dice che le candidature aprono a breve.
