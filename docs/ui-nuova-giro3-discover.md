# Giro 3 · Discover (nuova UI)

Schermata `#/discover` (`app/src/screens/Discover.svelte`, `screens/discover/Article.svelte`, `Topics.svelte`), dati in `app/src/lib/discover-data.js`. Fedele a `spike/discover-d2e.html` (misure, sfumature, raggi, ombre e animazioni copiate dal sorgente).

## Scelte
- **Solo cloud, stesse chiavi della vecchia app** (che resta live): pool `feed_items` 72h + `feed_events` 30gg → `rankFeedItems(mergeNearDuplicates(...))` di `@legacy/feedrank.js`; `mode: 'more'` quando restano < 4 (e in background sotto 8); eventi in `dayflow_feed_evq` a lotti; `dayflow_feed_viewed`, `_votes`, `_saved`, `_prefs`, `_settings` (ops su `profiles.feed_settings`, come `syncFeedSettings`), `feed_follows`, argomenti (`dayflow_feed_topics` / `profiles.feed_topics`). Niente generazione con chiave locale, niente cache giornaliera.
- **Argomenti salvati con `update`**, non con l'upsert della vecchia app (che riscrive anche `habits` con la copia locale).
- **Meno** = evento `down` + `lessSub` del sottoargomento (stesso effetto del popover 👎 della vecchia app, senza menu); Annulla 5 s annulla entrambi. **Piace** = `up` + `more`/`moreSub`. **Dopo** = copia "⏰ Rimandata" 3 schede avanti, solo in memoria (si perde ricaricando). **Doppio tocco** = 👍 che non toglie mai il voto. Tocco su titolo/riassunto = articolo dopo 330 ms (il secondo tocco annulla l'apertura).
- **Articolo**: `mode: 'proxy'` in SSE, stesso prompt, `url_context` + `google_search` con riprova senza strumenti, salvato in `feed_items.article`; l'header `x-dayflow-model` aggiorna `dayflow_gemini_model` con un avviso. Chat: proxy non in streaming, le risposte compaiono in fondo all'articolo. Ascolta: solo `speechSynthesis` (voce it-IT migliore, 1,3×); dalla scheda legge titolo e riassunto, dall'articolo aperto l'articolo.
- Il reel usa lo scroll-snap nativo: niente trascinamento col mouse, rotella o frecce custom dello spike (servono solo al mockup su desktop).
- `copie`/`Rimandate` e ricaricamento: dopo 30 minuti fuori dalla schermata il feed si ricarica al rientro; le card già viste non tornano.

## Cosa manca (rispetto alla vecchia app)
- ~~Impostazioni Discover~~: fatte il 6 dic 2026 in Impostazioni → Discover (per tutti: zona, storie seguite, fonti nascoste, profilo in lettura, "Ricomincia da zero"; solo versione sviluppatore: profilo modificabile + Rigenera, liste Di più / Di meno, modello, numeri del pool, argomenti avanzati e "Crea da una frase"). Restano fuori la chiave Gemini locale e la cache/storico della vecchia app.
- Voce cloud di Ascolta (Google TTS) e sue impostazioni; condividi (`navigator.share`); pull-to-refresh; "Blocca fonte" dal 👎; ordinamento "saved" per `savedAt` solo implicito (ultimo salvato prima).
- Nessuna prova nel browser (richiesto: niente browser): provare con `npm run dev:mock` (il mock di root ha già 8 `feed_items`, proxy in streaming e `mode: 'more'` vuoto; per provare il "more" servirebbero righe in `items` della risposta).

## Domande
- Argomenti: tenere il tetto di 10 e l'emoji `✦` di default come nella vecchia app?
- Il titolo dell'articolo non compare (spike): va bene anche se la scheda è stata aperta da "Salvati"?
