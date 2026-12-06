# Schermate del sito

Le immagini in `sito/img/*.webp` sono catturate dall'app vera con dati finti.

1. Copia `mock-demo.js` in `_mock-supabase.js` alla radice (salva prima il tuo, se ne hai uno).
2. `cd app && npx vite --mode mock --port 5174`
3. `node sito/cattura/scatta.cjs <stato> '<hash>' <file.png>`, con stato `mattino` (8:15), `giorno` (15:20) o `sera` (21:10). Data fissa: martedì 8 dicembre 2026.
   Usate: `mattino #/oggi oggi-mattino`, `mattino #/flow flow`, `giorno #/oggi oggi-giorno`, `giorno #/allenamento allenamento`, `sera #/oggi oggi-sera`, `sera #/sera sera-recap` (recap della sera), `mattino #/calendario calendario`, `mattino #/pianifica pianifica`.
4. Converti in WebP (qualità 82) e metti in `sito/img/`.

Questa cartella non viene pubblicata.
